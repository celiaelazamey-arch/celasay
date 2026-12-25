import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig, OAUTH_PROVIDERS, type OAuthProvider } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { getAuthRedirectOrigin } from '@/lib/authRedirectOrigin';

function redirectNoStore(target: URL | string): NextResponse {
  const res = NextResponse.redirect(target);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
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
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent('Unsupported OAuth provider')}`, appOrigin)
    );
  }

  if (blockProjectTraffic()) return NextResponse.json({ ok: false, error: 'project-not-approved' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent('Supabase auth is not configured')}`, appOrigin)
    );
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
      return redirectNoStore(
        new URL(
          `/?auth_error=${encodeURIComponent(error?.message || 'OAuth initiation failed')}`,
          appOrigin
        )
      );
    }
    return applyCookies(redirectNoStore(data.url));
  } catch {
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent('OAuth initiation failed')}`, appOrigin)
    );
  }
}
