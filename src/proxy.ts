import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import {
  createSupabaseRouteClient,
  hasSupabaseAuthCookie,
} from '@/lib/supabaseServerAuth';

/**
 * أصول مسموح لها بتأطير الصفحة (frame-ancestors) عند تعطيل X-Frame-Options.
 *
 * الافتراضي في الإنتاج: لا شيء — الصفحة لا تُؤطَّر من أصلٍ آخر.
 * تُفعَّل فقط عبر متغيّر بيئة صريح (PREVIEW_FRAME_ANCESTORS) لتشغيل معاينة
 * حيّة داخل iframe (بيئة المعاينة في Arena مثلاً)، ولا تُوسَّع تلقائياً.
 */
const FRAME_ANCESTOR_ORIGIN =
  /^https:\/\/[a-z0-9*](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9*](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/i;

/** يُقبل فقط ما هو https origin (مع * اختياري) — لا schemes أخرى ولا حقن. */
export function parseFrameAncestors(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const origin = part.trim();
    if (!origin || !FRAME_ANCESTOR_ORIGIN.test(origin)) continue;
    seen.add(origin);
  }
  return [...seen];
}

export function buildAppCsp(
  nonce: string,
  options: { isDev: boolean; allowPreviewSrcdoc?: boolean; frameAncestors?: string[] }
): string {
  const { isDev, allowPreviewSrcdoc = false, frameAncestors = [] } = options;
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
    `frame-ancestors 'self'${frameAncestors.length ? ' ' + frameAncestors.join(' ') : ''}`,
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
  const frameAncestors = parseFrameAncestors(process.env.PREVIEW_FRAME_ANCESTORS);
  const csp = buildAppCsp(nonce, { isDev, allowPreviewSrcdoc, frameAncestors });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set('Content-Security-Policy', csp);

  // X-Frame-Options لا يعبّر عن أصول. الافتراضي يبقى SAMEORIGIN (منع التأطير)،
  // ويُحذف فقط عند allowlist صريحة، إذ يبقى frame-ancestors هو الحاكم.
  if (frameAncestors.length) {
    response.headers.delete('x-frame-options');
  } else {
    response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  }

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
