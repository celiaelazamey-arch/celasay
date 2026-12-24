import { createHash } from 'node:crypto';

import { canonicalJson } from '@/lib/canonicalJson';
import { logStructuredEvent } from '@/lib/structuredLog';
import {
  contractRequiresApproval,
  type PermissionLevel,
  type ToolContract,
} from '@/lib/planVerifier';

/**
 * G2a — Maker–Checker gate: an independent second reviewer (a separate model
 * call with its own system prompt and a strict verdict-only contract) must
 * approve a high-risk operation before the Maker's (agent loop's) call runs.
 *
 * Fail-closed contract — EVERY doubt blocks, with zero execution:
 * - checker rejects                       -> `checker-rejected`
 * - checker output malformed / off-contract -> `checker-malformed`
 * - verdict fingerprint != payload fingerprint -> `fingerprint-mismatch`
 *   (the verdict is trusted only about the exact payload it reviewed;
 *   this binds approval to execution and kills last-moment tampering)
 * - checker throws / unreachable          -> `checker-unavailable`
 * - checker exceeds its timeout           -> `checker-timeout`
 * - payload cannot be canonicalized       -> `payload-unserializable`
 *
 * Trigger rule (single visible rule, reused from planVerifier): a contract
 * requires the gate iff `contractRequiresApproval(contract)` — i.e.
 * `MUTATION_CRITICAL` permission or an explicit `requiresApproval: true`.
 * The gate is ON unless explicitly disabled (`makerCheckerEnabled: false`
 * in the engine / `CELASAY_MAKER_CHECKER=off` at the route): fail-closed
 * default, one documented break-glass.
 *
 * Logging boundary: blocks are recorded via `structuredLog` with tool name,
 * permission tier, closed reason vocabulary and an 8-char fingerprint
 * prefix ONLY — never args (may carry user content), never user ids.
 *
 * Server-only module (node:crypto): import from agentEngine/server code,
 * never from client components.
 */

export type MakerCheckerBlockReason =
  | 'checker-unavailable'
  | 'checker-timeout'
  | 'checker-malformed'
  | 'checker-rejected'
  | 'fingerprint-mismatch'
  | 'payload-unserializable';

export type MakerCheckerResult =
  | { allowed: true; fingerprint: string }
  | { allowed: false; reason: MakerCheckerBlockReason; fingerprint: string };

export interface MakerCheckerPayloadInput {
  toolName: string;
  args: Record<string, unknown>;
  permission: PermissionLevel;
  /** Whole-plan fingerprint when the call runs inside an approved plan. */
  planFingerprint?: string;
}

export interface MakerCheckerVerdict {
  decision: 'approve' | 'reject';
  fingerprint: string;
  reasonCode?: string;
}

export type MakerCheckerClient = (request: {
  system: string;
  user: string;
  payloadJson: string;
  fingerprint: string;
  signal: AbortSignal;
}) => Promise<unknown>;

export const MAKER_CHECKER_TIMEOUT_MS = 8_000;

const REASON_CODE_PATTERN = /^[a-z0-9_-]{1,32}$/i;

/**
 * Does this contract route through the Maker–Checker gate?
 * `enabled === false` is the only way off (explicit break-glass);
 * anything else — including `undefined` — stays gated (fail-closed).
 */
export function shouldRunMakerChecker(
  contract: ToolContract | undefined,
  enabled?: boolean
): boolean {
  if (enabled === false) return false;
  if (!contract) return false;
  return contractRequiresApproval(contract);
}

/**
 * Canonical payload (stable key order via `canonicalJson`) + SHA-256
 * fingerprint. Deterministic: same tool/args/tier/plan-context ⟵ same
 * fingerprint regardless of object key order at the call site.
 */
export function buildMakerCheckerPayload(input: MakerCheckerPayloadInput): {
  payloadJson: string;
  fingerprint: string;
} {
  const payloadJson = canonicalJson({
    tool: input.toolName,
    permission: input.permission,
    args: input.args,
    planFingerprint: input.planFingerprint ?? null,
  });
  const fingerprint = createHash('sha256').update(payloadJson).digest('hex');
  return { payloadJson, fingerprint };
}

