import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';

export interface PendingCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

export function isHttpsRequest(req: NextRequest): boolean {
  const forwarded = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === 'https';
  return req.nextUrl.protocol === 'https:';
}

export function hasSupabaseAuthCookie(req: NextRequest): boolean {
  return req.cookies
    .getAll()
    .some((cookie) => /^sb-.*-auth-token(?:\.\d+)?$/.test(cookie.name) && cookie.value.length > 0);
}

/**
 * Creates a per-request Supabase SSR client configured to store all session
 * and PKCE cookies as strict `HttpOnly` cookies (never readable by browser JS).
 */
export function createSupabaseRouteClient(req: NextRequest) {
  const { url, anonKey } = getPublicSupabaseConfig();
  const pendingCookies: PendingCookie[] = [];
  const pendingHeaders: Record<string, string> = {};
  const secure = isHttpsRequest(req);

  const supabase = createServerClient(url, anonKey, {
    // flowType is not set here on purpose: @supabase/ssr pins 'pkce' itself
    // after merging these options, so declaring it was dead configuration.
    auth: { experimental: { recoveryCodes: true } },
    cookies: {
      getAll() {
        return req.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          pendingCookies.push({
            name,
            value,
            options: {
              ...options,
              httpOnly: true,
              sameSite: options.sameSite ?? 'lax',
              path: options.path ?? '/',
              secure,
            },
          });
        }
        if (headers) {
          Object.assign(pendingHeaders, headers);
        }
      },
    },
  });

  function applyCookies<T extends Response>(res: T): T {
    if (pendingCookies.length === 0 && Object.keys(pendingHeaders).length === 0) {
      return res;
    }

    if (res instanceof NextResponse) {
      for (const c of pendingCookies) {
        res.cookies.set(c.name, c.value, c.options);
      }
    } else if (pendingCookies.length > 0) {
      const serializer = new NextResponse();
      for (const c of pendingCookies) {
        serializer.cookies.set(c.name, c.value, c.options);
      }
      for (const setCookieHeader of serializer.headers.getSetCookie()) {
        res.headers.append('Set-Cookie', setCookieHeader);
      }
    }

    for (const [key, value] of Object.entries(pendingHeaders)) {
      res.headers.set(key, value);
    }
    return res;
  }

  return { supabase, applyCookies, pendingCookies };
}

export function clearSupabaseAuthCookies(req: NextRequest, res: NextResponse): NextResponse {
  const secure = isHttpsRequest(req);
  for (const cookie of req.cookies.getAll()) {
    if (/^sb-.*-auth-token(?:\.\d+)?$/.test(cookie.name) || /^sb-.*-code-verifier$/.test(cookie.name)) {
      res.cookies.set(cookie.name, '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure,
        maxAge: 0,
      });
    }
  }
  res.headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
  return res;
}
