import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildLinearAuthUrl,
  createLinearPkce,
  getLinearConfig,
  isLinearConfigured,
  refreshLinearAccessToken,
} from '../src/lib/connectors/linear';
import { encryptSecret, decryptSecret } from '../src/lib/tokenEncryption';
import { GET as statusGet } from '../src/app/api/connectors/linear/status/route';
import { GET as connectGet, LINEAR_OAUTH_COOKIE } from '../src/app/api/connectors/linear/connect/route';
import { GET as callbackGet } from '../src/app/api/connectors/linear/callback/route';
import { POST as disconnectPost } from '../src/app/api/connectors/linear/disconnect/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_TOKEN_KEY = 'e'.repeat(64);

function stubLinearEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
  vi.stubEnv('LINEAR_CLIENT_ID', 'test-linear-client-id');
  vi.stubEnv('LINEAR_CLIENT_SECRET', 'test-linear-secret');
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubLinearFetch(options?: {
  userRows?: unknown[];
  tokenResponse?: unknown;
  viewerResponse?: unknown;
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
    if (url.includes('api.linear.app/oauth/token')) {
      return new Response(JSON.stringify(options?.tokenResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('api.linear.app/graphql')) {
      return new Response(JSON.stringify(options?.viewerResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('api.linear.app/oauth/revoke')) {
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return { mock, capture };
}

function req(url: string, ip = '10.1.0.1', cookie?: string): NextRequest {
  return new NextRequest(url, {
    method: 'GET',
    headers: {
      'x-forwarded-for': ip,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...(cookie ? { cookie: `${LINEAR_OAUTH_COOKIE}=${cookie}` } : {}),
    },
  });
}

describe('Linear connector — library', () => {
  beforeEach(() => {
    stubLinearEnv();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is configured only when every requirement is present', () => {
    expect(isLinearConfigured()).toBe(true);
    vi.stubEnv('LINEAR_CLIENT_SECRET', '');
    expect(isLinearConfigured()).toBe(false);
    vi.stubEnv('LINEAR_CLIENT_SECRET', 'test-linear-secret');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'short');
    expect(getLinearConfig().configured).toBe(false);
    // The store writes need the service key: without it the callback would
    // fail mid-OAuth, so the gate must fail closed instead of claiming ready.
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect(getLinearConfig().configured).toBe(false);
    expect(getLinearConfig().supabaseUrl).toBe('https://test-project.supabase.co');
  });

  it('builds the PKCE authorize URL (S256, scope=read, actor=user)', () => {
    const url = new URL(
      buildLinearAuthUrl({
        clientId: 'cid',
        redirectUri: 'https://celasay.vercel.app/api/connectors/linear/callback',
        state: 'st-1',
        codeChallenge: 'ch-1',
      })
    );
    expect(url.origin + url.pathname).toBe('https://linear.app/oauth/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('read');
    expect(url.searchParams.get('actor')).toBe('user');
    expect(url.searchParams.get('code_challenge')).toBe('ch-1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).not.toContain('write');
  });

  it('issues high-entropy state/verifier with a correct S256 challenge', async () => {
    const a = createLinearPkce();
    const b = createLinearPkce();
    expect(a.state).not.toBe(b.state);
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
    const { createHash } = await import('crypto');
    const expected = createHash('sha256').update(a.codeVerifier, 'ascii').digest('base64url');
    expect(a.codeChallenge).toBe(expected);
  });

  it('refresh rotates the pair via grant_type=refresh_token', async () => {
    const capture: FetchCall[] = [];
    stubLinearFetch({
      capture,
      tokenResponse: {
        access_token: 'NEW-AT',
        refresh_token: 'NEW-RT',
        expires_in: 86399,
        scope: 'read',
      },
    });
    const pair = await refreshLinearAccessToken('OLD-RT');
    expect(pair.accessToken).toBe('NEW-AT');
    expect(pair.refreshToken).toBe('NEW-RT');
    const body = String(capture.find((c) => c.url.includes('/oauth/token'))?.init?.body);
    expect(body).toContain('grant_type=refresh_token');
    expect(body).toContain('refresh_token=OLD-RT');
  });
});

describe('Linear connector — routes', () => {
  beforeEach(() => {
    stubLinearEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('status requires a session (401 without Authorization)', async () => {
    const res = await statusGet(
      new NextRequest('http://localhost/api/connectors/linear/status', {
        headers: { 'x-forwarded-for': '10.1.1.1' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('status reports honest unconfigured state without secrets', async () => {
    vi.stubEnv('LINEAR_CLIENT_ID', '');
    stubLinearFetch();
    const res = await statusGet(req('http://localhost/api/connectors/linear/status', '10.1.1.2'));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, configured: false, connected: false });
    expect(JSON.stringify(data)).not.toContain('test-linear');
  });

  it('status is the normalized source: identity only, never tokens', async () => {
    stubLinearFetch({
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'linear',
          account_email: 'lead@example.com',
          scope: 'read',
          encrypted_refresh_token: 'v1:LIN-RT-CIPHER',
          encrypted_access_token: 'v1:LIN-AT-CIPHER',
          access_token_expires_at: '2026-12-06T00:00:00.000Z',
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await statusGet(req('http://localhost/api/connectors/linear/status', '10.1.1.3'));
    const data = await res.json();
    expect(data).toMatchObject({
      ok: true,
      configured: true,
      connected: true,
      accountEmail: 'lead@example.com',
    });
    expect(JSON.stringify(data)).not.toContain('CIPHER');
  });

  it('connect redirects with an encrypted httpOnly PKCE cookie', async () => {
    stubLinearFetch();
    const res = await connectGet(req('http://localhost/api/connectors/linear/connect', '10.1.1.4'));
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get('location')).toContain('https://linear.app/oauth/authorize');
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain(`${LINEAR_OAUTH_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie).toContain('Path=/api/connectors/linear');
    const cookieVal = decodeURIComponent(setCookie.split(`${LINEAR_OAUTH_COOKIE}=`)[1].split(';')[0]);
    const payload = JSON.parse(decryptSecret(cookieVal)) as { codeVerifier?: string };
    expect(payload.codeVerifier).toBeTruthy();
  });

  it('connect is honest when not configured', async () => {
    vi.stubEnv('LINEAR_CLIENT_ID', '');
    stubLinearFetch();
    const res = await connectGet(req('http://localhost/api/connectors/linear/connect', '10.1.1.5'));
    expect(res.headers.get('location')).toContain('/?connector_error=linear_not_configured');
  });

  it('callback rejects a mismatched state', async () => {
    stubLinearFetch();
    const sealed = encryptSecret(
      JSON.stringify({
        state: 'RIGHT',
        userId: TEST_USER.id,
        exp: Date.now() + 60_000,
        codeVerifier: 'v-1',
      })
    );
    const res = await callbackGet(
      req('http://localhost/api/connectors/linear/callback?code=c&state=WRONG', '10.1.1.6', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
  });

  it('callback refuses a sealed state without the PKCE verifier', async () => {
    stubLinearFetch();
    const state = 'st-x';
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    const res = await callbackGet(
      req(`http://localhost/api/connectors/linear/callback?code=c&state=${state}`, '10.1.1.7', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
  });

  it('callback stores the rotating pair encrypted with expiresAt from expires_in', async () => {
    const capture: FetchCall[] = [];
    stubLinearFetch({
      capture,
      tokenResponse: {
        access_token: 'LIN-PLAIN-AT',
        refresh_token: 'LIN-PLAIN-RT',
        expires_in: 86399,
        scope: 'read',
      },
      viewerResponse: { data: { viewer: { id: 'u1', name: 'Lead', email: 'lead@example.com' } } },
    });
    const state = 'st-ok';
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000, codeVerifier: 'v-ok' })
    );
    const res = await callbackGet(
      req(`http://localhost/api/connectors/linear/callback?code=abc&state=${state}`, '10.1.1.8', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_connected=linear');

    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    expect(write).toBeDefined();
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string | null>;
    expect(body.provider).toBe('linear');
    expect(body.account_email).toBe('lead@example.com');
    expect(body.encrypted_access_token).not.toContain('LIN-PLAIN-AT');
    expect(body.encrypted_refresh_token).not.toContain('LIN-PLAIN-RT');
    expect(String(body.encrypted_refresh_token).startsWith('v1:')).toBe(true);
    expect(body.access_token_expires_at).toBeTruthy();
    const expires = new Date(String(body.access_token_expires_at)).getTime();
    expect(expires).toBeGreaterThan(Date.now() + 86_000 * 1000 - 60_000);
    expect(expires).toBeLessThan(Date.now() + 86_400 * 1000 + 60_000);

    const tokenCall = capture.find((c) => c.url.includes('/oauth/token'));
    const tokenBody = String(tokenCall?.init?.body);
    expect(tokenBody).toContain('code_verifier=v-ok');
    expect(tokenBody).toContain('grant_type=authorization_code');
  });

  it('disconnect revokes the pair at Linear and clears the stored row', async () => {
    const unauth = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/linear/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.1.1.9' },
      })
    );
    expect(unauth.status).toBe(401);

    const capture: FetchCall[] = [];
    stubLinearFetch({
      capture,
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'linear',
          account_email: 'lead@example.com',
          scope: 'read',
          encrypted_refresh_token: encryptSecret('LIN-PLAIN-RT'),
          encrypted_access_token: encryptSecret('LIN-PLAIN-AT'),
          access_token_expires_at: '2026-12-06T00:00:00.000Z',
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/linear/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.1.1.10', Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: false });

    const revokes = capture.filter((c) => c.url.includes('/oauth/revoke'));
    expect(revokes.length).toBe(2);
    const bodies = revokes.map((r) => String(r.init?.body));
    expect(bodies.some((b) => b.includes('token=LIN-PLAIN-RT') && b.includes('token_type_hint=refresh_token'))).toBe(true);
    expect(bodies.some((b) => b.includes('token=LIN-PLAIN-AT') && b.includes('token_type_hint=access_token'))).toBe(true);

    const del = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'DELETE'
    );
    expect(del).toBeDefined();
  });

  it('skips revocation for sealed empty slots (no sentinel assumptions) and still deletes', async () => {
    const capture: FetchCall[] = [];
    stubLinearFetch({
      capture,
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'linear',
          account_email: 'lead@example.com',
          scope: 'read',
          // The store seals even empty strings — a sealed empty slot means "none".
          encrypted_refresh_token: encryptSecret(''),
          encrypted_access_token: encryptSecret(''),
          access_token_expires_at: null,
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/linear/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.1.1.12', Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(200);
    const revokes = capture.filter((c) => c.url.includes('/oauth/revoke'));
    expect(revokes.length).toBe(0);
    const del = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'DELETE'
    );
    expect(del).toBeDefined();
  });
});
