import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig, OAUTH_PROVIDERS, type OAuthProvider } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';

export async function GET(req: NextRequest) {
  const providerParam = req.nextUrl.searchParams.get('provider') || '';
  if (!OAUTH_PROVIDERS.includes(providerParam as OAuthProvider)) {
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent('Unsupported OAuth provider')}`, req.url)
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
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: providerParam as OAuthProvider,
      options: {
        redirectTo: `${req.nextUrl.origin}/api/auth/callback`,
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url) {
      return NextResponse.redirect(
        new URL(
          `/?auth_error=${encodeURIComponent(error?.message || 'OAuth initiation failed')}`,
          req.url
        )
      );
    }
    return applyCookies(NextResponse.redirect(data.url));
  } catch {
    return NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent('OAuth initiation failed')}`, req.url)
    );
  }
}
