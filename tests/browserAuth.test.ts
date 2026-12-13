import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  completeAuthFromCallback,
  fetchAuthAvailability,
  fetchAuthUser,
  fetchCookieAuthSession,
  fetchEnabledOAuthProviders,
  getOAuthCookieUrl,
  getOAuthSignInUrl,
  getPublicSupabaseConfig,
  loadBrowserAuthSession,
  parseAuthCallbackHash,
  refreshBrowserSession,
  saveBrowserAuthSession,
  scrubLegacyAuthStorage,
  sessionNeedsRefresh,
  signInWithEmail,
  signInWithEmailCookie,
  signOutBrowserSession,
  signOutCookieSession,
  signUpWithEmail,
  signUpWithEmailCookie,
  type BrowserAuthSession,
} from '../src/lib/supabaseBrowserAuth';
import { DEFAULT_SUPABASE_URL } from '../src/lib/supabaseConfig';

describe('parseAuthCallbackHash', () => {
  it('ignores fragments that are not an auth callback', () => {
    expect(parseAuthCallbackHash('')).toBeNull();
    expect(parseAuthCallbackHash('#')).toBeNull();
    expect(parseAuthCallbackHash('#section-2')).toBeNull();
    // An access token without a refresh token is not a usable session.
    expect(parseAuthCallbackHash('#access_token=abc')).toBeNull();
  });

  it('extracts tokens from a successful redirect', () => {
    const result = parseAuthCallbackHash(
      '#access_token=aaa.bbb.ccc&expires_in=1800&refresh_token=rrr&token_type=bearer&type=signup'
    );
    expect(result).toEqual({
      kind: 'tokens',
      tokens: { access_token: 'aaa.bbb.ccc', refresh_token: 'rrr', expires_in: 1800 },
    });
  });

  it('falls back to one hour when expires_in is missing or invalid', () => {
    const result = parseAuthCallbackHash('#access_token=a&refresh_token=r&expires_in=nope');
    expect(result).toMatchObject({ kind: 'tokens', tokens: { expires_in: 3600 } });
  });

  it('reports provider errors with a readable message', () => {
    const result = parseAuthCallbackHash(
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    expect(result).toEqual({
      kind: 'error',
      message: 'Email link is invalid or has expired',
    });
  });

  it('prefers the error over any tokens in the same fragment', () => {
    const result = parseAuthCallbackHash('#access_token=a&refresh_token=r&error=server_error');
    expect(result).toEqual({ kind: 'error', message: 'server_error' });
  });
});

describe('sessionNeedsRefresh', () => {
  it('is false while the token is comfortably valid', () => {
    expect(sessionNeedsRefresh({ expires_at: 2000 }, 1000)).toBe(false);
  });

  it('is true once inside the safety window or already expired', () => {
    expect(sessionNeedsRefresh({ expires_at: 1060 }, 1000)).toBe(true);
    expect(sessionNeedsRefresh({ expires_at: 1030 }, 1000)).toBe(true);
    expect(sessionNeedsRefresh({ expires_at: 900 }, 1000)).toBe(true);
  });
});

describe('refreshBrowserSession', () => {
  const base: BrowserAuthSession = {
    access_token: 'old-access',
    refresh_token: 'old-refresh',
    expires_at: 0,
    user: { id: 'user-1', email: 'a@example.com' },
  };

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  });

  it('returns a new session and sends the refresh token with the public key', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: 'new-access',
          refresh_token: 'new-refresh',
          expires_in: 3600,
          user: { id: 'user-1', email: 'a@example.com' },
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await refreshBrowserSession({ ...base, refresh_token: 'r-ok' });
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.session.access_token).toBe('new-access');
      expect(result.session.refresh_token).toBe('new-refresh');
      expect(result.session.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000));
    }

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.supabase.co/auth/v1/token?grant_type=refresh_token');
    expect((init.headers as Record<string, string>).apikey).toBe('sb_publishable_test');
    expect(JSON.parse(String(init.body))).toEqual({ refresh_token: 'r-ok' });
  });

  it('reports a rejected refresh token as invalid (user must sign in again)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"invalid_grant"}', { status: 400 }))
    );
    expect(await refreshBrowserSession({ ...base, refresh_token: 'r-bad' })).toEqual({
      status: 'invalid',
    });
  });

  it('keeps the session on server or network trouble', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 503 })));
    expect(await refreshBrowserSession({ ...base, refresh_token: 'r-503' })).toEqual({
      status: 'unavailable',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      })
    );
    expect(await refreshBrowserSession({ ...base, refresh_token: 'r-offline' })).toEqual({
      status: 'unavailable',
    });
  });

  it('shares one request between concurrent callers (refresh tokens are single-use)', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ access_token: 'n', refresh_token: 'n-r', expires_in: 60 }),
          { status: 200 }
        )
    );
    vi.stubGlobal('fetch', fetchMock);

    const session = { ...base, refresh_token: 'r-shared' };
    const [a, b] = await Promise.all([
      refreshBrowserSession(session),
      refreshBrowserSession(session),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    // The user is kept when the response does not include one.
    if (a.status === 'ok') expect(a.session.user).toEqual(base.user);
  });
});

