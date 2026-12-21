import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import {
  AUTH_MAX_BODY_BYTES,
  checkRequestBodySize,
  payloadTooLargeResponse,
  readJsonBodyWithLimit,
  requestBodyTimeoutResponse,
} from '@/lib/bodyGuard';
import {
  UUID_PATTERN,
  adminSetAccountEntitlement,
  getAccountEntitlement,
  parseAdminSetEntitlementBody,
  type ReadEntitlementFailure,
  type WriteEntitlementFailure,
} from '@/lib/accountEntitlements';

/**
 * Phase 1 — `/api/admin/entitlements`
 *
 * Admin-only boundary over `account_entitlements`.
 *
 * Trust & order of guards:
 *   GET  : requireUser -> isAdminUser -> enforceRateLimit -> userId UUID check -> DB read
 *   POST : requireUser -> isAdminUser -> same-origin CSRF -> enforceRateLimit
 *          -> body framing/size preflight -> bounded JSON reader -> field validation -> locked RPC
 *
 * Status contract:
 *   401  unauthenticated (`requireUser`)
 *   403  `forbidden` (authenticated non-admin), `csrf-*` (cross-site mutation),
 *        or `mfa-required` propagated from `requireUser`
 *   409  `entitlement-version-conflict` (RPC `P0001` version precondition inside advisory lock)
 *        or `entitlement-unique-conflict` (SQL `23505`), or `account-changed` from `requireUser`
 *   503  `entitlements-not-configured` (missing service env) or `entitlements-unavailable`
 *        (DB/network/timeout/migration not applied) — never a fabricated success; also `requireUser` 503s
 *   429  route-level rate limit exceeded
 *   400  invalid query/body field (`400 invalid-json` / `400 invalid-content-length` on malformed body)
 *   413  body exceeds 16 KiB · 408 body read deadline exceeded
 *   404  entitlement row absent on GET (`entitlement-not-found`) or target `auth.users` missing on write (`23503`)
 *   200  `{ ok: true, entitlement }` (`Cache-Control: private, no-store` on every response)
 */

const ADMIN_WRITE_RATE_LIMIT = 30;
const ADMIN_READ_RATE_LIMIT = 60;
const ADMIN_RATE_WINDOW_MS = 60_000;

const CSRF_ERRORS = {
  'origin-mismatch': 'csrf-origin-mismatch',
  'origin-null-with-cookie-session': 'csrf-origin-forbidden',
  'missing-origin-with-cookie-session': 'csrf-origin-required',
} as const;

function isAdminUser(userId: string): boolean {
  const raw = (process.env.ADMIN_USER_IDS || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId);
}

function jsonResponse(body: Record<string, unknown>, status: number, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...extraHeaders },
  });
}

function readFailureResponse(reason: ReadEntitlementFailure): NextResponse {
  switch (reason) {
    case 'not-configured':
      return jsonResponse({ ok: false, error: 'entitlements-not-configured' }, 503);
    case 'not-found':
      return jsonResponse({ ok: false, error: 'entitlement-not-found' }, 404);
    case 'unavailable':
    default:
      return jsonResponse({ ok: false, error: 'entitlements-unavailable' }, 503);
  }
}

