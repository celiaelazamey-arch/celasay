import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  clearSupabaseAuthCookies,
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(req: NextRequest) {
  const limit = await enforceRateLimit(`auth-session:${clientKey(req)}`, 120, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec, user: null },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  if (blockProjectTraffic()) return NextResponse.json({ ok: false, error: 'project-not-approved' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return NextResponse.json(
      { ok: false, error: 'auth-not-configured', user: null },
      { status: 503, headers: NO_STORE }
    );
  }

  if (!hasSupabaseAuthCookie(req)) {
    return NextResponse.json(
      { ok: true, user: null },
      { status: 200, headers: NO_STORE }
    );
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      const status = (error as { status?: number }).status;
      if ((typeof status === 'number' && (status >= 500 || status === 0)) || error.name?.includes('Retryable')) {
        return NextResponse.json(
          { ok: false, error: 'auth-unavailable', user: null },
          { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }
      return clearSupabaseAuthCookies(
        req,
        NextResponse.json({ ok: true, user: null }, { status: 200, headers: NO_STORE })
      );
    }

    if (!data.user?.id) {
      return clearSupabaseAuthCookies(
        req,
        NextResponse.json({ ok: true, user: null }, { status: 200, headers: NO_STORE })
      );
    }

    const res = NextResponse.json(
      {
        ok: true,
        user: { id: data.user.id, email: data.user.email },
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
    );
    return applyCookies(res);
  } catch {
    return NextResponse.json(
      { ok: false, error: 'auth-unavailable', user: null },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
}
