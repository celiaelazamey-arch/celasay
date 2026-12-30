import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as drivePost } from '@/app/api/connectors/google-drive/route';
import { POST as notionDisconnect } from '@/app/api/connectors/notion/disconnect/route';
import { POST as githubDisconnect } from '@/app/api/connectors/github/disconnect/route';
import { POST as linearDisconnect } from '@/app/api/connectors/linear/disconnect/route';
import { POST as dropboxDisconnect } from '@/app/api/connectors/dropbox/disconnect/route';
import { resetRateLimits } from '@/lib/rateLimit';
import { REQUEST_ID_RE } from '@/lib/apiGuard';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

const routes = [
  ['google-drive', drivePost, { action: 'disconnect' }],
  ['notion', notionDisconnect, {}],
  ['github', githubDisconnect, {}],
  ['linear', linearDisconnect, {}],
  ['dropbox', dropboxDisconnect, {}],
] as const;

function request(
  path: string,
  body: unknown,
  cookieSession: boolean,
  extraHeaders: Record<string, string> = {}
): NextRequest {
  return new NextRequest(`http://localhost/api/connectors/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...(cookieSession
        ? { Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`, Origin: 'https://evil.example' }
        : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

describe('connector mutation CSRF boundary', () => {
  beforeEach(() => {
    resetRateLimits();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('NOTION_CLIENT_ID', '');
    vi.stubEnv('GITHUB_OAUTH_CLIENT_ID', '');
    vi.stubEnv('LINEAR_CLIENT_ID', '');
    vi.stubEnv('DROPBOX_CLIENT_ID', '');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(routes)('%s rejects a foreign origin when browser auth cookies are present', async (path, route, body) => {
    stubSupabaseAuth('valid');
    const response = await route(request(path, body, true));
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('csrf-origin-mismatch');
  });

  it.each(routes)('%s does not impose browser CSRF headers on bearer-only clients', async (path, route, body) => {
    stubSupabaseAuth('valid');
    const response = await route(request(path, body, false));
    expect(response.status).not.toBe(403);
  });

  const EXPLICIT_ID_UPPER = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE';
  const EXPLICIT_ID_CANONICAL = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  // Week-3 batch 1: the four disconnect routes sit behind withApiGuard and
  // stamp x-request-id on rejection and success alike — a valid explicit id
  // is honored in canonical (trimmed, lowercase) form, an absent one is
  // minted. google-drive's mixed GET/POST handler joins in batch 2 and
  // stays out of the header assertion until then.
  const disconnectRoutes = routes.filter(([path]) => path !== 'google-drive');

  it.each(disconnectRoutes)('%s stamps x-request-id on rejection and success, honoring a valid explicit id', async (path, route, body) => {
    stubSupabaseAuth('valid');
    const rejected = await route(request(path, body, true));
    expect(rejected.status).toBe(403);
    expect(rejected.headers.get('x-request-id')).toMatch(REQUEST_ID_RE);
    const rejectedExplicit = await route(request(path, body, true, { 'x-request-id': EXPLICIT_ID_UPPER }));
    expect(rejectedExplicit.status).toBe(403);
    expect(rejectedExplicit.headers.get('x-request-id')).toBe(EXPLICIT_ID_CANONICAL);
    const ok = await route(request(path, body, false, { 'x-request-id': EXPLICIT_ID_UPPER }));
    expect([200, 204]).toContain(ok.status);
    if (ok.status === 200) {
      expect(await ok.json()).toMatchObject({ ok: true, configured: false, connected: false });
    }
    expect(ok.headers.get('x-request-id')).toBe(EXPLICIT_ID_CANONICAL);
    const minted = await route(request(path, body, false));
    expect(minted.headers.get('x-request-id')).toMatch(REQUEST_ID_RE);
  });

  // Dedicated case, kept out of the fast CSRF set above: 16 calls on one
  // route. Upstash env is blanked here (only here) so the limiter is the
  // in-memory backend deterministically; resetRateLimits in beforeEach
  // isolates the bucket from neighbouring tests.
  it('linear disconnect carries 429 + Retry-After + x-request-id once the per-user quota is spent', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    stubSupabaseAuth('valid');
    const statuses: number[] = [];
    let last: Awaited<ReturnType<typeof linearDisconnect>> | undefined;
    for (let i = 0; i < 16; i += 1) {
      last = await linearDisconnect(request('linear', {}, false));
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 15).every((status) => status === 200 || status === 204)).toBe(true);
    expect(last?.status).toBe(429);
    expect(Number(last?.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(last?.headers.get('x-request-id')).toMatch(REQUEST_ID_RE);
    expect(await last?.json()).toMatchObject({ ok: false, error: 'rate-limited' });
  });
});
