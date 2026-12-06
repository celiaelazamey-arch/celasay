import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  fetchEnabledOAuthProviders,
  parseAuthCallbackHash,
  refreshBrowserSession,
  sessionNeedsRefresh,
  type BrowserAuthSession,
} from '../src/lib/supabaseBrowserAuth';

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
});
