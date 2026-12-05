import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as dropboxCb } from '../src/app/api/connectors/dropbox/callback/route';
import { GET as githubCb } from '../src/app/api/connectors/github/callback/route';
import { GET as linearCb } from '../src/app/api/connectors/linear/callback/route';
import { GET as notionCb } from '../src/app/api/connectors/notion/callback/route';
import { GET as gdriveCb } from '../src/app/api/connectors/google-drive/callback/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

/**
 * P2 fix coverage: every OAuth callback enforces the same per-user rate limit
 * (15/min) as connect/disconnect — parity across all five connectors.
 * Each route has its own limiter key, hammered in isolation (own test file).
 */

function stubEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'e'.repeat(64));
}

function stubFetch() {
  const authFetch = stubSupabaseAuth('valid');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) return authFetch(input, init);
      throw new Error(`Unexpected fetch in test: ${url}`);
    })
  );
}

function req(ip: string): NextRequest {
  return new NextRequest('http://localhost/api/connectors/x/callback?code=c&state=s', {
    headers: { 'x-forwarded-for': ip, Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
  });
}

async function hammer(handler: (r: NextRequest) => Promise<Response>, ip: string) {
  let last: Response | null = null;
  for (let i = 0; i < 16; i += 1) {
    last = await handler(req(ip));
    if (last.status === 429) return last;
  }
  return last!;
}

describe('OAuth callback rate-limit parity (P2)', () => {
  beforeEach(() => {
    stubEnv();
    stubFetch();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('Dropbox callback rejects excess requests with 429 + Retry-After', async () => {
    const res = await hammer(dropboxCb, '10.9.0.1');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('GitHub callback rejects excess requests with 429', async () => {
    const res = await hammer(githubCb, '10.9.0.2');
    expect(res.status).toBe(429);
  });

  it('Linear callback rejects excess requests with 429', async () => {
    const res = await hammer(linearCb, '10.9.0.3');
    expect(res.status).toBe(429);
  });

  it('Notion callback rejects excess requests with 429', async () => {
    const res = await hammer(notionCb, '10.9.0.4');
    expect(res.status).toBe(429);
  });

  it('Google Drive callback rejects excess requests with 429', async () => {
    const res = await hammer(gdriveCb, '10.9.0.5');
    expect(res.status).toBe(429);
  });
});
