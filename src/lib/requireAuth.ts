import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { checkSupabaseAccessToken, type VerifiedAuthUser } from '@/lib/supabaseAuth';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';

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

export async function requireUser(req: NextRequest): Promise<RequireUserResult> {
  if (blockProjectTraffic()) {
    return { ok: false, response: NextResponse.json({ error: 'project-not-approved' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }) };
  }
  const result = await verifyIdentity(req);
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

async function verifyIdentity(req: NextRequest): Promise<RequireUserResult> {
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

    const result = await checkSupabaseAccessToken(req.headers.get('authorization'), url, apiKey);
    if (result.status === 'ok') return { ok: true, user: result.user };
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
