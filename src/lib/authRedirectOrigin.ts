import type { NextRequest } from 'next/server';

/**
 * Use the configured canonical origin for production OAuth callbacks. This
 * avoids sending Supabase a callback assembled from a malformed proxy Host
 * header; development/preview keep the request origin so their PKCE cookies
 * remain on the same host that started OAuth.
 */
export function getAuthRedirectOrigin(req: NextRequest): string {
  if (process.env.VERCEL_ENV !== 'production') return req.nextUrl.origin;

  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) {
    try {
      const url = new URL(configured);
      const isCanonicalHttps =
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        url.pathname === '/' &&
        !url.search &&
        !url.hash &&
        url.hostname !== 'localhost' &&
        url.hostname !== '127.0.0.1';
      if (isCanonicalHttps) return url.origin;
    } catch {
      // Fail closed to the validated request origin below. Never concatenate
      // URL fragments or fall back to an arbitrary external destination.
    }
  }

  // Production must never inherit a malformed Host / forwarded-host value.
  // If the optional canonical URL is invalid, use the known production origin.
  if (process.env.VERCEL_ENV === 'production') return 'https://celasay.vercel.app';

  return req.nextUrl.origin;
}
