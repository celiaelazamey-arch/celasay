import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  clearSupabaseAuthCookies,
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';

export async function POST(req: NextRequest) {
  const { configured } = getPublicSupabaseConfig();
  const res = NextResponse.json({ ok: true }, { status: 200 });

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
