import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';

export function buildAppCsp(
  nonce: string,
  options: { isDev: boolean; allowPreviewSrcdoc?: boolean }
): string {
  const { isDev, allowPreviewSrcdoc = false } = options;
  const scriptSrc = allowPreviewSrcdoc
    ? `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`;

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://vitals.vercel-insights.com",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://*.supabase.co",
    "frame-ancestors 'self'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString('base64');
}

export async function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const isDev = process.env.NODE_ENV === 'development';
  const allowPreviewSrcdoc = request.nextUrl.pathname.startsWith('/preview-tab');
  const csp = buildAppCsp(nonce, { isDev, allowPreviewSrcdoc });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set('Content-Security-Policy', csp);

  // Refresh HttpOnly @supabase/ssr session cookies before Server Components run
  // whenever an auth cookie is present on the request.
  if (hasSupabaseAuthCookie(request) && getPublicSupabaseConfig().configured) {
    try {
      const { supabase, applyCookies } = createSupabaseRouteClient(request);
      await supabase.auth.getUser();
      applyCookies(response);
    } catch {
      // Never block page rendering if Supabase Auth is temporarily unreachable.
    }
  }

  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
