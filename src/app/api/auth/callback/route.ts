import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function redirectNoStore(target: URL | string): NextResponse {
  const res = NextResponse.redirect(target);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

export async function GET(req: NextRequest) {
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
    if (errorCode?.toLowerCase() === 'signup_disabled') {
      return redirectNoStore(new URL('/?auth_error=signup-disabled', req.url));
    }
    const msg = (errorDesc || errorParam || 'Authentication failed').slice(0, 300);
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent(msg)}`, req.url)
    );
  }

  const code = req.nextUrl.searchParams.get('code');
  if (!code) {
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent('Missing authorization code')}`, req.url)
    );
  }

  if (blockProjectTraffic()) return NextResponse.json({ ok: false, error: 'project-not-approved' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent('Supabase auth is not configured')}`, req.url)
    );
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirectNoStore(
        new URL(
          `/?auth_error=${encodeURIComponent(error.message.slice(0, 300))}`,
          req.url
        )
      );
    }
    return applyCookies(redirectNoStore(new URL('/', req.url)));
  } catch {
    return redirectNoStore(
      new URL(`/?auth_error=${encodeURIComponent('Authentication callback failed')}`, req.url)
    );
  }
}