function writeFailureResponse(reason: WriteEntitlementFailure): NextResponse {
  switch (reason) {
    case 'not-configured':
      return jsonResponse({ ok: false, error: 'entitlements-not-configured' }, 503);
    case 'version-conflict':
      return jsonResponse({ ok: false, error: 'entitlement-version-conflict' }, 409);
    case 'unique-conflict':
      return jsonResponse({ ok: false, error: 'entitlement-unique-conflict' }, 409);
    case 'subject-not-found':
      return jsonResponse({ ok: false, error: 'entitlement-user-not-found' }, 404);
    case 'invalid-input':
      return jsonResponse({ ok: false, error: 'invalid-entitlement-input' }, 400);
    case 'unavailable':
    default:
      return jsonResponse({ ok: false, error: 'entitlements-unavailable' }, 503);
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireUser(req);
  if (!auth.ok) {
    auth.response.headers.set('Cache-Control', 'private, no-store');
    return auth.response;
  }

  if (!isAdminUser(auth.user.id)) {
    const denied = jsonResponse({ ok: false, error: 'forbidden' }, 403);
    return auth.applyCookies ? auth.applyCookies(denied) : denied;
  }

  const limit = await enforceRateLimit(`admin-entitlements:read:${auth.user.id}`, ADMIN_READ_RATE_LIMIT, ADMIN_RATE_WINDOW_MS);
  if (!limit.ok) {
    const limited = jsonResponse(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      429,
      { 'Retry-After': String(limit.retryAfterSec) }
    );
    return auth.applyCookies ? auth.applyCookies(limited) : limited;
  }

  const userId = (req.nextUrl.searchParams.get('userId') ?? '').trim().toLowerCase();
  if (!UUID_PATTERN.test(userId)) {
    const badQuery = jsonResponse({ ok: false, error: 'invalid-user-id' }, 400);
    return auth.applyCookies ? auth.applyCookies(badQuery) : badQuery;
  }

  const outcome = await getAccountEntitlement(userId);
  const response = outcome.ok
    ? jsonResponse({ ok: true, entitlement: outcome.entitlement }, 200)
    : readFailureResponse(outcome.reason);
  return auth.applyCookies ? auth.applyCookies(response) : response;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireUser(req);
  if (!auth.ok) {
    auth.response.headers.set('Cache-Control', 'private, no-store');
    return auth.response;
  }

  if (!isAdminUser(auth.user.id)) {
    const denied = jsonResponse({ ok: false, error: 'forbidden' }, 403);
    return auth.applyCookies ? auth.applyCookies(denied) : denied;
  }

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    const csrfDenied = jsonResponse({ ok: false, error: CSRF_ERRORS[csrf.reason] }, 403);
    return auth.applyCookies ? auth.applyCookies(csrfDenied) : csrfDenied;
  }

  const limit = await enforceRateLimit(`admin-entitlements:write:${auth.user.id}`, ADMIN_WRITE_RATE_LIMIT, ADMIN_RATE_WINDOW_MS);
  if (!limit.ok) {
    const limited = jsonResponse(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      429,
      { 'Retry-After': String(limit.retryAfterSec) }
    );
    return auth.applyCookies ? auth.applyCookies(limited) : limited;
  }

  const sizeCheck = checkRequestBodySize(req, AUTH_MAX_BODY_BYTES);
  if (!sizeCheck.ok) {
    const sizeResponse = sizeCheck.response ?? jsonResponse({ ok: false, error: 'invalid-content-length' }, 400);
    sizeResponse.headers.set('Cache-Control', 'private, no-store');
    return auth.applyCookies ? auth.applyCookies(sizeResponse) : sizeResponse;
  }

  const bodyRead = await readJsonBodyWithLimit(req, AUTH_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    const bodyError =
      bodyRead.reason === 'payload-too-large'
        ? payloadTooLargeResponse(bodyRead.maxBytes)
        : bodyRead.reason === 'timeout'
          ? requestBodyTimeoutResponse()
          : jsonResponse({ ok: false, error: 'invalid-json' }, 400);
    return auth.applyCookies ? auth.applyCookies(bodyError) : bodyError;
  }

  const parsed = parseAdminSetEntitlementBody(bodyRead.body);
  if (!parsed.ok) {
    const invalidBody = jsonResponse({ ok: false, error: 'invalid-entitlement-input' }, 400);
    return auth.applyCookies ? auth.applyCookies(invalidBody) : invalidBody;
  }

  // `p_actor_id` is always the verified admin caller — never a client-supplied id.
  const outcome = await adminSetAccountEntitlement({
    ...parsed.value,
    actorId: auth.user.id,
  });
  const response = outcome.ok
    ? jsonResponse({ ok: true, entitlement: outcome.entitlement }, 200)
    : writeFailureResponse(outcome.reason);
  return auth.applyCookies ? auth.applyCookies(response) : response;
}
