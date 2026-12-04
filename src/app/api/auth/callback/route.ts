import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';

export async function GET(req: NextRequest) {
  const errorParam = req.nextUrl.searchParams.get('error');
  const errorDesc = req.nextUrl.searchParams.get('error_description');
  if (errorParam || errorDesc) {
    const msg = (errorDesc || errorParam || 'Authentication failed').slice(0, 300);
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent(msg)}`, req.url)
    );
  }

  const code = req.nextUrl.searchParams.get('code');
  if (!code) {
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent('Missing authorization code')}`, req.url)
    );
  }

  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent('Supabase auth is not configured')}`, req.url)
    );
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(
        new URL(
          `/?auth_error=${encodeURIComponent(error.message.slice(0, 300))}`,
          req.url
        )
      );
    }
    return applyCookies(NextResponse.redirect(new URL('/', req.url)));
  } catch {
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent('Authentication callback failed')}`, req.url)
    );
  }
}
