import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as agentPost } from '@/app/api/agent/route';
import { POST as drainPost } from '@/app/api/agent/queue/drain/route';
import { POST as signoutPost } from '@/app/api/auth/signout/route';
import { POST as vercelPost } from '@/app/api/vercel/route';
import { resetRateLimits } from '@/lib/rateLimit';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

function browserWrite(path: string, body: unknown, withBearer = true): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`,
      Origin: 'https://evil.example',
      ...(withBearer ? { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('same-origin boundary for remaining cookie-backed mutations', () => {
  beforeEach(() => {
    resetRateLimits();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('CRON_SECRET', '');
    vi.stubEnv('SENTINEL_SECRET', '');
    vi.stubEnv('VERCEL_DEPLOY_HALTED', 'false');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ['agent', agentPost, '/api/agent', { prompt: 'hello' }],
    ['queue drain', drainPost, '/api/agent/queue/drain', {}],
    ['Vercel operations', vercelPost, '/api/vercel', { action: 'status' }],
  ] as const)('%s rejects a foreign origin before mutation or upstream work', async (_name, route, path, body) => {
    const fetchMock = stubSupabaseAuth('valid');
    const response = await route(browserWrite(path, body));
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('csrf-origin-mismatch');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('signout rejects a foreign origin before clearing browser auth cookies', async () => {
    const response = await signoutPost(browserWrite('/api/auth/signout', {}, false));
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('csrf-origin-mismatch');
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