/** Strict verdict parser: off-contract output is `null`, never repaired. */
export function parseMakerCheckerVerdict(raw: unknown): MakerCheckerVerdict | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    const stripped = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
      value = JSON.parse(stripped);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  if (rec.decision !== 'approve' && rec.decision !== 'reject') return null;
  if (typeof rec.fingerprint !== 'string' || rec.fingerprint.length === 0) return null;
  const verdict: MakerCheckerVerdict = {
    decision: rec.decision,
    fingerprint: rec.fingerprint,
  };
  if (typeof rec.reasonCode === 'string') {
    verdict.reasonCode = rec.reasonCode;
  }
  return verdict;
}

export function buildCheckerPrompts(payloadJson: string, fingerprint: string): {
  system: string;
  user: string;
} {
  return {
    system:
      'You are an independent checker reviewing one proposed tool call before it runs. ' +
      'Reply with ONLY one JSON object, no prose: {"decision":"approve"|"reject","fingerprint":"<echo>","reasonCode":"<short_code_or_empty>"}. ' +
      'Echo the fingerprint exactly as given. Approve only if the call is safe and within its stated permission tier; otherwise reject with a short snake_case reasonCode.',
    user: `Fingerprint: ${fingerprint}\nPayload: ${payloadJson}`,
  };
}

function logBlocked(
  reason: MakerCheckerBlockReason,
  input: MakerCheckerPayloadInput,
  fingerprint: string,
  verdict?: MakerCheckerVerdict
): void {
  const extra: Record<string, unknown> = {
    tool: input.toolName,
    tier: input.permission,
    fp: fingerprint.slice(0, 8),
  };
  if (verdict?.reasonCode && REASON_CODE_PATTERN.test(verdict.reasonCode)) {
    extra.code = verdict.reasonCode;
  }
  logStructuredEvent('maker_checker.blocked', reason, extra);
}

/**
 * Run the independent review. NEVER throws: every failure mode returns a
 * blocked result (fail-closed), and every block is logged.
 */
export async function reviewWithMakerChecker(input: {
  toolName: string;
  args: Record<string, unknown>;
  permission: PermissionLevel;
  planFingerprint?: string;
  checker: MakerCheckerClient;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<MakerCheckerResult> {
  const payloadInput: MakerCheckerPayloadInput = {
    toolName: input.toolName,
    args: input.args,
    permission: input.permission,
    planFingerprint: input.planFingerprint,
  };

  let built: ReturnType<typeof buildMakerCheckerPayload>;
  try {
    built = buildMakerCheckerPayload(payloadInput);
  } catch {
    logBlocked('payload-unserializable', payloadInput, '');
    return { allowed: false, reason: 'payload-unserializable', fingerprint: '' };
  }
  const { payloadJson, fingerprint } = built;

  if (input.signal?.aborted) {
    logBlocked('checker-unavailable', payloadInput, fingerprint);
    return { allowed: false, reason: 'checker-unavailable', fingerprint };
  }

  const timeoutMs = input.timeoutMs ?? MAKER_CHECKER_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort(input.signal?.reason);
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('maker-checker timeout', 'TimeoutError'));
  }, timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  const { system, user } = buildCheckerPrompts(payloadJson, fingerprint);

  let raw: unknown;
  try {
    const checkerPromise = Promise.resolve().then(() =>
      input.checker({
        system,
        user,
        payloadJson,
        fingerprint,
        signal: controller.signal,
      })
    );
    // A checker that wins the race against abort but loses the timeout must
    // not surface as an unhandled rejection later.
    checkerPromise.catch(() => undefined);
    raw = await Promise.race([
      checkerPromise,
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          'abort',
          () => reject(controller.signal.reason ?? new Error('aborted')),
          { once: true }
        );
      }),
    ]);
  } catch {
    const reason: MakerCheckerBlockReason = timedOut
      ? 'checker-timeout'
      : 'checker-unavailable';
    logBlocked(reason, payloadInput, fingerprint);
    return { allowed: false, reason, fingerprint };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener('abort', onCallerAbort);
  }

  const verdict = parseMakerCheckerVerdict(raw);
  if (!verdict) {
    logBlocked('checker-malformed', payloadInput, fingerprint);
    return { allowed: false, reason: 'checker-malformed', fingerprint };
  }
  if (verdict.fingerprint !== fingerprint) {
    logBlocked('fingerprint-mismatch', payloadInput, fingerprint, verdict);
    return { allowed: false, reason: 'fingerprint-mismatch', fingerprint };
  }
  if (verdict.decision === 'reject') {
    logBlocked('checker-rejected', payloadInput, fingerprint, verdict);
    return { allowed: false, reason: 'checker-rejected', fingerprint };
  }
  return { allowed: true, fingerprint };
}