describe('fetchEnabledOAuthProviders', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  });

  const settings = (external: Record<string, unknown>) =>
    vi.fn(async () => new Response(JSON.stringify({ external, disable_signup: false }), { status: 200 }));

  it('returns no provider when the project only has email sign-in', async () => {
    const fetchMock = settings({ email: true, github: false, google: false, apple: false });
    vi.stubGlobal('fetch', fetchMock);

    expect(await fetchEnabledOAuthProviders()).toEqual([]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.supabase.co/auth/v1/settings');
    expect(new Headers(init.headers).get('apikey')).toBe('sb_publishable_test');
  });

  it('returns only the providers that are switched on', async () => {
    vi.stubGlobal('fetch', settings({ email: true, github: true, google: false }));
    expect(await fetchEnabledOAuthProviders()).toEqual(['github']);

    vi.stubGlobal('fetch', settings({ github: true, google: true }));
    expect(await fetchEnabledOAuthProviders()).toEqual(['github', 'google']);
  });

  it('does not treat a missing or non-boolean flag as enabled', async () => {
    vi.stubGlobal('fetch', settings({ github: 'true', email: true }));
    expect(await fetchEnabledOAuthProviders()).toEqual([]);
  });

  it('returns null (unknown) on a network error, an error status, or an unexpected body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect(await fetchEnabledOAuthProviders()).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"Invalid API key"}', { status: 401 })));
    expect(await fetchEnabledOAuthProviders()).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}', { status: 200 })));
    expect(await fetchEnabledOAuthProviders()).toBeNull();
  });

  it('returns null without calling the network when the public key is missing', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchEnabledOAuthProviders()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchAuthAvailability (signup state)', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  });

  const withSettings = (body: Record<string, unknown>) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));

  it('reports signup closed when the project says disable_signup is true', async () => {
    withSettings({ external: { email: true }, disable_signup: true });
    const { fetchAuthAvailability } = await import('@/lib/supabaseBrowserAuth');
    expect(await fetchAuthAvailability()).toEqual({ providers: [], signupDisabled: true });
  });

  it('reports signup open when the flag is false', async () => {
    withSettings({ external: { email: true }, disable_signup: false });
    const { fetchAuthAvailability } = await import('@/lib/supabaseBrowserAuth');
    expect(await fetchAuthAvailability()).toEqual({ providers: [], signupDisabled: false });
  });

  it('treats a missing or non-boolean flag as unknown, never as closed', async () => {
    withSettings({ external: { email: true } });
    const { fetchAuthAvailability } = await import('@/lib/supabaseBrowserAuth');
    expect((await fetchAuthAvailability()).signupDisabled).toBeNull();

    withSettings({ external: { email: true }, disable_signup: 'true' });
    expect((await fetchAuthAvailability()).signupDisabled).toBeNull();
  });

  it('returns unknown for both fields when the settings call fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"nope"}', { status: 401 })));
    const { fetchAuthAvailability } = await import('@/lib/supabaseBrowserAuth');
    expect(await fetchAuthAvailability()).toEqual({ providers: null, signupDisabled: null });
  });

  it('returns unknown without calling fetch when public key is missing', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchAuthAvailability()).toEqual({ providers: null, signupDisabled: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('handles network errors and missing external object cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('timeout');
      })
    );
    expect(await fetchAuthAvailability()).toEqual({ providers: null, signupDisabled: null });

    withSettings({ disable_signup: true });
    expect(await fetchAuthAvailability()).toEqual({ providers: null, signupDisabled: true });

    withSettings({ external: { github: true, google: false }, disable_signup: false });
    expect(await fetchAuthAvailability()).toEqual({ providers: ['github'], signupDisabled: false });
  });
});

