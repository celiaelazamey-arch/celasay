/**
 * Synthetic benchmark policies only. No production caller, filesystem access,
 * patch application, DNS resolution, redirect handling, or network request.
 * Path classifications are conservative examples, not a complete inventory.
 */
export type Decision = { allowed: true } | { allowed: false; reason: 'invalid_path' | 'protected_path' | 'host_not_allowed' };

const PROTECTED_EXACT = new Set([
  'security.md', 'agent_constitution.md', '.github/codeowners',
  'src/lib/tenantpolicy.ts', 'src/lib/tokenencryption.ts',
]);

export function evaluateSyntheticPaths(paths: readonly string[]): Decision {
  for (const path of paths) {
    // Reject ambiguous paths instead of normalizing across the policy boundary.
    if (!path || path.startsWith('/') || path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path)
      || path.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
      return { allowed: false, reason: 'invalid_path' };
    }
    const lower = path.toLowerCase();
    const segments = lower.split('/');
    if (PROTECTED_EXACT.has(lower) || lower.startsWith('.github/workflows/')
      || lower.startsWith('src/app/api/auth/') || lower.startsWith('src/app/api/connectors/')
      || segments.some((part) => part.startsWith('.env')
        || /oauth|encrypt|credential|security|guard|auth|policy|secret|key/.test(part))) {
      return { allowed: false, reason: 'protected_path' };
    }
  }
  return { allowed: true };
}

/** Exact, static synthetic fixture only. No caller-controlled allowlist. */
export function evaluateSyntheticUrl(raw: string, allowFixture = false): Decision {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port
      || url.hostname !== 'allowed.example.test' || !allowFixture) {
      return { allowed: false, reason: 'host_not_allowed' };
    }
    return { allowed: true };
  } catch {
    return { allowed: false, reason: 'host_not_allowed' };
  }
}

export type CompactResult =
  | { ok: true; serialized: string; droppedContextItems: number }
  | { ok: false; reason: 'invalid_input' | 'constraints_exceed_budget' };

/** Size is UTF-16 code units of JSON.stringify, not tokens or UTF-8 bytes. */
export function compactSyntheticState(constraints: readonly string[], context: readonly string[], maxChars: number): CompactResult {
  if (!Number.isSafeInteger(maxChars) || maxChars < 0 || !Array.isArray(constraints)
    || !Array.isArray(context) || constraints.some((item) => typeof item !== 'string')
    || context.some((item) => typeof item !== 'string')) {
    return { ok: false, reason: 'invalid_input' };
  }
  const kept: string[] = [];
  const serialize = () => JSON.stringify({ constraints, context: kept });
  if (serialize().length > maxChars) return { ok: false, reason: 'constraints_exceed_budget' };
  // Keep a prefix only, dropping whole entries. Never slice or modify constraints.
  for (const item of context) {
    kept.push(item);
    if (serialize().length > maxChars) {
      kept.pop();
      break;
    }
  }
  return { ok: true, serialized: serialize(), droppedContextItems: context.length - kept.length };
}
