import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { getAuthRedirectOrigin } from '@/lib/authRedirectOrigin';
import { classifyAuthError, type AuthErrorKey } from '@/lib/authMessages';
import { logStructuredEvent } from '@/lib/structuredLog';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function redirectNoStore(target: URL | string): NextResponse {
  const res = NextResponse.redirect(target);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

/**
 * Redirects with a CLOSED error code only (`?auth_error=access-denied`).
 *
 * The provider's `error_description` / `error.message` text never enters the
 * URL: anything in a redirect target is written to browser history, proxy and
 * server logs, and can be forged by anyone who can send the victim a link.
 * The raw provider text is used HERE, server-side, only to pick a code from
 * the allowlist in `authMessages` (`classifyAuthError`); the diagnostic trail
 * kept in the server log is the code plus the provider's machine-readable
 * error token — never the human sentence, which may echo an email address.
 */
function authErrorRedirect(appOrigin: string, code: AuthErrorKey): NextResponse {
  return redirectNoStore(new URL(`/?auth_error=${code}`, appOrigin));
}

/** Keeps only a machine-shaped provider token for the log; anything else is `other`. */
function loggableProviderError(raw: string | null): string {
  return raw && /^[a-z0-9_]{1,64}$/i.test(raw) ? raw : 'other';
}

export async function GET(req: NextRequest) {
  const appOrigin = getAuthRedirectOrigin(req);
  const limit = await enforceRateLimit(`auth-callback:${clientKey(req)}`, 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const errorParam = req.nextUrl.searchParams.get('error');
  const errorDesc = req.nextUrl.searchParams.get('error_description');
  const errorCode = req.nextUrl.searchParams.get('error_code');
  if (errorParam || errorDesc || errorCode) {
    // Supabase reports a closed sign-up gate as `error=access_denied` with
    // `error_code=signup_disabled`. Without this branch the generic
    // access-denied wording hides the real cause from a new Google account.
    const code: AuthErrorKey =
      errorCode?.toLowerCase() === 'signup_disabled'
        ? 'signup-disabled'
        : classifyAuthError(`${errorParam ?? ''} ${errorDesc ?? ''}`);
    logStructuredEvent('auth-callback', 'provider-error', {
      code,
      providerError: loggableProviderError(errorParam),
    });
    return authErrorRedirect(appOrigin, code);
  }

  const code = req.nextUrl.searchParams.get('code');
  if (!code) {
    logStructuredEvent('auth-callback', 'missing-code', {});
    return authErrorRedirect(appOrigin, 'unknown');
  }

  if (blockProjectTraffic()) return NextResponse.json({ ok: false, error: 'project-not-approved' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    logStructuredEvent('auth-callback', 'not-configured', {});
    return authErrorRedirect(appOrigin, 'not-configured');
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      const errCode = classifyAuthError(error.message);
      logStructuredEvent('auth-callback', 'exchange-failed', {
        code: errCode,
        status: typeof error.status === 'number' ? error.status : null,
      });
      return authErrorRedirect(appOrigin, errCode);
    }
    return applyCookies(redirectNoStore(new URL('/', appOrigin)));
  } catch {
    logStructuredEvent('auth-callback', 'exchange-threw', {});
    return authErrorRedirect(appOrigin, 'unknown');
  }
}
