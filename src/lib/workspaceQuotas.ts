import { resolveServiceEnv } from '@/lib/supabaseServiceEnv';

/**
 * Phase 2 slice 2B — workspace quotas service-side client (independent, unwired).
 *
 * Server-only helper over `public.workspace_quotas` and
 * `public.consume_workspace_quota(p_user_id uuid, p_amount bigint)`.
 * Never import from client code.
 *
 * Scope & safety boundaries:
 * - Independent of `public.account_entitlements` (does not import from
 *   `@/lib/accountEntitlements`, does not inspect plan or entitlement status).
 * - NOT wired to any live API route or agent loop in this slice: per migration
 *   `20261222000000_workspace_quotas.sql`, live callers must wait until an
 *   idempotent `refund / release` contract exists so failed operations cannot
 *   permanently consume user quota.
 * - Cumulative ceiling only (no period reset, no refund RPC here).
 *
 * Database boundary:
 * - Reads query PostgREST on `public.workspace_quotas` with `service_role`.
 *   Table RLS is enabled with zero policies, so `anon`/`authenticated` cannot
 *   read or write it directly.
 * - Deductions go ONLY through `POST /rest/v1/rpc/consume_workspace_quota`
 *   with exact parameter names `{ p_user_id, p_amount }` (security invoker,
 *   per-account `pg_advisory_xact_lock`, pinned `search_path`).
 * - The RPC returns the updated `workspace_quotas` row (`to_jsonb(v_row)`) with
 *   no `remaining` column; `remaining_units` (`quota_limit - consumed_units`)
 *   is computed here after invariant validation.
 *
 * Precision boundary:
 * - Postgres `bigint` spans beyond IEEE-754 safe integers. Inputs must be
 *   positive safe integers, and returned `quota_limit` / `consumed_units` must
 *   be non-negative safe integers with `consumed_units <= quota_limit`; values
 *   outside safe integer range fail closed (`invalid-input` on input,
 *   `unavailable` on upstream response) rather than silently losing precision.
 *
 * Failure honesty:
 * - Missing service env -> `not-configured`; fetch is never called.
 * - Invalid `userId` / `amount` -> `invalid-input`; fetch is never called.
 * - Network failure / timeout / non-2xx upstream / missing table or function
 *   (`42P01`, `PGRST205`, `42883`, `PGRST202`) / permission denial (`42501`) /
 *   malformed 2xx payload / mismatched `user_id` -> `unavailable`.
 *   A PostgREST 404 with `PGRST205` (missing table) maps to `unavailable`, never
 *   to `not-found` (which means HTTP 200 with an empty array on reads).
 * - RPC domain errors are matched by Postgres SQLSTATE (`body.code`), NOT by
 *   the HTTP status of the PostgREST envelope:
 *     - `P0010` -> `quota-exceeded`
 *     - `P0011` -> `quota-not-configured`
 *     - `22023` / `23514` / `22P02` -> `invalid-input`
 * - Upstream error messages and service keys are never returned to callers.
 */

export const WORKSPACE_QUOTA_HTTP_TIMEOUT_MS = 2_500;

const WORKSPACE_QUOTAS_TABLE = 'workspace_quotas';
const CONSUME_WORKSPACE_QUOTA_RPC = 'consume_workspace_quota';

// Local copy keeps this module independent of accountEntitlements.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface WorkspaceQuota {
  user_id: string;
  quota_limit: number;
  consumed_units: number;
  created_at: string;
  updated_at: string;
}

export interface ConsumeWorkspaceQuotaInput {
  userId: string;
  amount: number;
}

export type ReadWorkspaceQuotaFailure =
  | 'not-configured'
  | 'unavailable'
  | 'not-found'
  | 'invalid-input';

export type ConsumeWorkspaceQuotaFailure =
  | 'not-configured'
  | 'unavailable'
  | 'quota-not-configured'
  | 'quota-exceeded'
  | 'invalid-input';

export type ReadWorkspaceQuotaOutcome =
  | { ok: true; quota: WorkspaceQuota; remaining_units: number }
  | { ok: false; reason: ReadWorkspaceQuotaFailure };

export type ConsumeWorkspaceQuotaOutcome =
  | { ok: true; quota: WorkspaceQuota; remaining_units: number }
  | { ok: false; reason: ConsumeWorkspaceQuotaFailure };

