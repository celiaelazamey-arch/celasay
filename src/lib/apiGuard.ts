import { NextRequest, NextResponse } from 'next/server';
import { checkCookieSameOrigin, type CsrfRejection } from '@/lib/csrfGuard';
import { requireUser, type RequireUserResult } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { logStructuredEvent } from '@/lib/structuredLog';
import type { VerifiedAuthUser } from '@/lib/supabaseAuth';

/**
 * Unified front guard for authenticated API routes — pilot slice.
 *
 * Why this exists: every guarded route repeated the same three checks by
 * hand (identity → same-origin → rate limit), and `apiAccessMatrix` could
 * only verify them by scanning each handler's source for the right calls.
 * A route that forgot one check was a silent hole until the matrix (or an
 * attacker) noticed. `withApiGuard` makes the sequence structural: the
 * handler only runs after all three pass, in this fixed order:
 *
 *   identity (`requireUser`) → same-origin (`checkCookieSameOrigin`, unless
 *   `csrf: false`) → per-user rate limit (`enforceRateLimit`).
 *
 * Identity first so an unknown caller never consumes a real user's quota
 * bucket; origin before quota so a forged cross-site request cannot drain
 * the victim's bucket or earn a truthful 429. Same ordering rationale as
 * `guardWriteRequest` (the Supabase-write guard), which keeps its own
 * deletion-specific Arabic hints and stays separate on purpose.
 *
 * Every response — guard denial or handler success — carries
 * `x-request-id`, and denials are logged with that id (route path + reason
 * only, never bodies or identities) so a support report can be tied to one
 * server log line.
 *
 * Pilot scope: the connector disconnect routes (github, dropbox). Migration
 * is incremental per route; `apiAccessMatrix` treats `withApiGuard` as an
 * auth guard alongside `requireUser`/`guardWriteRequest`.
 */

/** Canonical shape for a caller-supplied `x-request-id` to be honored. */
export const REQUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ApiGuardDeps {
  verifyUser: (req: NextRequest) => Promise<RequireUserResult>;
  checkOrigin: (req: NextRequest) => { ok: true } | { ok: false; reason: CsrfRejection };
  rateLimit: (
    key: string,
    limit: number,
    windowMs: number
  ) => Promise<{ ok: boolean; retryAfterSec?: number }>;
  newRequestId?: () => string;
}

const defaultDeps: ApiGuardDeps = {
  verifyUser: (req) => requireUser(req),
  checkOrigin: (req) => checkCookieSameOrigin(req),
  rateLimit: async (key, limit, windowMs) => {
    const r = await enforceRateLimit(key, limit, windowMs);
    return { ok: r.ok, retryAfterSec: r.retryAfterSec };
  },
};

export interface ApiGuardOptions {
  /** Builds the per-user rate-limit key from the verified user id. */
  rateLimitKey: (userId: string) => string;
  limit: number;
  windowMs: number;
  /** Set false only for bearer-only surfaces that never carry cookies. */
  csrf?: boolean;
  /**
   * Called once when the per-user limit denies a request, before the 429 is
   * returned. Content-free by contract: callers record a closed-enum metric
   * (e.g. `recordConnectorRateLimit`) and must not log identities or bodies.
   */
  onRateLimited?: () => void;
}

export interface ApiGuardContext {
  user: VerifiedAuthUser;
  applyCookies?: <T extends Response>(res: T) => T;
  requestId: string;
}

export type ApiGuardHandler = (ctx: ApiGuardContext) => Promise<NextResponse>;

export async function withApiGuard(
  req: NextRequest,
  options: ApiGuardOptions,
  handler: ApiGuardHandler,
  deps: ApiGuardDeps = defaultDeps
): Promise<NextResponse> {
  // Strict passthrough: a caller-supplied id is honored only in canonical
  // UUID shape (trimmed + lowercased); anything else mints fresh. The regex
  // alphabet admits no control characters, so honoring it cannot inject
  // into log lines. One computation serves rejection and success alike.
  const incomingId = req.headers.get('x-request-id')?.trim().toLowerCase();
  const requestId = deps.newRequestId
    ? deps.newRequestId()
    : incomingId && REQUEST_ID_RE.test(incomingId)
      ? incomingId
      : crypto.randomUUID();
  const withRequestId = <T extends NextResponse>(res: T): T => {
    res.headers.set('x-request-id', requestId);
    return res;
  };

  const auth = await deps.verifyUser(req);
  if (!auth.ok) return withRequestId(auth.response);

  if (options.csrf !== false) {
    const csrf = deps.checkOrigin(req);
    if (!csrf.ok) {
      logStructuredEvent('api-guard', 'csrf-denied', {
        requestId,
        reason: csrf.reason,
        path: req.nextUrl.pathname,
      });
      return withRequestId(
        NextResponse.json({ ok: false, error: `csrf-${csrf.reason}` }, { status: 403 })
      );
    }
  }

  const limit = await deps.rateLimit(options.rateLimitKey(auth.user.id), options.limit, options.windowMs);
  if (!limit.ok) {
    logStructuredEvent('api-guard', 'rate-limited', {
      requestId,
      path: req.nextUrl.pathname,
    });
    options.onRateLimited?.();
    return withRequestId(
      NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      )
    );
  }

  const res = await handler({ user: auth.user, applyCookies: auth.applyCookies, requestId });
  return withRequestId(res);
}
