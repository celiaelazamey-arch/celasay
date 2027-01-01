import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import * as supabaseServerAuth from '@/lib/supabaseServerAuth';
import { GET as sessionGet } from '@/app/api/auth/session/route';
import { GET as callbackGet } from '@/app/api/auth/callback/route';
import { GET as oauthGet } from '@/app/api/auth/oauth/route';
import { POST as signinPost } from '@/app/api/auth/signin/route';
import { POST as signupPost } from '@/app/api/auth/signup/route';

const PROJECT_REF = 'yqzhgogmtscoqejuxplv';
const AUTH_COOKIE = `sb-${PROJECT_REF}-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJ0ZXN0In0`;

let ipSeq = 1;
function nextIp(): string {
  const b = Math.floor(ipSeq / 250) + 1;
  const c = (ipSeq % 250) + 1;
  ipSeq += 1;
  return `10.99.${b}.${c}`;
}

function mockRouteClient(auth: Record<string, unknown>, setHeader?: [string, string]) {
  const spy = vi.fn();
  const applyCookies = <T extends Response>(res: T): T => {
    spy(res);
    if (setHeader) res.headers.append(setHeader[0], setHeader[1]);
    return res;
  };
  const mfa = {
    getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null })),
    listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })),
    recoveryCodes: { getStatus: vi.fn(async () => ({ data: null, error: { code: 'mfa_recovery_codes_enroll_not_enabled' } })) },
    ...((auth.mfa as Record<string, unknown> | undefined) ?? {}),
  };
  vi.spyOn(supabaseServerAuth, 'createSupabaseRouteClient').mockReturnValue({
    supabase: { auth: { ...auth, mfa } } as unknown as ReturnType<
      typeof supabaseServerAuth.createSupabaseRouteClient
    >['supabase'],
    applyCookies,
    pendingCookies: [],
  });
  return { applyCookies, applyCookiesSpy: spy };
}

