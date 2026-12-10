import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import {
  clearSupabaseAuthCookies,
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function POST(req: NextRequest) {
  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json(
      { ok: false, error: `csrf-${csrf.reason}` },
      { status: 403, headers: NO_STORE }
    );
  }

  const limit = await enforceRateLimit(`auth-signout:${clientKey(req)}`, 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const { configured } = getPublicSupabaseConfig();
  const res = NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE });

  if (configured && hasSupabaseAuthCookie(req)) {
    try {
      const { supabase, applyCookies } = createSupabaseRouteClient(req);
      await supabase.auth.signOut();
      applyCookies(res);
    } catch {
      // Clear local HttpOnly auth cookies even if upstream signOut fails.
    }
  }

  return clearSupabaseAuthCookies(req, res);
}
