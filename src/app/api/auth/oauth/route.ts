import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig, OAUTH_PROVIDERS, type OAuthProvider } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { getAuthRedirectOrigin } from '@/lib/authRedirectOrigin';
import { classifyAuthError, type AuthErrorKey } from '@/lib/authMessages';
import { logStructuredEvent } from '@/lib/structuredLog';

function redirectNoStore(target: URL | string): NextResponse {
  const res = NextResponse.redirect(target);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

/**
 * Closed-code redirect, same contract as `/api/auth/callback`: the provider's
 * `error.message` never enters `?auth_error=`. It is classified server-side
 * into the `authMessages` allowlist (so "Provider is not enabled" still lands
 * on `provider-disabled`), and only the code + provider name are logged.
 */
function authErrorRedirect(appOrigin: string, code: AuthErrorKey, provider: string): NextResponse {
  // The provider param is attacker-controlled on the unsupported-provider
  // branch, so only allowlisted names may enter the log line.
  const logProvider = OAUTH_PROVIDERS.includes(provider as OAuthProvider) ? provider : 'other';
  logStructuredEvent('auth-oauth', 'denied', { code, provider: logProvider });
  return redirectNoStore(new URL(`/?auth_error=${code}`, appOrigin));
}

export async function GET(req: NextRequest) {
  const appOrigin = getAuthRedirectOrigin(req);
  const limit = await enforceRateLimit(`auth-oauth:${clientKey(req)}`, 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      {
        status: 429,
        headers: { 'Cache-Control': 'private, no-store', 'Retry-After': String(limit.retryAfterSec) },
      }
    );
  }

  const providerParam = req.nextUrl.searchParams.get('provider') || '';
  if (!OAUTH_PROVIDERS.includes(providerParam as OAuthProvider)) {
    return authErrorRedirect(appOrigin, 'provider-disabled', providerParam);
  }

  if (blockProjectTraffic()) return NextResponse.json({ ok: false, error: 'project-not-approved' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return authErrorRedirect(appOrigin, 'not-configured', providerParam);
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: providerParam as OAuthProvider,
      options: {
        redirectTo: `${appOrigin}/api/auth/callback`,
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url) {
      const code = error ? classifyAuthError(error.message) : 'unknown';
      return authErrorRedirect(appOrigin, code, providerParam);
    }
    return applyCookies(redirectNoStore(data.url));
  } catch {
    return authErrorRedirect(appOrigin, 'unknown', providerParam);
  }
}
