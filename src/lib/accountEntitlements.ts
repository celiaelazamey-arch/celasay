import { resolveServiceEnv } from '@/lib/supabaseServiceEnv';

/**
 * Phase 1 — account entitlements service-side client.
 *
 * Server-only helper used by `/api/admin/entitlements` AFTER `requireUser` and
 * the admin allowlist (`ADMIN_USER_IDS`) succeed. Never import from client code.
 *
 * Database boundary:
 * - Reads query PostgREST on `public.account_entitlements` with the service key
 *   (`service_role`). Table RLS is enabled with zero permissive policies, so
 *   `anon`/`authenticated` browser callers cannot read it directly.
 * - Writes go ONLY through `POST /rest/v1/rpc/admin_set_account_entitlement`,
 *   an invoker PL/pgSQL function that takes `pg_advisory_xact_lock` per account
 *   and checks `expected_version` inside the same transaction.
 *
 * Failure honesty:
 * - Missing service env -> `not-configured` (route maps to HTTP 503); fetch is never called.
 * - Network failure / timeout / non-2xx upstream / missing table or function
 *   (`42P01`, `PGRST205`, `42883`, `PGRST202`) / malformed 2xx payload -> `unavailable` (HTTP 503).
 *   A missing table on PostgREST often returns HTTP 404 with code `PGRST205`: that is
 *   still mapped to `unavailable` (503), never confused with `not-found` (HTTP 404 for an empty row).
 * - Concurrency/conflict codes are matched by Postgres SQLSTATE (`body.code`), NOT by the HTTP
 *   status of the PostgREST envelope (PostgREST commonly wraps `P0001` in HTTP 400):
 *     - `P0001`  -> `version-conflict`  (route -> 409 `entitlement-version-conflict`)
 *     - `23505`  -> `unique-conflict`   (route -> 409 `entitlement-unique-conflict`)
 *     - `23503`  -> `subject-not-found` (route -> 404 `entitlement-user-not-found`)
 *     - `22023` / `23514` / `22001` / `22P02` -> `invalid-input` (route -> 400)
 * - Upstream error messages and service keys are never returned to callers.
 */

export const ENTITLEMENT_PLANS = ['free', 'pro', 'team'] as const;
export type EntitlementPlan = (typeof ENTITLEMENT_PLANS)[number];

export const ENTITLEMENT_STATUSES = ['active', 'suspended', 'revoked'] as const;
export type EntitlementStatus = (typeof ENTITLEMENT_STATUSES)[number];

export const MAX_ENTITLEMENT_REASON_LENGTH = 500;
export const ENTITLEMENT_HTTP_TIMEOUT_MS = 2_500;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const ACCOUNT_ENTITLEMENTS_TABLE = 'account_entitlements';
const ADMIN_SET_ENTITLEMENT_RPC = 'admin_set_account_entitlement';

export interface AccountEntitlement {
  user_id: string;
  plan: EntitlementPlan;
  status: EntitlementStatus;
  version: number;
  updated_by: string | null;
  reason: string | null;
  created_at: string;
  updated_at: string;
}

export type ReadEntitlementFailure = 'not-configured' | 'unavailable' | 'not-found';

export type WriteEntitlementFailure =
  | 'not-configured'
  | 'unavailable'
  | 'version-conflict'
  | 'unique-conflict'
  | 'subject-not-found'
  | 'invalid-input';

export type ReadEntitlementOutcome =
  | { ok: true; entitlement: AccountEntitlement }
  | { ok: false; reason: ReadEntitlementFailure };

export type WriteEntitlementOutcome =
  | { ok: true; entitlement: AccountEntitlement }
  | { ok: false; reason: WriteEntitlementFailure };

export interface SetAccountEntitlementInput {
  userId: string;
  plan: EntitlementPlan;
  status: EntitlementStatus;
  expectedVersion: number;
  /** Verified admin id from requireUser — never taken from client payload. */
  actorId: string;
  reason?: string | null;
}

export interface ParsedAdminSetEntitlementBody {
  userId: string;
  plan: EntitlementPlan;
  status: EntitlementStatus;
  expectedVersion: number;
  reason: string | null;
}

export type ParseAdminSetEntitlementResult =
  | { ok: true; value: ParsedAdminSetEntitlementBody }
  | { ok: false };

function isPlan(value: unknown): value is EntitlementPlan {
  return typeof value === 'string' && (ENTITLEMENT_PLANS as readonly string[]).includes(value);
}

function isStatus(value: unknown): value is EntitlementStatus {
  return typeof value === 'string' && (ENTITLEMENT_STATUSES as readonly string[]).includes(value);
}

