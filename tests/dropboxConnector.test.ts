import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildDropboxAuthUrl,
  createDropboxPkce,
  getDropboxConfig,
  isDropboxConfigured,
  refreshDropboxAccessToken,
} from '../src/lib/connectors/dropbox';
import { encryptSecret, decryptSecret } from '../src/lib/tokenEncryption';
import { GET as statusGet } from '../src/app/api/connectors/dropbox/status/route';
import { GET as connectGet, DROPBOX_OAUTH_COOKIE } from '../src/app/api/connectors/dropbox/connect/route';
import { GET as callbackGet } from '../src/app/api/connectors/dropbox/callback/route';
import { POST as disconnectPost } from '../src/app/api/connectors/dropbox/disconnect/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_TOKEN_KEY = 'e'.repeat(64);

function stubDropboxEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
  vi.stubEnv('DROPBOX_CLIENT_ID', 'test-dropbox-client-id');
  vi.stubEnv('DROPBOX_CLIENT_SECRET', 'test-dropbox-secret');
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubDropboxFetch(options?: {
  userRows?: unknown[];
  tokenResponse?: unknown;
  accountResponse?: unknown;
  capture?: FetchCall[];
}) {
  const authFetch = stubSupabaseAuth('valid');
  const capture = options?.capture ?? [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    capture.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
    if (url.includes('/rest/v1/user_connectors')) {
      const method = init?.method || 'GET';
      if (method === 'GET') {
        return new Response(JSON.stringify(options?.userRows ?? []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response('', { status: 201 });
    }
    if (url.includes('api.dropboxapi.com/oauth2/token')) {
      return new Response(JSON.stringify(options?.tokenResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('api.dropboxapi.com/2/users/get_current_account')) {
      return new Response(JSON.stringify(options?.accountResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('api.dropboxapi.com/2/auth/token/revoke')) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return { mock, capture };
}

function req(url: string, ip = '10.2.0.1', cookie?: string): NextRequest {
  return new NextRequest(url, {
    method: 'GET',
    headers: {
      'x-forwarded-for': ip,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...(cookie ? { cookie: `${DROPBOX_OAUTH_COOKIE}=${cookie}` } : {}),
    },
  });
}

describe('Dropbox connector — library', () => {
  beforeEach(() => {
    stubDropboxEnv();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is configured only when every requirement is present', () => {
    expect(isDropboxConfigured()).toBe(true);
    vi.stubEnv('DROPBOX_CLIENT_SECRET', '');
    expect(isDropboxConfigured()).toBe(false);
    vi.stubEnv('DROPBOX_CLIENT_SECRET', 'test-dropbox-secret');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'short');
    expect(getDropboxConfig().configured).toBe(false);
    // The store writes need the service key: without it the callback would
    // fail mid-OAuth, so the gate must fail closed instead of claiming ready.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect(getDropboxConfig().configured).toBe(false);
    expect(getDropboxConfig().supabaseUrl).toBe('https://test-project.supabase.co');
  });

  it('builds the PKCE authorize URL with offline access and identity-only scope', () => {
    const url = new URL(
      buildDropboxAuthUrl({
        clientId: 'cid',
        redirectUri: 'https://celasay.vercel.app/api/connectors/dropbox/callback',
        state: 'st-1',
        codeChallenge: 'ch-1',
      })
    );
    expect(url.origin + url.pathname).toBe('https://www.dropbox.com/oauth2/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('account_info.read');
    expect(url.searchParams.get('token_access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).not.toContain('files');
  });

  it('issues high-entropy state/verifier with a correct S256 challenge', async () => {
    const a = createDropboxPkce();
    const b = createDropboxPkce();
    expect(a.state).not.toBe(b.state);
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
    const { createHash } = await import('crypto');
    const expected = createHash('sha256').update(a.codeVerifier, 'ascii').digest('base64url');
    expect(a.codeChallenge).toBe(expected);
  });

  it('refresh rotates the pair via grant_type=refresh_token with Basic auth', async () => {
    const capture: FetchCall[] = [];
    stubDropboxFetch({
      capture,
      tokenResponse: {
        access_token: 'NEW-AT',
        refresh_token: 'NEW-RT',
        expires_in: 14400,
        scope: 'account_info.read',
      },
    });
    const pair = await refreshDropboxAccessToken('OLD-RT');
    expect(pair.accessToken).toBe('NEW-AT');
    expect(pair.refreshToken).toBe('NEW-RT');
    const call = capture.find((c) => c.url.includes('/oauth2/token'));
    expect(String(call?.init?.body)).toContain('grant_type=refresh_token');
    expect(String(call?.init?.body)).toContain('refresh_token=OLD-RT');
    expect(String((call?.init?.headers as Record<string, string>)?.Authorization || '')).toContain('Basic ');
  });
});

describe('Dropbox connector — routes', () => {
  beforeEach(() => {
    stubDropboxEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('status requires a session (401 without Authorization)', async () => {
    const res = await statusGet(
      new NextRequest('http://localhost/api/connectors/dropbox/status', {
        headers: { 'x-forwarded-for': '10.2.1.1' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('status reports honest unconfigured state without secrets', async () => {
    vi.stubEnv('DROPBOX_CLIENT_ID', '');
    stubDropboxFetch();
    const res = await statusGet(req('http://localhost/api/connectors/dropbox/status', '10.2.1.2'));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, configured: false, connected: false });
    expect(JSON.stringify(data)).not.toContain('test-dropbox');
  });

  it('status is the normalized source: identity only, never tokens', async () => {
    stubDropboxFetch({
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'dropbox',
          account_email: 'owner@example.com',
          scope: 'account_info.read',
          encrypted_refresh_token: 'v1:DBX-RT-CIPHER',
          encrypted_access_token: 'v1:DBX-AT-CIPHER',
          access_token_expires_at: '2026-12-05T20:00:00.000Z',
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await statusGet(req('http://localhost/api/connectors/dropbox/status', '10.2.1.3'));
    const data = await res.json();
    expect(data).toMatchObject({
      ok: true,
      configured: true,
      connected: true,
      accountEmail: 'owner@example.com',
    });
    expect(JSON.stringify(data)).not.toContain('CIPHER');
  });

  it('connect redirects with an encrypted httpOnly PKCE cookie', async () => {
    stubDropboxFetch();
    const res = await connectGet(req('http://localhost/api/connectors/dropbox/connect', '10.2.1.4'));
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get('location')).toContain('https://www.dropbox.com/oauth2/authorize');
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain(`${DROPBOX_OAUTH_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie).toContain('Path=/api/connectors/dropbox');
    const cookieVal = decodeURIComponent(setCookie.split(`${DROPBOX_OAUTH_COOKIE}=`)[1].split(';')[0]);
    const payload = JSON.parse(decryptSecret(cookieVal)) as { codeVerifier?: string };
    expect(payload.codeVerifier).toBeTruthy();
  });

  it('connect is honest when not configured', async () => {
    vi.stubEnv('DROPBOX_CLIENT_ID', '');
    stubDropboxFetch();
    const res = await connectGet(req('http://localhost/api/connectors/dropbox/connect', '10.2.1.5'));
    expect(res.headers.get('location')).toContain('/?connector_error=dropbox_not_configured');
  });

  it('callback rejects a mismatched state', async () => {
    stubDropboxFetch();
    const sealed = encryptSecret(
      JSON.stringify({
        state: 'RIGHT',
        userId: TEST_USER.id,
        exp: Date.now() + 60_000,
        codeVerifier: 'v-1',
      })
    );
    const res = await callbackGet(
      req('http://localhost/api/connectors/dropbox/callback?code=c&state=WRONG', '10.2.1.6', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
  });

  it('callback refuses a sealed state without the PKCE verifier', async () => {
    stubDropboxFetch();
    const state = 'st-x';
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    const res = await callbackGet(
      req(`http://localhost/api/connectors/dropbox/callback?code=c&state=${state}`, '10.2.1.7', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
  });

  it('callback stores the rotating pair encrypted with expiresAt from expires_in', async () => {
    const capture: FetchCall[] = [];
    stubDropboxFetch({
      capture,
      tokenResponse: {
        access_token: 'DBX-PLAIN-AT',
        refresh_token: 'DBX-PLAIN-RT',
        expires_in: 14400,
        scope: 'account_info.read',
        account_id: 'dbid:123',
      },
      accountResponse: {
        account_id: 'dbid:123',
        email: 'owner@example.com',
        name: { display_name: 'Owner' },
      },
    });
    const state = 'st-ok';
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000, codeVerifier: 'v-ok' })
    );
    const res = await callbackGet(
      req(`http://localhost/api/connectors/dropbox/callback?code=abc&state=${state}`, '10.2.1.8', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_connected=dropbox');

    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    expect(write).toBeDefined();
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string | null>;
    expect(body.provider).toBe('dropbox');
    expect(body.account_email).toBe('owner@example.com');
    expect(body.encrypted_access_token).not.toContain('DBX-PLAIN-AT');
    expect(body.encrypted_refresh_token).not.toContain('DBX-PLAIN-RT');
    expect(String(body.encrypted_refresh_token).startsWith('v1:')).toBe(true);
    expect(body.access_token_expires_at).toBeTruthy();
    const expires = new Date(String(body.access_token_expires_at)).getTime();
    expect(expires).toBeGreaterThan(Date.now() + 14_000 * 1000);
    expect(expires).toBeLessThan(Date.now() + 14_800 * 1000);

    const tokenCall = capture.find((c) => c.url.includes('/oauth2/token'));
    expect(String(tokenCall?.init?.body)).toContain('code_verifier=v-ok');
    expect(String(tokenCall?.init?.body)).toContain('grant_type=authorization_code');
  });

  it('callback falls back to the display name when email is absent', async () => {
    const capture: FetchCall[] = [];
    stubDropboxFetch({
      capture,
      tokenResponse: { access_token: 'DBX-PLAIN-AT', refresh_token: 'DBX-PLAIN-RT', expires_in: 14400 },
      accountResponse: { account_id: 'dbid:123', name: { display_name: 'Owner' } },
    });
    const state = 'st-ok2';
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000, codeVerifier: 'v-ok2' })
    );
    await callbackGet(
      req(`http://localhost/api/connectors/dropbox/callback?code=abc&state=${state}`, '10.2.1.9', sealed)
    );
    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(body.account_email).toBe('Owner');
  });

  it('disconnect revokes the pair at Dropbox and clears the stored row', async () => {
    const unauth = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/dropbox/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.2.1.10' },
      })
    );
    expect(unauth.status).toBe(401);

    const capture: FetchCall[] = [];
    stubDropboxFetch({
      capture,
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'dropbox',
          account_email: 'owner@example.com',
          scope: 'account_info.read',
          encrypted_refresh_token: encryptSecret('DBX-PLAIN-RT'),
          encrypted_access_token: encryptSecret('DBX-PLAIN-AT'),
          access_token_expires_at: '2026-12-05T20:00:00.000Z',
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/dropbox/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.2.1.11', Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: false });

    const revoke = capture.find((c) => c.url.endsWith('/2/auth/token/revoke'));
    expect(revoke).toBeDefined();
    expect(String((revoke?.init?.headers as Record<string, string>)?.Authorization)).toContain('Bearer DBX-PLAIN-AT');

    const del = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'DELETE'
    );
    expect(del).toBeDefined();
  });
});
