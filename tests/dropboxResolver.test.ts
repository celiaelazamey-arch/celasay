import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resolveDropboxAccessToken } from '../src/lib/connectors/dropbox';
import { encryptSecret, decryptSecret } from '../src/lib/tokenEncryption';
import { GET as accountGet } from '../src/app/api/connectors/dropbox/account/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_TOKEN_KEY = 'f'.repeat(64);

function stubEnv() {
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

function stubFetch(options: {
  userRows?: unknown[];
  tokenResponse?: unknown;
  accountResponse?: unknown;
  capture?: FetchCall[];
}) {
  const authFetch = stubSupabaseAuth('valid');
  const capture = options.capture ?? [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      capture.push({ url, init });
      if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
      if (url.includes('/rest/v1/user_connectors')) {
        const method = init?.method || 'GET';
        if (method === 'GET') {
          return new Response(JSON.stringify(options.userRows ?? []), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('', { status: 201 });
      }
      if (url.includes('api.dropboxapi.com/oauth2/token')) {
        return new Response(JSON.stringify(options.tokenResponse ?? {}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.dropboxapi.com/2/users/get_current_account')) {
        return new Response(JSON.stringify(options.accountResponse ?? {}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    })
  );
  return capture;
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    user_id: TEST_USER.id,
    provider: 'dropbox',
    account_email: 'drop-owner@example.com',
    scope: 'account_info.read',
    encrypted_refresh_token: encryptSecret('DBX-RT'),
    encrypted_access_token: encryptSecret('DBX-AT'),
    access_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    updated_at: '2026-12-05T00:00:00Z',
    ...overrides,
  };
}

function req(ip: string): NextRequest {
  return new NextRequest('http://localhost/api/connectors/dropbox/account', {
    headers: { 'x-forwarded-for': ip, Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
  });
}

describe('resolveDropboxAccessToken (P1 pattern — second connector)', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns the stored token while fresh — no refresh call', async () => {
    const capture = stubFetch({ userRows: [row()] });
    const resolved = await resolveDropboxAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe('DBX-AT');
    expect(capture.some((c) => c.url.includes('/oauth2/token'))).toBe(false);
  });

  it('rotates and reseals the pair when expired (new refresh token kept)', async () => {
    const capture = stubFetch({
      userRows: [row({ access_token_expires_at: new Date(Date.now() - 1000).toISOString() })],
      tokenResponse: {
        access_token: 'DBX-NEW-AT',
        refresh_token: 'DBX-NEW-RT',
        expires_in: 14400,
        scope: 'account_info.read',
      },
    });
    const resolved = await resolveDropboxAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe('DBX-NEW-AT');

    const refreshCall = capture.find((c) => c.url.includes('/oauth2/token'));
    expect(String(refreshCall?.init?.body)).toContain('grant_type=refresh_token');
    expect(String(refreshCall?.init?.body)).toContain('refresh_token=DBX-RT');

    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(decryptSecret(body.encrypted_access_token)).toBe('DBX-NEW-AT');
    expect(decryptSecret(body.encrypted_refresh_token)).toBe('DBX-NEW-RT');
  });

  it('keeps the previous refresh token when the rotation omits one', async () => {
    const capture = stubFetch({
      userRows: [row({ access_token_expires_at: new Date(Date.now() - 1000).toISOString() })],
      tokenResponse: { access_token: 'DBX-NEW-AT', expires_in: 14400, scope: 'account_info.read' },
    });
    const resolved = await resolveDropboxAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe('DBX-NEW-AT');
    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(decryptSecret(body.encrypted_refresh_token)).toBe('DBX-RT');
  });

  it('returns null for a sealed-empty refresh slot (honest reconnect)', async () => {
    stubFetch({
      userRows: [
        row({
          encrypted_refresh_token: encryptSecret(''),
          access_token_expires_at: new Date(Date.now() - 1000).toISOString(),
        }),
      ],
    });
    expect(await resolveDropboxAccessToken(TEST_USER.id)).toBeNull();
  });
});

describe('GET /api/connectors/dropbox/account', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('requires a session (401)', async () => {
    const res = await accountGet(
      new NextRequest('http://localhost/api/connectors/dropbox/account', {
        headers: { 'x-forwarded-for': '10.4.0.1' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('reports honest not-connected state', async () => {
    stubFetch({ userRows: [] });
    const res = await accountGet(req('10.4.0.2'));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, configured: true, connected: false, account: null });
  });

  it('maps account identity (metadata only — never tokens)', async () => {
    const capture = stubFetch({
      userRows: [row()],
      accountResponse: {
        account_id: 'dbid:ABC',
        email: 'drop-owner@example.com',
        name: { display_name: 'Drop Owner' },
      },
    });
    const res = await accountGet(req('10.4.0.3'));
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.connected).toBe(true);
    expect(data.account).toEqual({ login: 'Drop Owner', email: 'drop-owner@example.com' });
    expect(JSON.stringify(data)).not.toContain('DBX-AT');
    const call = capture.find((c) => c.url.includes('get_current_account'));
    expect(String((call?.init?.headers as Record<string, string>)?.Authorization)).toContain('Bearer DBX-AT');
  });

  it('answers 502 with true outcome when the provider call fails', async () => {
    const authFetch = stubSupabaseAuth('valid');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
        if (url.includes('/rest/v1/user_connectors')) {
          return new Response(JSON.stringify([row()]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error('network-down');
      })
    );
    const res = await accountGet(req('10.4.0.4'));
    expect(res.status).toBe(502);
    const data = await res.json();
    expect(data).toMatchObject({ ok: false, error: 'dropbox-api-unavailable' });
  });
});
