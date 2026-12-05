import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resolveLinearAccessToken } from '../src/lib/connectors/linear';
import { encryptSecret, decryptSecret } from '../src/lib/tokenEncryption';
import { GET as issuesGet } from '../src/app/api/connectors/linear/issues/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_TOKEN_KEY = 'e'.repeat(64);

function stubEnv() {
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

function stubFetch(options: {
  userRows?: unknown[];
  tokenResponse?: unknown;
  graphqlResponse?: unknown;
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
      if (url.includes('api.linear.app/oauth/token')) {
        return new Response(JSON.stringify(options.tokenResponse ?? {}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.linear.app/graphql')) {
        return new Response(JSON.stringify(options.graphqlResponse ?? {}), {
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
    provider: 'linear',
    account_email: 'lead@example.com',
    scope: 'read',
    encrypted_refresh_token: encryptSecret('LIN-RT'),
    encrypted_access_token: encryptSecret('LIN-AT'),
    access_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    updated_at: '2026-12-05T00:00:00Z',
    ...overrides,
  };
}

function req(ip: string): NextRequest {
  return new NextRequest('http://localhost/api/connectors/linear/issues', {
    headers: { 'x-forwarded-for': ip, Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
  });
}

describe('resolveLinearAccessToken (P1 consumer wiring)', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns the stored token while fresh — no refresh call', async () => {
    const capture = stubFetch({ userRows: [row()] });
    const resolved = await resolveLinearAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe('LIN-AT');
    expect(capture.some((c) => c.url.includes('/oauth/token'))).toBe(false);
  });

  it('rotates and reseals the pair when expired (old refresh dies)', async () => {
    const capture = stubFetch({
      userRows: [row({ access_token_expires_at: new Date(Date.now() - 1000).toISOString() })],
      tokenResponse: {
        access_token: 'LIN-NEW-AT',
        refresh_token: 'LIN-NEW-RT',
        expires_in: 86399,
        scope: 'read',
      },
    });
    const resolved = await resolveLinearAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe('LIN-NEW-AT');

    const refreshCall = capture.find((c) => c.url.includes('/oauth/token'));
    expect(String(refreshCall?.init?.body)).toContain('grant_type=refresh_token');
    expect(String(refreshCall?.init?.body)).toContain('refresh_token=LIN-RT');

    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(decryptSecret(body.encrypted_access_token)).toBe('LIN-NEW-AT');
    expect(decryptSecret(body.encrypted_refresh_token)).toBe('LIN-NEW-RT');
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
    expect(await resolveLinearAccessToken(TEST_USER.id)).toBeNull();
  });
});

describe('GET /api/connectors/linear/issues', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('requires a session (401)', async () => {
    const res = await issuesGet(
      new NextRequest('http://localhost/api/connectors/linear/issues', {
        headers: { 'x-forwarded-for': '10.3.0.1' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('reports honest not-connected state with empty issues', async () => {
    stubFetch({ userRows: [] });
    const res = await issuesGet(req('10.3.0.2'));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, configured: true, connected: false, issues: [] });
  });

  it('maps issues (identity metadata only — never tokens)', async () => {
    const capture = stubFetch({
      userRows: [row()],
      graphqlResponse: {
        data: {
          viewer: {
            assignedIssues: {
              nodes: [
                { identifier: 'ENG-1', title: 'Fix login', url: 'https://linear.app/x/ENG-1', state: { name: 'In Progress' } },
                { identifier: 'ENG-2', title: 'Docs', url: 'https://linear.app/x/ENG-2', state: { name: 'Todo' } },
              ],
            },
          },
        },
      },
    });
    const res = await issuesGet(req('10.3.0.3'));
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.connected).toBe(true);
    expect(data.issues).toEqual([
      { identifier: 'ENG-1', title: 'Fix login', url: 'https://linear.app/x/ENG-1', state: 'In Progress' },
      { identifier: 'ENG-2', title: 'Docs', url: 'https://linear.app/x/ENG-2', state: 'Todo' },
    ]);
    expect(JSON.stringify(data)).not.toContain('LIN-AT');
    const gql = capture.find((c) => c.url.includes('/graphql'));
    expect(String((gql?.init?.headers as Record<string, string>)?.Authorization)).toContain('Bearer LIN-AT');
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
    const res = await issuesGet(req('10.3.0.4'));
    expect(res.status).toBe(502);
    const data = await res.json();
    expect(data).toMatchObject({ ok: false, error: 'linear-api-unavailable' });
  });
});