describe('requireUser cookie & rate-limit branches (fail-closed)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('rate-limits Bearer verification after 120 req/min with Retry-After', async () => {
    const ip = nextIp();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'bad' }), { status: 401 }))
    );
    let last = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': ip, authorization: 'Bearer bad-token' },
      })
    );
    for (let i = 1; i < 121; i += 1) {
      last = await requireUser(
        new NextRequest('https://celasay.vercel.app/api/github', {
          headers: { 'x-forwarded-for': ip, authorization: 'Bearer bad-token' },
        })
      );
      if (!last.ok && last.response.status === 429) break;
    }
    expect(last.ok).toBe(false);
    if (!last.ok) {
      expect(last.response.status).toBe(429);
      expect(last.response.headers.get('retry-after')).toBeTruthy();
      expect((await last.response.json()).error).toBe('rate-limited');
    }
  });

  it('returns 503 auth-not-configured when auth cookie exists without public anon key', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_only');
    const res = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(503);
      expect((await res.response.json()).error).toBe('auth-not-configured');
    }
  });

  it('rate-limits cookie verification after 120 req/min with Retry-After', async () => {
    const ip = nextIp();
    mockRouteClient({
      getUser: vi.fn(async () => ({
        data: { user: null },
        error: { status: 401, name: 'AuthApiError', message: 'expired' },
      })),
    });
    let last = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': ip, cookie: AUTH_COOKIE },
      })
    );
    for (let i = 1; i < 121; i += 1) {
      last = await requireUser(
        new NextRequest('https://celasay.vercel.app/api/github', {
          headers: { 'x-forwarded-for': ip, cookie: AUTH_COOKIE },
        })
      );
      if (!last.ok && last.response.status === 429) break;
    }
    expect(last.ok).toBe(false);
    if (!last.ok) {
      expect(last.response.status).toBe(429);
      expect(last.response.headers.get('retry-after')).toBeTruthy();
    }
  });

  it.each([
    ['HTTP 502', { status: 502, name: 'AuthApiError', message: 'bad gateway' }],
    ['status 0 network failure', { status: 0, name: 'AuthUnknownError', message: 'offline' }],
    ['Retryable error name', { name: 'AuthRetryableFetchError', message: 'timeout' }],
  ])('maps cookie getUser %s to 503 auth-unavailable', async (_label, err) => {
    mockRouteClient({ getUser: vi.fn(async () => ({ data: { user: null }, error: err })) });
    const res = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(503);
      expect((await res.response.json()).error).toBe('auth-unavailable');
    }
  });

  it('returns 401 when cookie getUser returns non-retryable error or missing user id', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({
        data: { user: null },
        error: { status: 401, name: 'AuthApiError', message: 'invalid jwt' },
      })),
    });
    const r1 = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.response.status).toBe(401);

    vi.restoreAllMocks();
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: { id: '' } }, error: null })),
    });
    const r2 = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.response.status).toBe(401);
  });

  it('returns 503 when cookie getUser throws unexpectedly', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => {
        throw new Error('socket hang up');
      }),
    });
    const res = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(503);
      expect((await res.response.json()).error).toBe('auth-unavailable');
    }
  });

  it('returns verified user + applyCookies on valid cookie session', async () => {
    const { applyCookies } = mockRouteClient({
      getUser: vi.fn(async () => ({
        data: { user: { id: 'u-123', email: 'owner@example.com', factors: [] } },
        error: null,
      })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: 'header.eyJhbGwiOiJhb2wxIn0.sig' } }, error: null })),
    });
    const res = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.user).toEqual({ id: 'u-123', email: 'owner@example.com' });
      expect(res.applyCookies).toBe(applyCookies);
    }
  });

  it('does not fall through to cookie when Authorization header is empty', async () => {
    const spy = vi.spyOn(supabaseServerAuth, 'createSupabaseRouteClient');
    const res = await requireUser(
      new NextRequest('https://celasay.vercel.app/api/github', {
        headers: { 'x-forwarded-for': nextIp(), authorization: '', cookie: AUTH_COOKIE },
      })
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('GET /api/auth/session full branch coverage', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('returns 503 with private, no-store when Supabase is unconfigured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const res = await sessionGet(
      new NextRequest('https://celasay.vercel.app/api/auth/session', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ ok: false, error: 'auth-not-configured', user: null });
  });

  it('returns user and forwards refreshed cookies on valid session', async () => {
    const { applyCookiesSpy } = mockRouteClient(
      {
        getUser: vi.fn(async () => ({
          data: { user: { id: 'u-1', email: 'a@example.com' } },
          error: null,
        })),
      },
      ['Set-Cookie', `sb-${PROJECT_REF}-auth-token=refreshed; HttpOnly; Path=/`]
    );
    const res = await sessionGet(
      new NextRequest('https://celasay.vercel.app/api/auth/session', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(applyCookiesSpy).toHaveBeenCalledTimes(1);
    expect(res.headers.get('set-cookie')).toContain('refreshed');
    expect(await res.json()).toEqual({
      ok: true,
      user: { id: 'u-1', email: 'a@example.com' },
    });
  });

  it.each([
    ['HTTP 503', { status: 503, name: 'AuthApiError', message: 'down' }],
    ['status 0', { status: 0, name: 'AuthError', message: 'offline' }],
    ['Retryable error', { name: 'AuthRetryableFetchError', message: 'retry' }],
  ])('returns 503 without clearing cookies on transient %s', async (_label, err) => {
    mockRouteClient({ getUser: vi.fn(async () => ({ data: { user: null }, error: err })) });
    const res = await sessionGet(
      new NextRequest('https://celasay.vercel.app/api/auth/session', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('clears auth cookies and returns null user on expired session or empty user id', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => ({
        data: { user: null },
        error: { status: 401, name: 'AuthApiError', message: 'expired' },
      })),
    });
    const r1 = await sessionGet(
      new NextRequest('https://celasay.vercel.app/api/auth/session', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ ok: true, user: null });
    expect(r1.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(r1.headers.get('cache-control')).toContain('no-store');

    vi.restoreAllMocks();
    mockRouteClient({
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    });
    const r2 = await sessionGet(
      new NextRequest('https://celasay.vercel.app/api/auth/session', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ ok: true, user: null });
    expect(r2.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('returns 503 with private, no-store when getUser throws', async () => {
    mockRouteClient({
      getUser: vi.fn(async () => {
        throw new Error('network reset');
      }),
    });
    const res = await sessionGet(
      new NextRequest('https://celasay.vercel.app/api/auth/session', {
        headers: { 'x-forwarded-for': nextIp(), cookie: AUTH_COOKIE },
      })
    );
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ ok: false, error: 'auth-unavailable', user: null });
  });
});

describe('GET /api/auth/callback full branch coverage', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('redirects with a closed code — never the raw provider description — when provider sends error', async () => {
    const longDesc = 'x'.repeat(400);
    const res = await callbackGet(
      new NextRequest(
        `https://celasay.vercel.app/api/auth/callback?error=access_denied&error_description=${longDesc}`,
        { headers: { 'x-forwarded-for': nextIp() } }
      )
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const loc = new URL(res.headers.get('location') || '');
    expect(loc.searchParams.get('auth_error')).toBe('access-denied');
    expect(res.headers.get('location')).not.toContain('xxx');
  });

  it('names the closed sign-up gate when Supabase redirects with error_code=signup_disabled', async () => {
    const res = await callbackGet(
      new NextRequest(
        'https://celasay.vercel.app/api/auth/callback?error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance',
        { headers: { 'x-forwarded-for': nextIp() } }
      )
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const loc = new URL(res.headers.get('location') || '');
    expect(loc.searchParams.get('auth_error')).toBe('signup-disabled');
  });

  it('redirects with config error when code is present but Supabase is unconfigured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const res = await callbackGet(
      new NextRequest('https://celasay.vercel.app/api/auth/callback?code=pkce-123', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('location')).toContain('auth_error=not-configured');
  });

  it('redirects with a closed code — never the raw exchange message — when exchangeCodeForSession returns error', async () => {
    mockRouteClient({
      exchangeCodeForSession: vi.fn(async () => ({ error: { message: 'e'.repeat(350) } })),
    });
    const res = await callbackGet(
      new NextRequest('https://celasay.vercel.app/api/auth/callback?code=bad-code', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get('location') || '');
    expect(loc.searchParams.get('auth_error')).toBe('unknown');
    expect(res.headers.get('location')).not.toContain('eee');
  });

  it('redirects to / and applies session cookies when exchangeCodeForSession succeeds', async () => {
    const { applyCookiesSpy } = mockRouteClient(
      { exchangeCodeForSession: vi.fn(async () => ({ error: null })) },
      ['Set-Cookie', `sb-${PROJECT_REF}-auth-token=ok; HttpOnly; Path=/`]
    );
    const res = await callbackGet(
      new NextRequest('https://celasay.vercel.app/api/auth/callback?code=good-code', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://celasay.vercel.app/');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(applyCookiesSpy).toHaveBeenCalledTimes(1);
  });

  it('redirects with generic error when exchangeCodeForSession throws', async () => {
    mockRouteClient({
      exchangeCodeForSession: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    const res = await callbackGet(
      new NextRequest('https://celasay.vercel.app/api/auth/callback?code=boom', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('location')).toContain('auth_error=unknown');
  });
});

describe('GET /api/auth/oauth full branch coverage', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('redirects with config error when Supabase is unconfigured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const res = await oauthGet(
      new NextRequest('https://celasay.vercel.app/api/auth/oauth?provider=google', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('location')).toContain('auth_error=not-configured');
  });

  it('redirects to auth_error when signInWithOAuth errors or returns no URL', async () => {
    mockRouteClient({
      signInWithOAuth: vi.fn(async () => ({
        data: { url: null },
        error: { message: 'Provider is not enabled' },
      })),
    });
    const r1 = await oauthGet(
      new NextRequest('https://celasay.vercel.app/api/auth/oauth?provider=google', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(r1.status).toBe(307);
    // The provider sentence is classified server-side into the closed code,
    // never reflected into the redirect URL itself.
    expect(r1.headers.get('location')).toContain('auth_error=provider-disabled');
    expect(r1.headers.get('location')).not.toContain('Provider');

    vi.restoreAllMocks();
    mockRouteClient({
      signInWithOAuth: vi.fn(async () => ({ data: { url: null }, error: null })),
    });
    const r2 = await oauthGet(
      new NextRequest('https://celasay.vercel.app/api/auth/oauth?provider=google', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(r2.status).toBe(307);
    expect(r2.headers.get('location')).toContain('auth_error=unknown');
  });

  it('redirects to provider URL with PKCE cookies and explicit callback redirectTo', async () => {
    const signInWithOAuth = vi.fn(async () => ({
      data: { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=xyz' },
      error: null,
    }));
    const { applyCookiesSpy } = mockRouteClient(
      { signInWithOAuth },
      ['Set-Cookie', `sb-${PROJECT_REF}-code-verifier=abc; HttpOnly; Path=/`]
    );
    const res = await oauthGet(
      new NextRequest('https://celasay.vercel.app/api/auth/oauth?provider=google', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth?state=xyz'
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(applyCookiesSpy).toHaveBeenCalledTimes(1);
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'https://celasay.vercel.app/api/auth/callback',
        skipBrowserRedirect: true,
      },
    });
  });

  it('redirects with generic error when signInWithOAuth throws', async () => {
    mockRouteClient({
      signInWithOAuth: vi.fn(async () => {
        throw new Error('upstream reset');
      }),
    });
    const res = await oauthGet(
      new NextRequest('https://celasay.vercel.app/api/auth/oauth?provider=google', {
        headers: { 'x-forwarded-for': nextIp() },
      })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('auth_error=unknown');
  });
});

describe('POST /api/auth/signin & /api/auth/signup full branch coverage', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('signin rejects unconfigured (503), malformed/array JSON (400), and missing credentials (400)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const r503 = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: '{}',
      })
    );
    expect(r503.status).toBe(503);

    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    const rBadJson = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: 'not-json',
      })
    );
    expect(rBadJson.status).toBe(400);

    const rArray = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: '[]',
      })
    );
    expect(rArray.status).toBe(400);

    const rEmpty = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: '  ', password: '' }),
      })
    );
    expect(rEmpty.status).toBe(400);
  });

  it('signin handles 5xx (503), invalid credentials (401), thrown errors (503), and rate limit (429)', async () => {
    mockRouteClient({
      signInWithPassword: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 502, message: 'bad gateway' },
      })),
    });
    const r503 = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'secret-password' }),
      })
    );
    expect(r503.status).toBe(503);

    vi.restoreAllMocks();
    mockRouteClient({
      signInWithPassword: vi.fn(async () => ({
        data: { user: { id: 'u' }, session: null },
        error: null,
      })),
    });
    const r401 = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'wrong' }),
      })
    );
    expect(r401.status).toBe(401);

    vi.restoreAllMocks();
    mockRouteClient({
      signInWithPassword: vi.fn(async () => {
        throw new Error('timeout');
      }),
    });
    const rThrow = await signinPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signin', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'secret-password' }),
      })
    );
    expect(rThrow.status).toBe(503);

    const ip = nextIp();
    let last: Response | null = null;
    for (let i = 0; i < 21; i += 1) {
      last = await signinPost(
        new NextRequest('https://celasay.vercel.app/api/auth/signin', {
          method: 'POST',
          headers: { 'x-forwarded-for': ip },
          body: '{}',
        })
      );
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
  });

  it('signup rejects unconfigured (503), malformed/array JSON (400), short password (400), and rate limit (429)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const r503 = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: '{}',
      })
    );
    expect(r503.status).toBe(503);

    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    const rBad = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: '{bad',
      })
    );
    expect(rBad.status).toBe(400);

    const rArr = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: '[1]',
      })
    );
    expect(rArr.status).toBe(400);

    const rShort = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: '12345' }),
      })
    );
    expect(rShort.status).toBe(400);

    const ip = nextIp();
    let last: Response | null = null;
    for (let i = 0; i < 11; i += 1) {
      last = await signupPost(
        new NextRequest('https://celasay.vercel.app/api/auth/signup', {
          method: 'POST',
          headers: { 'x-forwarded-for': ip },
          body: '{}',
        })
      );
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
  });

  it('signup handles 5xx (503), disabled-signup 400, immediate session, email confirmation, and throws (503)', async () => {
    mockRouteClient({
      signUp: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 500, message: 'internal' },
      })),
    });
    const r503 = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'password123' }),
      })
    );
    expect(r503.status).toBe(503);

    vi.restoreAllMocks();
    mockRouteClient({
      signUp: vi.fn(async () => ({
        data: { user: null, session: null },
        error: { status: 422, message: 'Signups not allowed for this instance' },
      })),
    });
    const r400 = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'password123' }),
      })
    );
    expect(r400.status).toBe(400);
    // كان هذا التوقّع يطلب التسريب نفسه: نص المزوّد حرفيًا في رد الـ API.
    // الآن الرمز ثابت، وأي تفصيل يكشف وجود الحساب أو إعداد الخادم يبقى داخليًا.
    const body400 = await r400.json();
    expect(body400.error).toBe('signup-failed');
    expect(JSON.stringify(body400)).not.toContain('Signups not allowed');

    vi.restoreAllMocks();
    const { applyCookiesSpy } = mockRouteClient({
      signUp: vi.fn(async () => ({
        data: { user: { id: 'u-new', email: 'a@b.com' }, session: { access_token: 'tok' } },
        error: null,
      })),
    });
    const rImmediate = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'password123' }),
      })
    );
    expect(rImmediate.status).toBe(200);
    expect(rImmediate.headers.get('cache-control')).toBe('private, no-store');
    expect(applyCookiesSpy).toHaveBeenCalledTimes(1);
    expect(await rImmediate.json()).toEqual({
      ok: true,
      user: { id: 'u-new', email: 'a@b.com' },
      confirmationRequired: false,
    });

    vi.restoreAllMocks();
    const signUpSpy = vi.fn(async () => ({
      data: { user: { id: 'u-pending', email: 'a@b.com' }, session: null },
      error: null,
    }));
    mockRouteClient({ signUp: signUpSpy });
    const rConfirm = await signupPost(
      new NextRequest('http://lohttps//celasay.vercel.appcalhost:3000/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'password123' }),
      })
    );
    // The confirmation link must use the canonical origin, never a raw
    // proxy-mangled Host header.
    expect(signUpSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        options: { emailRedirectTo: 'https://celasay.vercel.app/api/auth/callback' },
      })
    );
    expect(rConfirm.status).toBe(200);
    expect(rConfirm.headers.get('cache-control')).toBe('private, no-store');
    expect(await rConfirm.json()).toEqual({
      ok: true,
      user: null,
      confirmationRequired: true,
    });

    vi.restoreAllMocks();
    mockRouteClient({
      signUp: vi.fn(async () => {
        throw new Error('dns failure');
      }),
    });
    const rThrow = await signupPost(
      new NextRequest('https://celasay.vercel.app/api/auth/signup', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ email: 'a@b.com', password: 'password123' }),
      })
    );
    expect(rThrow.status).toBe(503);
  });
});

