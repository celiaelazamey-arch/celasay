import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { GET as sessionGet } from '@/app/api/auth/session/route';
import { POST as signinPost } from '@/app/api/auth/signin/route';
import { POST as signupPost } from '@/app/api/auth/signup/route';
import { POST as signoutPost } from '@/app/api/auth/signout/route';
import { GET as oauthGet } from '@/app/api/auth/oauth/route';
import { GET as callbackGet } from '@/app/api/auth/callback/route';
import { requireUser } from '@/lib/requireAuth';
import { TEST_USER } from './helpers/authStub';

const PROJECT_REF = 'yqzhgogmtscoqejuxplv';
const COOKIE_NAME = `sb-${PROJECT_REF}-auth-token`;

function fakeJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: TEST_USER.id,
      email: TEST_USER.email,
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

function encodedCookieSession(): string {
  const json = JSON.stringify({
    access_token: fakeJwt(),
    refresh_token: 'refresh-token-123',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: TEST_USER,
  });
  return `base64-${Buffer.from(json, 'utf8').toString('base64url')}`;
}

describe('proxy.ts CSP nonce & isolation', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('emits unique per-request nonces with strict-dynamic and no unsafe-inline on script-src', async () => {
    const res1 = await proxy(new NextRequest('https://celasay.vercel.app/'));
    const res2 = await proxy(new NextRequest('https://celasay.vercel.app/'));

    const csp1 = res1.headers.get('content-security-policy') || '';
    const csp2 = res2.headers.get('content-security-policy') || '';

    const nonce1 = csp1.match(/script-src [^;]*'nonce-([^']+)'/)?.[1];
    const nonce2 = csp2.match(/script-src [^;]*'nonce-([^']+)'/)?.[1];

    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);

    const scriptDirective1 = csp1.split(';').find((d) => d.trim().startsWith('script-src')) || '';
    expect(scriptDirective1).toContain("'strict-dynamic'");
    expect(scriptDirective1).not.toContain("'unsafe-inline'");
    expect(scriptDirective1).not.toContain("'unsafe-eval'");
  });

  it('allows unsafe-inline script-src only for the isolated /preview-tab host', async () => {
    const res = await proxy(new NextRequest('https://celasay.vercel.app/preview-tab'));
    const csp = res.headers.get('content-security-policy') || '';
    const scriptDirective = csp.split(';').find((d) => d.trim().startsWith('script-src')) || '';
    expect(scriptDirective).toContain("'unsafe-inline'");
    expect(scriptDirective).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
  });
});

describe('@supabase/ssr HttpOnly cookie auth routes', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('GET /api/auth/session returns user: null without outbound calls when no cookie exists', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await sessionGet(new NextRequest('http://localhost/api/auth/session'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST /api/auth/signin sets HttpOnly Secure cookies and never leaks tokens in JSON', async () => {
    const jwt = fakeJwt();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          access_token: jwt,
          refresh_token: 'refresh-secret',
          expires_in: 3600,
          token_type: 'bearer',
          user: TEST_USER,
        })
      )
    );

    const req = new NextRequest('https://celasay.vercel.app/api/auth/signin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '10.1.0.1',
      },
      body: JSON.stringify({ email: TEST_USER.email, password: 'password123' }),
    });
    const res = await signinPost(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({ ok: true, user: TEST_USER });
    expect(JSON.stringify(body)).not.toContain(jwt);
    expect(JSON.stringify(body)).not.toContain('refresh-secret');

    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.includes(COOKIE_NAME) && /httponly/i.test(c) && /secure/i.test(c))).toBe(
      true
    );
  });

  it('POST /api/auth/signup supports email confirmation flow', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ user: { id: TEST_USER.id, email: TEST_USER.email } }))
    );

    const req = new NextRequest('https://celasay.vercel.app/api/auth/signup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '10.1.0.2',
      },
      body: JSON.stringify({ email: TEST_USER.email, password: 'password123' }),
    });
    const res = await signupPost(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: null, confirmationRequired: true });
  });

  it('POST /api/auth/signout clears auth cookies with Max-Age=0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 204 })));

    const req = new NextRequest('https://celasay.vercel.app/api/auth/signout', {
      method: 'POST',
      headers: {
        cookie: `${COOKIE_NAME}=${encodedCookieSession()}`,
        origin: 'https://celasay.vercel.app',
        'x-forwarded-proto': 'https',
      },
    });
    const res = await signoutPost(req);
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.includes(COOKIE_NAME) && /max-age=0/i.test(c) && /httponly/i.test(c))).toBe(
      true
    );
  });

  it('GET /api/auth/oauth rejects unsupported providers with a safe redirect origin', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://celasay.vercel.app');
    const res = await oauthGet(
      new NextRequest(
        'http://lohttps//celasay.vercel.appcalhost:3000/api/auth/oauth?provider=evil',
        { headers: { 'x-forwarded-for': '10.200.0.1' } }
      )
    );
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.origin).toBe('https://celasay.vercel.app');
    expect(location.searchParams.get('auth_error')).toBe('Unsupported OAuth provider');
  });

  it('GET /api/auth/callback surfaces provider errors and handles missing code safely', async () => {
    const errRes = await callbackGet(
      new NextRequest('https://celasay.vercel.app/api/auth/callback?error=access_denied')
    );
    expect(errRes.status).toBe(307);
    expect(errRes.headers.get('location')).toContain('auth_error=access_denied');

    const missingCodeRes = await callbackGet(
      new NextRequest('https://celasay.vercel.app/api/auth/callback')
    );
    expect(missingCodeRes.status).toBe(307);
    expect(missingCodeRes.headers.get('location')).toContain('auth_error=Missing');
  });

  it('requireUser authenticates requests carrying an HttpOnly @supabase/ssr cookie without Authorization header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/auth/v1/user')) {
          return Response.json(TEST_USER);
        }
        throw new Error(`Unexpected URL: ${String(input)}`);
      })
    );

    const req = new NextRequest('https://celasay.vercel.app/api/supabase', {
      method: 'GET',
      headers: {
        cookie: `${COOKIE_NAME}=${encodedCookieSession()}`,
        'x-forwarded-for': '10.1.0.3',
      },
    });
    const auth = await requireUser(req);
    expect(auth.ok).toBe(true);
    if (auth.ok) {
      expect(auth.user).toEqual(TEST_USER);
    }
  });
});