describe('getPublicSupabaseConfig & legacy storage scrubbing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  });

  it('falls back to DEFAULT_SUPABASE_URL and supports both anon and publishable keys', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    expect(getPublicSupabaseConfig()).toEqual({
      url: DEFAULT_SUPABASE_URL,
      anonKey: '',
      configured: false,
    });

    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_pub_1';
    expect(getPublicSupabaseConfig()).toEqual({
      url: DEFAULT_SUPABASE_URL,
      anonKey: 'sb_pub_1',
      configured: true,
    });

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://custom.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'legacy_anon_1';
    expect(getPublicSupabaseConfig()).toEqual({
      url: 'https://custom.supabase.co',
      anonKey: 'legacy_anon_1',
      configured: true,
    });
  });

  it('loadBrowserAuthSession always returns null and scrubLegacyAuthStorage handles SSR & browser', () => {
    expect(loadBrowserAuthSession()).toBeNull();
    // SSR / Node environment where window is undefined — must not throw.
    expect(() => scrubLegacyAuthStorage()).not.toThrow();

    const removeItem = vi.fn();
    vi.stubGlobal('window', { localStorage: { removeItem } });
    saveBrowserAuthSession({
      access_token: 'a',
      refresh_token: 'r',
      expires_at: 9999,
      user: { id: 'u1' },
    });
    expect(removeItem).toHaveBeenCalledWith('celasay_auth_session_v1');
    expect(loadBrowserAuthSession()).toBeNull();
  });

  it('swallows localStorage exceptions during scrubbing', () => {
    const removeItem = vi.fn(() => {
      throw new Error('SecurityError');
    });
    vi.stubGlobal('window', { localStorage: { removeItem } });
    expect(() => scrubLegacyAuthStorage()).not.toThrow();
    expect(removeItem).toHaveBeenCalledTimes(1);
  });
});

describe('cookie auth helpers (/api/auth/*)', () => {
  let removeItem: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    removeItem = vi.fn();
    vi.stubGlobal('window', { localStorage: { removeItem } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetchCookieAuthSession returns user on 200 with no-store', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, user: { id: 'u-1', email: 'u@example.com' } }), {
        status: 200,
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchCookieAuthSession()).toEqual({
      user: { id: 'u-1', email: 'u@example.com' },
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', {
      method: 'GET',
      cache: 'no-store',
    });
  });

  it('fetchCookieAuthSession distinguishes auth-not-configured 503 from outage 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: 'auth-not-configured' }), { status: 503 })
      )
    );
    expect(await fetchCookieAuthSession()).toEqual({
      user: null,
      unavailable: true,
      notConfigured: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'upstream' }), { status: 503 }))
    );
    expect(await fetchCookieAuthSession()).toEqual({ user: null, unavailable: true });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>503</html>', { status: 503 })));
    expect(await fetchCookieAuthSession()).toEqual({ user: null, unavailable: true });
  });

  it('fetchCookieAuthSession returns null user on 200 empty, non-OK, or invalid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, user: null }), { status: 200 }))
    );
    expect(await fetchCookieAuthSession()).toEqual({ user: null });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('unauthorized', { status: 401 })));
    expect(await fetchCookieAuthSession()).toEqual({ user: null });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 200 })));
    expect(await fetchCookieAuthSession()).toEqual({ user: null });
  });

  it('signInWithEmailCookie posts credentials, scrubs legacy storage, and handles errors', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, user: { id: 'u-2', email: 'x@example.com' } }), {
        status: 200,
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await signInWithEmailCookie('x@example.com', 'secret123')).toEqual({
      user: { id: 'u-2', email: 'x@example.com' },
      mfaRequired: false,
      mfaFactorId: null,
    });
    expect(removeItem).toHaveBeenCalledWith('celasay_auth_session_v1');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Wrong password' }), { status: 401 }))
    );
    // بعد إصلاح الفشل الآمن: نص المزوّد لا يصل إلى المتصفح، بل رمز ثابت.
    // هذا هو ما يغلق تعداد الحسابات: «Wrong password» و«User not found» يصيران
    // الردّ نفسه، فلا يعرف المهاجم أيّهما صحيح.
    await expect(signInWithEmailCookie('x@example.com', 'bad')).rejects.toThrow(
      'invalid-credentials'
    );

    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 500 })));
    await expect(signInWithEmailCookie('x@example.com', 'bad')).rejects.toThrow(
      'invalid-credentials'
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, user: {} }), { status: 200 }))
    );
    await expect(signInWithEmailCookie('x@example.com', 'bad')).rejects.toThrow(
      'invalid-credentials'
    );
  });

  it('signUpWithEmailCookie handles immediate session, confirmation flow, and errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            user: { id: 'u-3', email: 'new@example.com' },
            confirmationRequired: false,
          }),
          { status: 200 }
        )
      )
    );
    expect(await signUpWithEmailCookie('new@example.com', 'password123')).toEqual({
      user: { id: 'u-3', email: 'new@example.com' },
      confirmationRequired: false,
    });
    expect(removeItem).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, user: null, confirmationRequired: true }), {
          status: 200,
        })
      )
    );
    expect(await signUpWithEmailCookie('new@example.com', 'password123')).toEqual({
      user: null,
      confirmationRequired: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Signups disabled' }), { status: 403 }))
    );
    // نفس المبدأ: «Signups disabled» تكشف إعداد الخادم، و«User already
    // registered» تكشف وجود الحساب. رمز واحد للجميع.
    await expect(signUpWithEmailCookie('new@example.com', 'password123')).rejects.toThrow(
      'signup-failed'
    );

    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad-gateway', { status: 502 })));
    await expect(signUpWithEmailCookie('new@example.com', 'password123')).rejects.toThrow(
      'signup-failed'
    );
  });

  it('signOutCookieSession scrubs storage even when fetch rejects', async () => {
    const okFetch = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', okFetch);
    await signOutCookieSession();
    expect(okFetch).toHaveBeenCalledWith('/api/auth/signout', { method: 'POST' });
    expect(removeItem).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      })
    );
    await expect(signOutCookieSession()).resolves.toBeUndefined();
    expect(removeItem).toHaveBeenCalledTimes(2);
  });

  it('getOAuthCookieUrl encodes the provider query param', () => {
    expect(getOAuthCookieUrl('github')).toBe('/api/auth/oauth?provider=github');
    expect(getOAuthCookieUrl('google')).toBe('/api/auth/oauth?provider=google');
  });
});

