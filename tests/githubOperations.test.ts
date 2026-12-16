import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/connectors/github/operations/route';
import { encryptSecret } from '@/lib/tokenEncryption';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const TEST_KEY = 'f'.repeat(64);

function request(url: string, method = 'GET', body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: {
      'x-forwarded-for': '10.44.0.1',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function mockCalls(scope: string) {
  const authFetch = stubSupabaseAuth('valid');
  const calls: { url: string; init?: RequestInit }[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
    if (url.includes('/rest/v1/user_connectors')) {
      return Response.json([{
        user_id: TEST_USER.id,
        provider: 'github',
        account_email: 'dev@example.test',
        scope,
        encrypted_refresh_token: encryptSecret(''),
        encrypted_access_token: encryptSecret('gh-user-token'),
        access_token_expires_at: null,
        updated_at: '2026-12-16T00:00:00.000Z',
      }]);
    }
    if (url.startsWith('https://api.github.com/')) {
      return Response.json({ ok: true, url }, { status: 200 });
    }
    throw new Error(`Unexpected URL ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return { calls, mock };
}

describe('GitHub operations façade', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', TEST_KEY);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('requires explicit repository scope before exposing operations', async () => {
    mockCalls('read:user user:email');
    const response = await GET(request('http://localhost/api/connectors/github/operations?resource=repositories'));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: 'github-repository-access-required' });
  });

  it('maps an allow-listed repository listing to GitHub and never returns credentials', async () => {
    const { calls } = mockCalls('read:user user:email repo workflow');
    const response = await GET(request('http://localhost/api/connectors/github/operations?resource=repositories&per_page=10'));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.ok).toBe(true);
    expect(calls.some((call) => call.url === 'https://api.github.com/user/repos?sort=updated&per_page=10&visibility=all&affiliation=owner,collaborator,organization_member')).toBe(true);
    expect(JSON.stringify(result)).not.toContain('gh-user-token');
  });

  it('rejects arbitrary resources before contacting GitHub', async () => {
    const { calls } = mockCalls('repo workflow');
    const response = await GET(request('http://localhost/api/connectors/github/operations?resource=../../user'));
    expect(response.status).toBe(400);
    expect(calls.some((call) => call.url.startsWith('https://api.github.com/'))).toBe(false);
  });

  it('requires workflow scope for dispatch, while allowing explicitly requested issue creation', async () => {
    const { calls } = mockCalls('repo');
    const denied = await POST(request('http://localhost/api/connectors/github/operations', 'POST', {
      action: 'dispatch-workflow', repo: 'owner/repo', workflowId: 'ci.yml', ref: 'main',
    }));
    expect(denied.status).toBe(403);
    expect((await denied.json()).error).toBe('github-workflow-scope-required');

    const created = await POST(request('http://localhost/api/connectors/github/operations', 'POST', {
      action: 'create-issue', repo: 'owner/repo', title: 'A test issue', body: 'Reviewed content',
    }));
    expect(created.status).toBe(200);
    const githubCall = calls.find((call) => call.url === 'https://api.github.com/repos/owner/repo/issues');
    expect(githubCall?.init?.method).toBe('POST');
    expect(JSON.parse(String(githubCall?.init?.body))).toEqual({ title: 'A test issue', body: 'Reviewed content' });
  });

  it('rejects a malformed repository slug without calling GitHub', async () => {
    const { calls } = mockCalls('repo workflow');
    const response = await GET(request('http://localhost/api/connectors/github/operations?resource=pulls&repo=owner/..'));
    expect(response.status).toBe(400);
    expect(calls.some((call) => call.url.startsWith('https://api.github.com/'))).toBe(false);
  });
});
