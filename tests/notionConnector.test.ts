import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildNotionAuthUrl,
  createNotionState,
  getNotionConfig,
  isNotionConfigured,
  resolveValidNotionAccessToken,
} from '../src/lib/notionConnector';
import { encryptSecret } from '../src/lib/tokenEncryption';
import { GET as statusGet } from '../src/app/api/connectors/notion/status/route';
import { GET as connectGet, NOTION_OAUTH_COOKIE } from '../src/app/api/connectors/notion/connect/route';
import { GET as callbackGet } from '../src/app/api/connectors/notion/callback/route';
import { POST as disconnectPost } from '../src/app/api/connectors/notion/disconnect/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_TOKEN_KEY = 'b'.repeat(64);

function stubNotionEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
  vi.stubEnv('NOTION_CLIENT_ID', 'test-notion-client-id');
  vi.stubEnv('NOTION_CLIENT_SECRET', 'test-notion-secret');
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubNotionFetch(options?: {
  userRows?: unknown[];
  tokenResponse?: unknown;
  meResponse?: unknown;
  capture?: FetchCall[];
}) {
  const authFetch = stubSupabaseAuth('valid');
  const capture = options?.capture ?? [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    capture.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
    if (url.includes('/rest/v1/user_connectors')) {
      if ((init?.method || 'GET') === 'GET') {
        return new Response(JSON.stringify(options?.userRows ?? []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('', { status: 201 });
    }
    if (url.includes('api.notion.com/v1/oauth/token')) {
      return new Response(JSON.stringify(options?.tokenResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('api.notion.com/v1/users/me')) {
      return new Response(JSON.stringify(options?.meResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return { mock, capture };
}

function req(url: string, ip = '10.0.0.1', cookie?: string): NextRequest {
  return new NextRequest(url, {
    method: 'GET',
    headers: {
      'x-forwarded-for': ip,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...(cookie ? { cookie: `${NOTION_OAUTH_COOKIE}=${cookie}` } : {}),
    },
  });
}

describe('Notion connector — library', () => {
  beforeEach(() => {
    stubNotionEnv();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is configured only when every requirement is present', () => {
    expect(isNotionConfigured()).toBe(true);
    vi.stubEnv('NOTION_CLIENT_SECRET', '');
    expect(isNotionConfigured()).toBe(false);
    vi.stubEnv('NOTION_CLIENT_SECRET', 'test-notion-secret');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'short');
    expect(getNotionConfig().configured).toBe(false);
  });

  it('builds the authorize URL with exact redirect binding and state', () => {
    const url = new URL(
      buildNotionAuthUrl({
        clientId: 'cid',
        redirectUri: 'https://celasay.vercel.app/api/connectors/notion/callback',
        state: 'st-123',
      })
    );
    expect(url.origin + url.pathname).toBe('https://api.notion.com/v1/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('owner')).toBe('user');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://celasay.vercel.app/api/connectors/notion/callback'
    );
    expect(url.searchParams.get('state')).toBe('st-123');
  });

  it('creates high-entropy state values', () => {
    const a = createNotionState();
    const b = createNotionState();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(24);
  });
});

describe('Notion connector — routes', () => {
  beforeEach(() => {
    stubNotionEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('status requires a session (401 without Authorization)', async () => {
    const res = await statusGet(
      new NextRequest('http://localhost/api/connectors/notion/status', {
        headers: { 'x-forwarded-for': '10.0.1.1' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('status reports honest unconfigured state without secrets', async () => {
    vi.stubEnv('NOTION_CLIENT_ID', '');
    stubNotionFetch();
    const res = await statusGet(req('http://localhost/api/connectors/notion/status', '10.0.1.2'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, configured: false, connected: false });
    expect(JSON.stringify(data)).not.toContain('test-notion');
  });

  it('status is the single normalized source: connected + account identity only', async () => {
    stubNotionFetch({
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'notion',
          account_email: 'owner@example.com',
          scope: 'notion',
          encrypted_refresh_token: 'v1:REFRESH-CIPHER',
          encrypted_access_token: 'v1:ACCESS-CIPHER',
          access_token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await statusGet(req('http://localhost/api/connectors/notion/status', '10.0.1.3'));
    const data = await res.json();
    expect(data).toMatchObject({
      ok: true,
      configured: true,
      connected: true,
      accountEmail: 'owner@example.com',
    });
    const raw = JSON.stringify(data);
    expect(raw).not.toContain('REFRESH-CIPHER');
    expect(raw).not.toContain('ACCESS-CIPHER');
  });

  it('connect redirects to Notion with an encrypted httpOnly state cookie', async () => {
    stubNotionFetch();
    const res = await connectGet(req('http://localhost/api/connectors/notion/connect', '10.0.1.4'));
    expect([302, 307]).toContain(res.status);
    const location = res.headers.get('location') || '';
    expect(location).toContain('https://api.notion.com/v1/oauth/authorize');
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain(`${NOTION_OAUTH_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie).toContain('Path=/api/connectors/notion');
  });

  it('connect is honest when not configured', async () => {
    vi.stubEnv('NOTION_CLIENT_SECRET', '');
    stubNotionFetch();
    const res = await connectGet(req('http://localhost/api/connectors/notion/connect', '10.0.1.5'));
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get('location')).toContain('/?connector_error=notion_not_configured');
  });

  it('callback rejects a missing or mismatched state', async () => {
    stubNotionFetch();
    const goodState = createNotionState();
    const sealed = encryptSecret(
      JSON.stringify({ state: goodState, userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    const bad = await callbackGet(
      req('http://localhost/api/connectors/notion/callback?code=c&state=WRONG', '10.0.1.6', sealed)
    );
    expect(bad.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
    const bare = await callbackGet(
      req('http://localhost/api/connectors/notion/callback?code=c&state=' + goodState, '10.0.1.6')
    );
    expect(bare.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
  });

  it('callback completes the flow and stores tokens encrypted (never plaintext)', async () => {
    const capture: FetchCall[] = [];
    stubNotionFetch({
      capture,
      tokenResponse: {
        access_token: 'PLAIN-ACCESS-123',
        refresh_token: 'PLAIN-REFRESH-456',
        expires_in: 3600,
        scope: 'notion',
      },
      meResponse: { object: 'user', person: { email: 'owner@example.com' } },
      userRows: [],
    });
    const state = createNotionState();
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    const res = await callbackGet(
      req(`http://localhost/api/connectors/notion/callback?code=abc&state=${state}`, '10.0.1.7', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_connected=notion');

    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    expect(write).toBeDefined();
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(body.provider).toBe('notion');
    expect(body.account_email).toBe('owner@example.com');
    expect(body.encrypted_access_token).not.toContain('PLAIN-ACCESS-123');
    expect(body.encrypted_refresh_token).not.toContain('PLAIN-REFRESH-456');
    expect(body.encrypted_access_token.startsWith('v1:')).toBe(true);
  });

  it('disconnect requires a session and then clears the stored record', async () => {
    const unauth = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/notion/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.1.8' },
      })
    );
    expect(unauth.status).toBe(401);

    const capture: FetchCall[] = [];
    stubNotionFetch({ capture });
    const res = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/notion/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.1.9', Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.connected).toBe(false);
    const del = capture.find((c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'DELETE');
    expect(del).toBeDefined();
    expect(del?.url).toContain(`provider=eq.notion`);
  });

  it('disconnect reports failure honestly when storage rejects the delete', async () => {
    const authFetch = stubSupabaseAuth('valid');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
        if (url.includes('/rest/v1/user_connectors')) return new Response('nope', { status: 500 });
        throw new Error(`Unexpected fetch in test: ${url}`);
      })
    );
    const res = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/notion/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.1.10', Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(502);
    const data = await res.json();
    expect(data.ok).toBe(false);
    expect(data.connected).toBe(true);
  });

  it('resolveValidNotionAccessToken refreshes expiring tokens and persists them encrypted', async () => {
    const capture: FetchCall[] = [];
    stubNotionFetch({
      capture,
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'notion',
          account_email: 'owner@example.com',
          scope: 'notion',
          encrypted_refresh_token: encryptSecret('PLAIN-REFRESH-456'),
          encrypted_access_token: encryptSecret('PLAIN-ACCESS-123'),
          access_token_expires_at: new Date(Date.now() + 5_000).toISOString(),
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
      tokenResponse: {
        access_token: 'NEW-ACCESS-789',
        refresh_token: 'NEW-REFRESH-012',
        expires_in: 3600,
      },
    });
    const token = await resolveValidNotionAccessToken(TEST_USER.id);
    expect(token).toBe('NEW-ACCESS-789');
    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    expect(write).toBeDefined();
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(body.encrypted_access_token).not.toContain('NEW-ACCESS-789');
    expect(body.encrypted_access_token.startsWith('v1:')).toBe(true);
    expect(body.encrypted_refresh_token).not.toContain('NEW-REFRESH-012');
  });
});
