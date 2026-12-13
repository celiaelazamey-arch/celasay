import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { checkSupabaseAccessToken, type VerifiedAuthUser } from '@/lib/supabaseAuth';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { aalFromAccessToken, requiresAal2, shouldEnforceAal2 } from '@/lib/mfaPolicy';
import { isMfaEnabled } from '@/lib/mfaFlag';

/**
 * Sign-in is mandatory: every API route calls this first.
 *
 * Accepts either:
 * 1. An `HttpOnly` Supabase SSR session cookie (primary browser flow), or
 * 2. A `Bearer <access_token>` Authorization header (API/test callers).
 *
 * Fails closed: without a Supabase key to verify tokens with, nothing is served.
 */
export type RequireUserResult =
  | { ok: true; user: VerifiedAuthUser; applyCookies?: <T extends Response>(res: T) => T }
  | { ok: false; response: NextResponse };

function isRetryableAuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: unknown }).status;
  const name = (err as { name?: unknown }).name;
  if (typeof status === 'number' && (status >= 500 || status === 0)) return true;
  if (typeof name === 'string' && name.includes('Retryable')) return true;
  return false;
}

export async function requireUser(
  req: NextRequest,
  options: { enforceAal2?: boolean } = {}
): Promise<RequireUserResult> {
  if (blockProjectTraffic()) {
    return { ok: false, response: NextResponse.json({ error: 'project-not-approved' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }) };
  }
  const result = await verifyIdentity(req, options);
  // A stale tab may now be sending another account's cookies. The expected
  // account can only reject a request, never establish its identity.
  const expected = req.headers.get('x-expected-user');
  if (result.ok && expected !== null && expected !== result.user.id) {
    return { ok: false, response: NextResponse.json(
      { ok: false, error: 'account-changed' },
      { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
    ) };
  }
  return result;
}

async function verifyIdentity(
  req: NextRequest,
  options: { enforceAal2?: boolean } = {}
): Promise<RequireUserResult> {
  const enforceAal2 = options.enforceAal2 !== false;
  const { url, anonKey } = getPublicSupabaseConfig();
  const hasAuthHeader = req.headers.has('authorization');

  if (hasAuthHeader) {
    // Any project API key works as `apikey` for /auth/v1/user; the caller's own
    // access token is what gets verified.
    const apiKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() || anonKey;
    if (!apiKey) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            error: 'auth-not-configured',
            hint: 'Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_SERVICE_ROLE_KEY) in the server environment.',
          },
          { status: 503 }
        ),
      };
    }

    const gate = await enforceRateLimit(`auth-verify:${clientKey(req)}`, 120, 60_000);
    if (!gate.ok) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: 'rate-limited', retryAfterSec: gate.retryAfterSec },
          { status: 429, headers: { 'Retry-After': String(gate.retryAfterSec) } }
        ),
      };
    }

    const authorization = req.headers.get('authorization');
    const result = await checkSupabaseAccessToken(authorization, url, apiKey);
    if (result.status === 'ok') {
      // Cheap pure checks first: a user with no verified factor, or an exempt
      // path, never causes a Redis read.
      if (
        enforceAal2 &&
        shouldEnforceAal2(result.user.id, req.nextUrl.pathname) &&
        requiresAal2(result.aal, result.hasVerifiedFactor) &&
        (await isMfaEnabled())
      ) {
        return { ok: false, response: NextResponse.json({ ok: false, error: 'mfa-required' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } }) };
      }
      return { ok: true, user: result.user };
    }
    if (result.status === 'unavailable') {
      return {
        ok: false,
        response: NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 }),
      };
    }
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }),
    };
  }

  // Cookie-based @supabase/ssr HttpOnly auth flow: fast-fail without network
  // calls if no Supabase auth cookie is present on the request.
  if (!hasSupabaseAuthCookie(req)) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }),
    };
  }

  if (!anonKey) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: 'auth-not-configured',
          hint: 'Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) in the server environment.',
        },
        { status: 503 }
      ),
    };
  }

  const gate = await enforceRateLimit(`auth-verify:${clientKey(req)}`, 120, 60_000);
  if (!gate.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: gate.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(gate.retryAfterSec) } }
      ),
    };
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (isRetryableAuthError(error)) {
        return {
          ok: false,
          response: NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 }),
        };
      }
      return {
        ok: false,
        response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }),
      };
    }
    if (!data.user?.id) {
      return {
        ok: false,
        response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }),
      };
    }
    const hasVerifiedFactor = Array.isArray(data.user.factors) && data.user.factors.some((factor) => factor.status === 'verified');
    // Same ordering as the bearer path: no verified factor -> no switch read.
    if (enforceAal2 && shouldEnforceAal2(data.user.id, req.nextUrl.pathname) && hasVerifiedFactor && (await isMfaEnabled())) {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        // An unreadable session is not the same fact as an AAL1 session, and the
        // difference matters: 'mfa-required' tells the client to verify a code it
        // may already have verified, which is a dead end. When the user carries a
        // verified factor, say the truth — the session could not be read — and log
        // the reason so the failure is diagnosable instead of looking like a lockout.
        if (hasVerifiedFactor) {
          console.error('[auth] mfa gate could not read the session:', sessionError?.message ?? 'no access token in session');
        }
        return {
          ok: false,
          response: applyCookies(NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })),
        };
      }
      const currentLevel = aalFromAccessToken(accessToken);
      if (requiresAal2(currentLevel, hasVerifiedFactor)) {
        return {
          ok: false,
          response: applyCookies(NextResponse.json({ ok: false, error: 'mfa-required' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } })),
        };
      }
    }
    return {
      ok: true,
      user: { id: data.user.id, email: data.user.email },
      applyCookies,
    };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 }),
    };
  }
}
