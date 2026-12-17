import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as accountGet } from '../src/app/api/connectors/github/account/route';
import { resolveGitHubAccessToken } from '../src/lib/connectors/github';
import { decryptSecret, encryptSecret } from '../src/lib/tokenEncryption';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const ACTIVE_KEY_HEX = 'a'.repeat(64);
const PREV_KEY_HEX = 'b'.repeat(64);
const SAMPLE_BEARER = ['gh', 'sample', 'read', 'only'].join('-');

function stubEnv(overrides?: Record<string, string>) {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-fixture');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', ACTIVE_KEY_HEX);
  vi.stubEnv('GITHUB_CLIENT_ID', 'test-gh-client-id');
  vi.stubEnv('GITHUB_CLIENT_SECRET', 'test-gh-client-fixture');
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      vi.stubEnv(k, v);
    }
  }
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubFetch(options: {
  userRows?: unknown[];
  storeStatus?: number;
  userResponse?: unknown;
  userStatus?: number;
  userThrows?: boolean;
  emailsResponse?: unknown;
  patchStatus?: number;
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
        if (method === 'PATCH') {
          return new Response(JSON.stringify([{ updated_at: '2026-12-17T00:00:01Z' }]), {
            status: options.patchStatus ?? 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (options.storeStatus && options.storeStatus !== 200) {
          return new Response('unavailable', { status: options.storeStatus });
        }
        return new Response(JSON.stringify(options.userRows ?? []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.github.com/user') {
        if (options.userThrows) throw new Error('network-down');
        return new Response(JSON.stringify(options.userResponse ?? {}), {
          status: options.userStatus ?? 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(JSON.stringify(options.emailsResponse ?? []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    })
  );
  return capture;
}

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    user_id: TEST_USER.id,
    provider: 'github',
    account_email: 'owner@example.com',
    scope: 'read:user,user:email',
    encrypted_refresh_token: encryptSecret(''),
    encrypted_access_token: encryptSecret(SAMPLE_BEARER),
    access_token_expires_at: null,
    updated_at: '2026-12-17T00:00:00Z',
    ...overrides,
  };
}

function makeReq(ip: string, withAuth = true): NextRequest {
  return new NextRequest('http://localhost/api/connectors/github/account', {
    headers: {
      'x-forwarded-for': ip,
      ...(withAuth ? { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` } : {}),
    },
  });
}

function hasCapturedHostname(rawUrl: string, expectedHostname: string): boolean {
  try {
    return new URL(rawUrl).hostname === expectedHostname;
  } catch (err) {
    throw new Error(
      `Expected a valid absolute fetch URL in test capture, received ${JSON.stringify(rawUrl)}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

describe('resolveGitHubAccessToken', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('decrypts the caller-owned GitHub row without rewriting when key is current', async () => {
    const capture = stubFetch({ userRows: [makeRow()] });
    const resolved = await resolveGitHubAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe(SAMPLE_BEARER);
    expect(resolved?.record.user_id).toBe(TEST_USER.id);
    expect(capture.some((c) => c.init?.method === 'PATCH')).toBe(false);
    const readCall = capture.find((c) => c.url.includes('/rest/v1/user_connectors'));
    expect(readCall?.url).toContain(`user_id=eq.${encodeURIComponent(TEST_USER.id)}`);
    expect(readCall?.url).toContain('provider=eq.github');
  });

  it('rejects a row owned by a different user or different provider (isolation)', async () => {
    stubFetch({ userRows: [makeRow({ user_id: 'other-user-id' })] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();

    stubFetch({ userRows: [makeRow({ provider: 'dropbox' })] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();
  });

  it('returns null for missing, empty, or undecryptable ciphertext', async () => {
    stubFetch({ userRows: [] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();

    stubFetch({ userRows: [makeRow({ encrypted_access_token: encryptSecret('') })] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();

    stubFetch({ userRows: [makeRow({ encrypted_access_token: 'v1:corrupted:tag:body' })] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();

    const sealedRow = makeRow();
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'short');
    stubFetch({ userRows: [sealedRow] });
    expect(await resolveGitHubAccessToken(TEST_USER.id)).toBeNull();
  });

  it('opportunistically re-encrypts via PATCH when decrypted with previous key', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', PREV_KEY_HEX);
    const legacyRow = makeRow();

    stubEnv({
      TOKEN_ENCRYPTION_KEY: ACTIVE_KEY_HEX,
      TOKEN_ENCRYPTION_KEY_PREVIOUS: PREV_KEY_HEX,
    });
    const capture = stubFetch({ userRows: [legacyRow] });

    const resolved = await resolveGitHubAccessToken(TEST_USER.id);
    expect(resolved?.accessToken).toBe(SAMPLE_BEARER);

    const patch = capture.find(
      (c) => c.url.includes('/rest/v1/user_connectors') && c.init?.method === 'PATCH'
    );
    expect(patch).toBeDefined();
    const patchBody = JSON.parse(String(patch?.init?.body)) as Record<string, string>;
    expect(patchBody.encrypted_access_token).not.toBe(legacyRow.encrypted_access_token);

    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
    expect(decryptSecret(patchBody.encrypted_access_token)).toBe(SAMPLE_BEARER);
  });
});

describe('GET /api/connectors/github/account', () => {
  beforeEach(() => {
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('requires an authenticated session (401)', async () => {
    const res = await accountGet(makeReq('10.5.0.1', false));
    expect(res.status).toBe(401);
  });

  it('reports honest unconfigured state without calling storage or GitHub', async () => {
    vi.stubEnv('GITHUB_CLIENT_ID', '');
    const capture = stubFetch({});
    const res = await accountGet(makeReq('10.5.0.2'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({
      ok: true,
      configured: false,
      connected: false,
      account: null,
    });
    expect(capture.some((c) => c.url.includes('user_connectors'))).toBe(false);
    expect(capture.some((c) => hasCapturedHostname(c.url, 'api.github.com'))).toBe(false);
  });

  it('reports honest not-connected state when no row exists or ownership mismatches', async () => {
    const capture = stubFetch({ userRows: [] });
    const res = await accountGet(makeReq('10.5.0.3'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      configured: true,
      connected: false,
      account: null,
    });
    expect(capture.some((c) => hasCapturedHostname(c.url, 'api.github.com'))).toBe(false);

    stubFetch({ userRows: [makeRow({ user_id: 'someone-else' })] });
    const isolated = await accountGet(makeReq('10.5.0.4'));
    expect(isolated.status).toBe(200);
    expect(await isolated.json()).toEqual({
      ok: true,
      configured: true,
      connected: false,
      account: null,
    });
  });

  it('returns 503 when the connector store cannot be read', async () => {
    stubFetch({ storeStatus: 500 });
    const res = await accountGet(makeReq('10.5.0.5'));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({
      ok: false,
      error: 'status-unavailable',
      account: null,
    });
  });

  it('performs a live read-only GitHub lookup with decrypted token and never leaks or logs it', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const row = makeRow();
    const capture = stubFetch({
      userRows: [row],
      userResponse: { login: 'octo-owner', email: null },
      emailsResponse: [{ email: 'owner@example.com', primary: true, verified: true }],
    });

    const res = await accountGet(makeReq('10.5.0.6'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      ok: true,
      configured: true,
      connected: true,
      scope: 'read:user,user:email',
      account: { login: 'octo-owner', email: 'owner@example.com' },
    });
    expect(typeof body.verifiedAt).toBe('string');

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(SAMPLE_BEARER);
    expect(serialized).not.toContain(row.encrypted_access_token);
    expect(serialized).not.toContain('v1:');

    const ghCall = capture.find((c) => c.url === 'https://api.github.com/user');
    expect(ghCall?.init?.cache).toBe('no-store');
    expect(ghCall?.init?.redirect).toBe('error');
    expect((ghCall?.init?.headers as Record<string, string>)?.Authorization).toBe(
      `Bearer ${SAMPLE_BEARER}`
    );

    const allLogs = JSON.stringify([
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]);
    expect(allLogs).not.toContain(SAMPLE_BEARER);
    expect(allLogs).not.toContain(row.encrypted_access_token);
  });

  it('distinguishes github-unauthorized (401 revoked) from github-api-unavailable', async () => {
    stubFetch({ userRows: [makeRow()], userStatus: 401 });
    const revoked = await accountGet(makeReq('10.5.0.7'));
    expect(revoked.status).toBe(502);
    expect(revoked.headers.get('cache-control')).toBe('private, no-store');
    expect(await revoked.json()).toEqual({
      ok: false,
      error: 'github-unauthorized',
      connected: true,
      account: null,
    });

    stubFetch({ userRows: [makeRow()], userThrows: true });
    const down = await accountGet(makeReq('10.5.0.8'));
    expect(down.status).toBe(502);
    expect(await down.json()).toEqual({
      ok: false,
      error: 'github-api-unavailable',
      connected: true,
      account: null,
    });
  });

  it('enforces the per-user rate limit (429 after 30 requests)', async () => {
    stubEnv({ GITHUB_CLIENT_ID: '' });
    stubFetch({});
    let lastStatus = 200;
    let lastBody: Record<string, unknown> = {};
    for (let i = 0; i < 31; i += 1) {
      const res = await accountGet(makeReq('10.5.0.9'));
      lastStatus = res.status;
      if (lastStatus === 429) {
        lastBody = (await res.json()) as Record<string, unknown>;
        expect(res.headers.get('retry-after')).toBeTruthy();
        break;
      }
    }
    expect(lastStatus).toBe(429);
    expect(lastBody.error).toBe('rate-limited');
  });
});