describe('supabaseServerAuth helpers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('isHttpsRequest honors first x-forwarded-proto entry and falls back to URL protocol', () => {
    expect(
      supabaseServerAuth.isHttpsRequest(
        new NextRequest('http://internal/api/auth/session', {
          headers: { 'x-forwarded-proto': 'https, http' },
        })
      )
    ).toBe(true);
    expect(
      supabaseServerAuth.isHttpsRequest(
        new NextRequest('https://celasay.vercel.app/api/auth/session', {
          headers: { 'x-forwarded-proto': 'http' },
        })
      )
    ).toBe(false);
    expect(
      supabaseServerAuth.isHttpsRequest(new NextRequest('https://celasay.vercel.app/'))
    ).toBe(true);
  });

  it('applyCookies serializes HttpOnly cookies onto a plain Web Response', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `https://${PROJECT_REF}.supabase.co`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    const req = new NextRequest('https://celasay.vercel.app/api/auth/session');
    const { applyCookies, pendingCookies } = supabaseServerAuth.createSupabaseRouteClient(req);
    pendingCookies.push({
      name: `sb-${PROJECT_REF}-auth-token`,
      value: 'tok123',
      options: { httpOnly: true, sameSite: 'lax', path: '/', secure: true },
    });
    const plain = new Response('ok', { status: 200 });
    const out = applyCookies(plain);
    expect(out).toBe(plain);
    const setCookie = out.headers.get('set-cookie') || '';
    expect(setCookie).toContain(`sb-${PROJECT_REF}-auth-token=tok123`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');

    const emptyClient = supabaseServerAuth.createSupabaseRouteClient(req);
    const nextRes = NextResponse.json({ ok: true });
    expect(emptyClient.applyCookies(nextRes)).toBe(nextRes);
  });
});
