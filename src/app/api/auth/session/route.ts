import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  clearSupabaseAuthCookies,
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';

export async function GET(req: NextRequest) {
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return NextResponse.json(
      { ok: false, error: 'auth-not-configured', user: null },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (!hasSupabaseAuthCookie(req)) {
    return NextResponse.json(
      { ok: true, user: null },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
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
        NextResponse.json({ ok: true, user: null }, { status: 200 })
      );
    }

    if (!data.user?.id) {
      return clearSupabaseAuthCookies(
        req,
        NextResponse.json({ ok: true, user: null }, { status: 200 })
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