function isAccountEntitlement(value: unknown): value is AccountEntitlement {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.user_id === 'string' &&
    UUID_PATTERN.test(row.user_id) &&
    isPlan(row.plan) &&
    isStatus(row.status) &&
    typeof row.version === 'number' &&
    Number.isInteger(row.version) &&
    row.version >= 1 &&
    (row.updated_by === null || typeof row.updated_by === 'string') &&
    (row.reason === null || typeof row.reason === 'string') &&
    typeof row.created_at === 'string' &&
    typeof row.updated_at === 'string'
  );
}

/**
 * Validate untrusted JSON body for the admin entitlement write.
 * Extra client fields (`actorId`, `version`, `updated_by`, …) are ignored by construction.
 */
export function parseAdminSetEntitlementBody(value: unknown): ParseAdminSetEntitlementResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false };
  const body = value as Record<string, unknown>;

  if (typeof body.userId !== 'string') return { ok: false };
  const userId = body.userId.trim().toLowerCase();
  if (!UUID_PATTERN.test(userId)) return { ok: false };

  if (!isPlan(body.plan) || !isStatus(body.status)) return { ok: false };
  if (
    typeof body.expectedVersion !== 'number' ||
    !Number.isSafeInteger(body.expectedVersion) ||
    body.expectedVersion < 0
  ) {
    return { ok: false };
  }

  let reason: string | null = null;
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== 'string') return { ok: false };
    const trimmed = body.reason.trim();
    if (trimmed.length > MAX_ENTITLEMENT_REASON_LENGTH) return { ok: false };
    reason = trimmed.length > 0 ? trimmed : null;
  }

  return {
    ok: true,
    value: {
      userId,
      plan: body.plan,
      status: body.status,
      expectedVersion: body.expectedVersion,
      reason,
    },
  };
}

/** Same service-key header convention as `buildHeaders` in `/api/supabase`. */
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

/** Read one account's entitlement row via PostgREST (service_role only). */
export async function getAccountEntitlement(userId: string): Promise<ReadEntitlementOutcome> {
  const env = resolveServiceEnv();
  if (!env) return { ok: false, reason: 'not-configured' };

  const params = new URLSearchParams({
    select: 'user_id,plan,status,version,updated_by,reason,created_at,updated_at',
    user_id: `eq.${userId.trim().toLowerCase()}`,
    limit: '1',
  });

  let res: Response;
  try {
    res = await fetch(`${env.url}/rest/v1/${ACCOUNT_ENTITLEMENTS_TABLE}?${params.toString()}`, {
      method: 'GET',
      headers: serviceHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(ENTITLEMENT_HTTP_TIMEOUT_MS),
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
  if (payload.length !== 1 || !isAccountEntitlement(payload[0])) {
    return { ok: false, reason: 'unavailable' };
  }
  const expectedUser = userId.trim().toLowerCase();
  if (payload[0].user_id.toLowerCase() !== expectedUser) {
    return { ok: false, reason: 'unavailable' };
  }
  return { ok: true, entitlement: payload[0] };
}

/** Write one account's entitlement through the synchronized advisory-lock RPC. */
export async function adminSetAccountEntitlement(
  input: SetAccountEntitlementInput
): Promise<WriteEntitlementOutcome> {
  const env = resolveServiceEnv();
  if (!env) return { ok: false, reason: 'not-configured' };

  let res: Response;
  try {
    res = await fetch(`${env.url}/rest/v1/rpc/${ADMIN_SET_ENTITLEMENT_RPC}`, {
      method: 'POST',
      headers: serviceHeaders(env.serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(ENTITLEMENT_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        p_user_id: input.userId.trim().toLowerCase(),
        p_plan: input.plan,
        p_status: input.status,
        p_expected_version: input.expectedVersion,
        p_actor_id: input.actorId,
        p_reason: input.reason ?? null,
      }),
    });
  } catch {
    return { ok: false, reason: 'unavailable' };
  }

  if (!res.ok) {
    const payload: unknown = await res.json().catch(() => null);
    const code = errorCodeOf(payload);
    switch (code) {
      case 'P0001':
        return { ok: false, reason: 'version-conflict' };
      case '23505':
        return { ok: false, reason: 'unique-conflict' };
      case '23503':
        return { ok: false, reason: 'subject-not-found' };
      case '22023':
      case '23514':
      case '22001':
      case '22P02':
        return { ok: false, reason: 'invalid-input' };
      default:
        return { ok: false, reason: 'unavailable' };
    }
  }

  const payload: unknown = await res.json().catch(() => null);
  if (!isAccountEntitlement(payload)) return { ok: false, reason: 'unavailable' };
  return { ok: true, entitlement: payload };
}