describe('direct Supabase Auth REST helpers', () => {
  let removeItem: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    removeItem = vi.fn();
    vi.stubGlobal('window', { localStorage: { removeItem } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  it('signInWithEmail throws when public key is missing', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(signInWithEmail('a@b.com', 'pw')).rejects.toThrow('is not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signInWithEmail succeeds with explicit and default expires_in and surfaces error messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            access_token: 'at-1',
            refresh_token: 'rt-1',
            expires_in: 1200,
            user: { id: 'u-10', email: 'a@b.com' },
          }),
          { status: 200 }
        )
      )
    );
    const s1 = await signInWithEmail('a@b.com', 'pw');
    expect(s1.access_token).toBe('at-1');
    expect(s1.user).toEqual({ id: 'u-10', email: 'a@b.com' });
    expect(removeItem).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            access_token: 'at-2',
            refresh_token: 'rt-2',
            user: { id: 'u-10' },
          }),
          { status: 200 }
        )
      )
    );
    const now = Math.floor(Date.now() / 1000);
    const s2 = await signInWithEmail('a@b.com', 'pw');
    expect(s2.expires_at).toBeGreaterThanOrEqual(now + 3595);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error_description: 'Invalid login' }), { status: 400 })
      )
    );
    await expect(signInWithEmail('a@b.com', 'bad')).rejects.toThrow('Invalid login');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ msg: 'Rate limited' }), { status: 429 }))
    );
    await expect(signInWithEmail('a@b.com', 'bad')).rejects.toThrow('Rate limited');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
    await expect(signInWithEmail('a@b.com', 'bad')).rejects.toThrow('Invalid email or password');
  });

  it('signUpWithEmail covers missing key, immediate session, confirmation pending, and errors', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    await expect(signUpWithEmail('a@b.com', 'pw')).rejects.toThrow('is not configured');
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            access_token: 'at',
            refresh_token: 'rt',
            user: { id: 'u-20', email: 'n@b.com' },
          }),
          { status: 200 }
        )
      )
    );
    const immediate = await signUpWithEmail('n@b.com', 'pw');
    expect(immediate.confirmationRequired).toBe(false);
    expect(immediate.session?.user).toEqual({ id: 'u-20', email: 'n@b.com' });
    expect(removeItem).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 'u-21' }), { status: 200 }))
    );
    expect(await signUpWithEmail('n@b.com', 'pw')).toEqual({
      session: null,
      confirmationRequired: true,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error_description: 'Signups disabled' }), { status: 422 })
      )
    );
    await expect(signUpWithEmail('n@b.com', 'pw')).rejects.toThrow('Signups disabled');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ msg: 'Weak password' }), { status: 400 }))
    );
    await expect(signUpWithEmail('n@b.com', 'pw')).rejects.toThrow('Weak password');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 500 })));
    await expect(signUpWithEmail('n@b.com', 'pw')).rejects.toThrow('Sign up failed');
  });

  it('getOAuthSignInUrl encodes provider and redirect_to', () => {
    expect(getOAuthSignInUrl('google', 'https://celasay.vercel.app/auth?next=/app')).toBe(
      'https://example.supabase.co/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Fcelasay.vercel.app%2Fauth%3Fnext%3D%2Fapp'
    );
  });

  it('signOutBrowserSession calls logout only when token and key exist, and always scrubs storage', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    await signOutBrowserSession('tok-1');
    expect(fetchMock).toHaveBeenCalledWith('https://example.supabase.co/auth/v1/logout', {
      method: 'POST',
      headers: {
        apikey: 'sb_publishable_test',
        Authorization: 'Bearer tok-1',
      },
    });
    expect(removeItem).toHaveBeenCalledTimes(1);

    // Network failure swallowed
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      })
    );
    await expect(signOutBrowserSession('tok-2')).resolves.toBeUndefined();
    expect(removeItem).toHaveBeenCalledTimes(2);

    // Without access token, no network request
    const noCall = vi.fn();
    vi.stubGlobal('fetch', noCall);
    await signOutBrowserSession();
    expect(noCall).not.toHaveBeenCalled();
    expect(removeItem).toHaveBeenCalledTimes(3);
  });

  it('fetchAuthUser and completeAuthFromCallback validate tokens and fail closed', async () => {
    const noCall = vi.fn();
    vi.stubGlobal('fetch', noCall);
    expect(await fetchAuthUser('')).toBeNull();
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    expect(await fetchAuthUser('tok')).toBeNull();
    expect(noCall).not.toHaveBeenCalled();

    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    expect(await fetchAuthUser('bad')).toBeNull();
    expect(
      await completeAuthFromCallback({ access_token: 'bad', refresh_token: 'r', expires_in: 600 })
    ).toBeNull();
    expect(removeItem).not.toHaveBeenCalled();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 123 }), { status: 200 }))
    );
    expect(await fetchAuthUser('non-string-id')).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('aborted');
      })
    );
    expect(await fetchAuthUser('err')).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ id: 'u-cb', email: 'cb@example.com' }), { status: 200 })
      )
    );
    const completed = await completeAuthFromCallback({
      access_token: 'good-at',
      refresh_token: 'good-rt',
      expires_in: 900,
    });
    expect(completed).toMatchObject({
      access_token: 'good-at',
      refresh_token: 'good-rt',
      user: { id: 'u-cb', email: 'cb@example.com' },
    });
    expect(removeItem).toHaveBeenCalledTimes(1);
  });

  it('covers edge branches in parseAuthCallbackHash, sessionNeedsRefresh, and refreshBrowserSession', async () => {
    expect(parseAuthCallbackHash('#error_code=otp_expired')).toEqual({
      kind: 'error',
      message: 'otp_expired',
    });
    const longErr = 'x'.repeat(350);
    expect(parseAuthCallbackHash(`#error_description=${longErr}`)).toEqual({
      kind: 'error',
      message: 'x'.repeat(300),
    });
    expect(parseAuthCallbackHash('#access_token=a&refresh_token=r&expires_in=-10')).toMatchObject({
      kind: 'tokens',
      tokens: { expires_in: 3600 },
    });

    // Default nowSec / skewSec argument
    expect(sessionNeedsRefresh({ expires_at: 0 })).toBe(true);
    expect(sessionNeedsRefresh({ expires_at: Math.floor(Date.now() / 1000) + 600 })).toBe(false);

    const base: BrowserAuthSession = {
      access_token: 'old',
      refresh_token: 'rt-edge',
      expires_at: 0,
      user: { id: 'u-1', email: 'a@b.com' },
    };

    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    expect(await refreshBrowserSession({ ...base, refresh_token: 'rt-nokey' })).toEqual({
      status: 'unavailable',
    });

    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
    for (const status of [401, 403]) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status })));
      expect(await refreshBrowserSession({ ...base, refresh_token: `rt-${status}` })).toEqual({
        status: 'invalid',
      });
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ access_token: 'only-one' }), { status: 200 }))
    );
    expect(await refreshBrowserSession({ ...base, refresh_token: 'rt-incomplete' })).toEqual({
      status: 'unavailable',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ access_token: 'a2', refresh_token: 'r2' }), { status: 200 })
      )
    );
    const now = Math.floor(Date.now() / 1000);
    const res = await refreshBrowserSession({ ...base, refresh_token: 'rt-default-exp' });
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.session.expires_at).toBeGreaterThanOrEqual(now + 3595);
    }
  });
});