function normalizeUserId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return UUID_PATTERN.test(normalized) ? normalized : null;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isWorkspaceQuota(value: unknown): value is WorkspaceQuota {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.user_id === 'string' &&
    UUID_PATTERN.test(row.user_id.toLowerCase()) &&
    isNonNegativeSafeInteger(row.quota_limit) &&
    isNonNegativeSafeInteger(row.consumed_units) &&
    row.consumed_units <= row.quota_limit &&
    typeof row.created_at === 'string' &&
    row.created_at.length > 0 &&
    typeof row.updated_at === 'string' &&
    row.updated_at.length > 0
  );
}

/** Same service-key header convention as other server-only PostgREST helpers. */
function serviceHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };
  // Opaque sb_ keys belong in `apikey` only; JWT-shaped service keys use both.
  if (!serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

function errorCodeOf(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const code = (payload as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

function toSuccessOutcome(quota: WorkspaceQuota) {
  return {
    ok: true as const,
    quota,
    remaining_units: quota.quota_limit - quota.consumed_units,
  };
}

/** Read one account's quota row via PostgREST (`service_role` only). */
export async function getWorkspaceQuota(userId: string): Promise<ReadWorkspaceQuotaOutcome> {
  const env = resolveServiceEnv();
  if (!env) return { ok: false, reason: 'not-configured' };

  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return { ok: false, reason: 'invalid-input' };

  const params = new URLSearchParams({
    select: 'user_id,quota_limit,consumed_units,created_at,updated_at',
    user_id: `eq.${normalizedUserId}`,
    limit: '1',
  });

  let res: Response;
  try {
    res = await fetch(`${env.url}/rest/v1/${WORKSPACE_QUOTAS_TABLE}?${params.toString()}`, {
      method: 'GET',
      headers: serviceHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(WORKSPACE_QUOTA_HTTP_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: 'unavailable' };
  }

  if (!res.ok) {
    // Includes 404 with PGRST205 / 42P01 when the migration has not been applied.
    return { ok: false, reason: 'unavailable' };
  }

  const payload: unknown = await res.json().catch(() => null);
  if (!Array.isArray(payload)) return { ok: false, reason: 'unavailable' };
  if (payload.length === 0) return { ok: false, reason: 'not-found' };
  if (payload.length !== 1 || !isWorkspaceQuota(payload[0])) {
    return { ok: false, reason: 'unavailable' };
  }
  if (payload[0].user_id.toLowerCase() !== normalizedUserId) {
    return { ok: false, reason: 'unavailable' };
  }
  return toSuccessOutcome(payload[0]);
}

/**
 * Atomically deduct `amount` units via `consume_workspace_quota(p_user_id, p_amount)`.
 *
 * Caller contract: do NOT invoke from a live user route or agent loop until
 * idempotent `refund / release` exists in Postgres.
 */
export async function consumeWorkspaceQuota(
  input: ConsumeWorkspaceQuotaInput
): Promise<ConsumeWorkspaceQuotaOutcome> {
  const env = resolveServiceEnv();
  if (!env) return { ok: false, reason: 'not-configured' };

  const normalizedUserId = normalizeUserId(input.userId);
  if (!normalizedUserId || !isPositiveSafeInteger(input.amount)) {
    return { ok: false, reason: 'invalid-input' };
  }

  let res: Response;
  try {
    res = await fetch(`${env.url}/rest/v1/rpc/${CONSUME_WORKSPACE_QUOTA_RPC}`, {
      method: 'POST',
      headers: serviceHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(WORKSPACE_QUOTA_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        p_user_id: normalizedUserId,
        p_amount: input.amount,
      }),
    });
  } catch {
    return { ok: false, reason: 'unavailable' };
  }

  if (!res.ok) {
    const payload: unknown = await res.json().catch(() => null);
    const code = errorCodeOf(payload);
    switch (code) {
      case 'P0010':
        return { ok: false, reason: 'quota-exceeded' };
      case 'P0011':
        return { ok: false, reason: 'quota-not-configured' };
      case '22023':
      case '23514':
      case '22P02':
        return { ok: false, reason: 'invalid-input' };
      default:
        return { ok: false, reason: 'unavailable' };
    }
  }

  const payload: unknown = await res.json().catch(() => null);
  if (!isWorkspaceQuota(payload)) return { ok: false, reason: 'unavailable' };
  if (payload.user_id.toLowerCase() !== normalizedUserId) {
    return { ok: false, reason: 'unavailable' };
  }
  return toSuccessOutcome(payload);
}
