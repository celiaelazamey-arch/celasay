import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  GITHUB_SUITE_SCOPE,
  buildGitHubAuthUrl,
  createGitHubState,
  getGitHubConfig,
  githubServiceGrants,
  isGitHubConfigured,
  missingGitHubScopes,
  resolveGitHubAccessToken,
  splitGitHubScopes,
} from '../src/lib/connectors/github';
import { encryptSecret, decryptSecret } from '../src/lib/tokenEncryption';
import { GET as statusGet } from '../src/app/api/connectors/github/status/route';
import { GET as healthGet } from '../src/app/api/health/route';
import { GET as connectGet, GITHUB_OAUTH_COOKIE } from '../src/app/api/connectors/github/connect/route';
import { GET as callbackGet } from '../src/app/api/connectors/github/callback/route';
import { POST as disconnectPost } from '../src/app/api/connectors/github/disconnect/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_TOKEN_KEY = 'e'.repeat(64);

function stubGitHubEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
  vi.stubEnv('GITHUB_CLIENT_ID', 'test-gh-client-id');
  vi.stubEnv('GITHUB_CLIENT_SECRET', 'test-gh-secret');
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubGitHubFetch(options?: {
  userRows?: unknown[];
  tokenResponse?: unknown;
  meResponse?: unknown;
  emailsResponse?: unknown;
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
    if (url.includes('github.com/login/oauth/access_token')) {
      return new Response(JSON.stringify(options?.tokenResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('api.github.com/user')) {
      return new Response(JSON.stringify(options?.meResponse ?? {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('api.github.com/user/emails')) {
      return new Response(JSON.stringify(options?.emailsResponse ?? []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('api.github.com/applications/')) {
      return new Response(null, { status: 204 });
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
      ...(cookie ? { cookie: `${GITHUB_OAUTH_COOKIE}=${cookie}` } : {}),
    },
  });
}

describe('GitHub connector — library', () => {
  beforeEach(() => {
    stubGitHubEnv();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is configured only when every requirement is present', () => {
    expect(isGitHubConfigured()).toBe(true);
    vi.stubEnv('GITHUB_CLIENT_SECRET', '');
    expect(isGitHubConfigured()).toBe(false);
    vi.stubEnv('GITHUB_CLIENT_SECRET', 'test-gh-secret');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'short');
    expect(getGitHubConfig().configured).toBe(false);
  });

  it('builds the authorize URL with identity-only scope and exact redirect binding', () => {
    const url = new URL(
      buildGitHubAuthUrl({
        clientId: 'cid',
        redirectUri: 'https://celasay.vercel.app/api/connectors/github/callback',
        state: 'st-9',
      })
    );
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://celasay.vercel.app/api/connectors/github/callback'
    );
    expect(url.searchParams.get('scope')).toBe('read:user user:email');
    expect(url.searchParams.get('state')).toBe('st-9');
    expect(url.searchParams.get('scope')).not.toContain('repo');
  });

  it('creates high-entropy state values', () => {
    expect(createGitHubState()).not.toBe(createGitHubState());
  });

  it('health exposes honest GitHub/Notion presence bits (booleans only)', async () => {
    stubGitHubFetch();
    const configured = await healthGet(req('http://localhost/api/health', '10.0.2.1'));
    const body = await configured.json();
    expect(body.checks.githubConnectorConfigured).toBe(true);
    expect(body.checks.notionConnectorConfigured).toBe(false); // NOTION_* absent in test env
    expect(JSON.stringify(body.checks)).not.toContain('test-gh');

    vi.stubEnv('GITHUB_CLIENT_SECRET', '');
    const unconfigured = await healthGet(req('http://localhost/api/health', '10.0.2.2'));
    const body2 = await unconfigured.json();
    expect(body2.checks.githubConnectorConfigured).toBe(false);
    expect(body2.checks.notionConnectorConfigured).toBe(false);
  });
});

describe('GitHub connector — routes', () => {
  beforeEach(() => {
    stubGitHubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('status requires a session (401 without Authorization)', async () => {
    const res = await statusGet(
      new NextRequest('http://localhost/api/connectors/github/status', {
        headers: { 'x-forwarded-for': '10.0.1.1' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('status reports honest unconfigured state without secrets', async () => {
    vi.stubEnv('GITHUB_CLIENT_ID', '');
    stubGitHubFetch();
    const res = await statusGet(req('http://localhost/api/connectors/github/status', '10.0.1.2'));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, configured: false, connected: false });
    expect(JSON.stringify(data)).not.toContain('test-gh');
  });

  it('status is the normalized source: identity only, never tokens', async () => {
    stubGitHubFetch({
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'github',
          account_email: 'owner@example.com',
          scope: 'read:user user:email',
          encrypted_refresh_token: 'v1:sealed-empty-slot',
          encrypted_access_token: 'v1:GH-ACCESS-CIPHER',
          access_token_expires_at: null,
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await statusGet(req('http://localhost/api/connectors/github/status', '10.0.1.3'));
    const data = await res.json();
    expect(data).toMatchObject({
      ok: true,
      configured: true,
      connected: true,
      accountEmail: 'owner@example.com',
    });
    expect(JSON.stringify(data)).not.toContain('GH-ACCESS-CIPHER');
  });

  it('connect redirects to GitHub with an encrypted httpOnly state cookie', async () => {
    stubGitHubFetch();
    const res = await connectGet(req('http://localhost/api/connectors/github/connect', '10.0.1.4'));
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get('location')).toContain('https://github.com/login/oauth/authorize');
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain(`${GITHUB_OAUTH_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie).toContain('Path=/api/connectors/github');
  });

  it('connect is honest when not configured', async () => {
    vi.stubEnv('GITHUB_CLIENT_SECRET', '');
    stubGitHubFetch();
    const res = await connectGet(req('http://localhost/api/connectors/github/connect', '10.0.1.5'));
    expect(res.headers.get('location')).toContain('/?connector_error=github_not_configured');
  });

  it('callback rejects a mismatched state', async () => {
    stubGitHubFetch();
    const sealed = encryptSecret(
      JSON.stringify({ state: 'RIGHT', userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    const res = await callbackGet(
      req('http://localhost/api/connectors/github/callback?code=c&state=WRONG', '10.0.1.6', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_error=invalid_oauth_state');
  });

  it('callback stores tokens encrypted with null expiry (non-expiring GitHub tokens)', async () => {
    const capture: FetchCall[] = [];
    stubGitHubFetch({
      capture,
      tokenResponse: { access_token: 'GH-PLAIN-AT', token_type: 'bearer', scope: 'read:user,user:email' },
      meResponse: { login: 'octo-user', email: null },
      emailsResponse: [{ email: 'owner@example.com', primary: true, verified: true }],
    });
    const state = createGitHubState();
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    const res = await callbackGet(
      req(`http://localhost/api/connectors/github/callback?code=abc&state=${state}`, '10.0.1.7', sealed)
    );
    expect(res.headers.get('location')).toContain('/?connector_connected=github');

    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    expect(write).toBeDefined();
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string | null>;
    expect(body.provider).toBe('github');
    expect(body.account_email).toBe('owner@example.com');
    expect(body.access_token_expires_at).toBeNull();
    expect(body.encrypted_access_token).not.toContain('GH-PLAIN-AT');
    expect(String(body.encrypted_access_token).startsWith('v1:')).toBe(true);
    expect(body.encrypted_refresh_token).not.toContain('GH-PLAIN-AT');
  });

  it('callback falls back to the login when the inbox is private', async () => {
    const capture: FetchCall[] = [];
    stubGitHubFetch({
      capture,
      tokenResponse: { access_token: 'GH-PLAIN-AT' },
      meResponse: { login: 'octo-user', email: null },
      emailsResponse: [],
    });
    const state = createGitHubState();
    const sealed = encryptSecret(
      JSON.stringify({ state, userId: TEST_USER.id, exp: Date.now() + 60_000 })
    );
    await callbackGet(
      req(`http://localhost/api/connectors/github/callback?code=abc&state=${state}`, '10.0.1.8', sealed)
    );
    const write = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'POST'
    );
    const body = JSON.parse(String(write?.init?.body)) as Record<string, string>;
    expect(body.account_email).toBe('octo-user');
  });

  it('disconnect revokes at GitHub and clears the stored row', async () => {
    const unauth = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/github/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.1.9' },
      })
    );
    expect(unauth.status).toBe(401);

    const capture: FetchCall[] = [];
    stubGitHubFetch({
      capture,
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'github',
          account_email: 'owner@example.com',
          scope: 'read:user user:email',
          encrypted_refresh_token: 'v1:sealed-empty-slot',
          encrypted_access_token: encryptSecret('GH-PLAIN-AT'),
          access_token_expires_at: null,
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const res = await disconnectPost(
      new NextRequest('http://localhost/api/connectors/github/disconnect', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.1.10', Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: false });

    const revoke = capture.find(
      (c) => c.url.includes('api.github.com/applications/') && c.init?.method === 'DELETE'
    );
    expect(revoke).toBeDefined();
    const revokeBody = JSON.parse(String(revoke?.init?.body)) as Record<string, string>;
    expect(revokeBody.access_token).toBe('GH-PLAIN-AT');

    const del = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'DELETE'
    );
    expect(del).toBeDefined();
  });

  it('connect?suite=1 requests incremental repo and workflow scopes without delete_repo', async () => {
    stubGitHubFetch();
    const res = await connectGet(
      req('http://localhost/api/connectors/github/connect?suite=1', '10.0.1.11')
    );
    expect([302, 307]).toContain(res.status);
    const location = new URL(res.headers.get('location') || '');
    expect(location.searchParams.get('scope')).toBe(GITHUB_SUITE_SCOPE);
    expect(location.searchParams.get('scope')).toContain('repo');
    expect(location.searchParams.get('scope')).toContain('workflow');
    expect(location.searchParams.get('scope')).not.toContain('delete_repo');
    expect(location.searchParams.get('scope')).not.toContain('admin:org');
  });

  it('status reports honest suiteGranted, services, and missingScopes for partial vs full grants', async () => {
    stubGitHubFetch({
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'github',
          account_email: 'owner@example.com',
          scope: 'read:user,user:email,repo',
          encrypted_refresh_token: 'v1:sealed-empty-slot',
          encrypted_access_token: 'v1:GH-ACCESS-CIPHER',
          access_token_expires_at: null,
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const partialRes = await statusGet(
      req('http://localhost/api/connectors/github/status', '10.0.1.12')
    );
    const partial = await partialRes.json();
    expect(partial.suiteGranted).toBe(false);
    expect(partial.missingScopes).toEqual(['workflow']);
    expect(partial.services).toEqual({
      repositories: true,
      pull_requests: true,
      issues: true,
      actions: false,
    });

    stubGitHubFetch({
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'github',
          account_email: 'owner@example.com',
          scope: 'read:user,user:email,repo,workflow',
          encrypted_refresh_token: 'v1:sealed-empty-slot',
          encrypted_access_token: 'v1:GH-ACCESS-CIPHER',
          access_token_expires_at: null,
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const fullRes = await statusGet(
      req('http://localhost/api/connectors/github/status', '10.0.1.13')
    );
    const full = await fullRes.json();
    expect(full.suiteGranted).toBe(true);
    expect(full.missingScopes).toEqual([]);
    expect(full.services).toEqual({
      repositories: true,
      pull_requests: true,
      issues: true,
      actions: true,
    });
  });

  it('parses comma- and space-separated GitHub scopes accurately', () => {
    expect([...splitGitHubScopes('read:user,user:email repo,workflow')]).toEqual([
      'read:user',
      'user:email',
      'repo',
      'workflow',
    ]);
    expect(missingGitHubScopes('read:user,user:email')).toEqual(['repo', 'workflow']);
    expect(githubServiceGrants('read:user user:email')).toEqual({
      repositories: false,
      pull_requests: false,
      issues: false,
      actions: false,
    });
  });

  it('resolveGitHubAccessToken decrypts stored tokens and CAS-rotates previous-key rows', async () => {
    const oldKey = '1'.repeat(64);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', oldKey);
    const oldCipher = encryptSecret('GH-ROT');
    const oldRefreshCipher = encryptSecret('');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_TOKEN_KEY);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', oldKey);

    const capture: FetchCall[] = [];
    stubGitHubFetch({
      capture,
      userRows: [
        {
          user_id: TEST_USER.id,
          provider: 'github',
          account_email: 'owner@example.com',
          scope: 'read:user,user:email,repo,workflow',
          encrypted_refresh_token: oldRefreshCipher,
          encrypted_access_token: oldCipher,
          access_token_expires_at: null,
          updated_at: '2026-12-05T00:00:00Z',
        },
      ],
    });
    const resolved = await resolveGitHubAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe('GH-ROT');
    const patch = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'PATCH'
    );
    expect(patch).toBeDefined();
    const patchedBody = JSON.parse(String(patch?.init?.body)) as Record<string, string>;
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(patchedBody.encrypted_access_token)).toBe('GH-ROT');

    stubGitHubFetch({ userRows: [] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();
  });
});
