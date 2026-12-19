// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as agentPost } from '../src/app/api/agent/route';
import { GET as githubGet } from '../src/app/api/github/route';
import { POST as vercelPost } from '../src/app/api/vercel/route';
import { GET as supabaseGet, POST as supabasePost } from '../src/app/api/supabase/route';
import { requireUser } from '../src/lib/requireAuth';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_MFA_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

let ipCounter = 0;

function request(
  url: string,
  opts: { method?: 'GET' | 'POST'; token?: string | null; body?: unknown; ownerToken?: string } = {}
): NextRequest {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    // A fresh client per request keeps the rate limiter out of these tests.
    'x-forwarded-for': `10.9.0.${++ipCounter}`,
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.ownerToken) headers['x-owner-token'] = opts.ownerToken;
  const method = opts.method ?? 'POST';
  return new NextRequest(url, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined,
  });
}

/** Every route of the app, called the way the browser calls it. */
const ROUTES: { name: string; call: (token: string | null) => Promise<Response> }[] = [
  {
    name: 'POST /api/agent',
    call: (token) =>
      agentPost(request('http://localhost/api/agent', { token, body: { prompt: 'Build a page' } })),
  },
  {
    name: 'GET /api/github',
    call: (token) => githubGet(request('http://localhost/api/github', { method: 'GET', token })),
  },
  {
    name: 'POST /api/vercel',
    call: (token) =>
      vercelPost(request('http://localhost/api/vercel', { token, body: { action: 'status' } })),
  },
  {
    name: 'GET /api/supabase',
    call: (token) =>
      supabaseGet(
        request('http://localhost/api/supabase', {
          method: 'GET',
          token,
          ownerToken: 'owner-token-12345678',
        })
      ),
  },
  {
    name: 'POST /api/supabase',
    call: (token) =>
      supabasePost(
        request('http://localhost/api/supabase', {
          token,
          ownerToken: 'owner-token-12345678',
          body: { session: { id: 'sess-1', title: 't', messages: [], files: [] } },
        })
      ),
  },
];

describe('mandatory sign-in on API routes', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_TOKEN', 'vercel-server-token');
    vi.stubEnv('OPENAI_API_KEY', 'sk-server-key');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-server-key');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe.each(ROUTES)('$name', ({ call }) => {
    it('answers 401 without a token and never contacts an upstream', async () => {
      const fetchMock = stubSupabaseAuth('valid');
      const res = await call(null);
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe('unauthorized');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('answers 401 when Supabase rejects the token, with a single auth lookup', async () => {
      const fetchMock = stubSupabaseAuth('rejected');
      const res = await call('forged-or-expired-token-000000');
      expect(res.status).toBe(401);
      // Only the token check ran: no LLM, GitHub, Vercel or database request.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/auth\/v1\/user$/);
    });

    it('answers 503, not 401, when Supabase Auth is unreachable', async () => {
      const fetchMock = stubSupabaseAuth('network-error');
      const res = await call(TEST_ACCESS_TOKEN);
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe('auth-unavailable');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it('rejects stale workspace requests without trusting an account header for identity', async () => {
    const upstream = stubSupabaseAuth('valid');
    const req = request('http://localhost/api/supabase', { method: 'GET', token: TEST_ACCESS_TOKEN });
    req.headers.set('x-expected-user', 'other-account');
    const response = await supabaseGet(req);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'account-changed' });
    expect(upstream).toHaveBeenCalledTimes(1);
    req.headers.set('x-expected-user', TEST_USER.id);
    expect((await requireUser(req)).ok).toBe(true);
    req.headers.delete('authorization');
    expect((await requireUser(req)).ok).toBe(false);
  });

  it('requires AAL2 for users with an enrolled verified factor', async () => {
    stubSupabaseAuth('mfa-enabled');
    const result = await requireUser(
      request('http://localhost/api/agent', { token: TEST_ACCESS_TOKEN })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(403);
      expect((await result.response.json()).error).toBe('mfa-required');
    }
  });

  it('lets a verified user through to the route', async () => {
    stubSupabaseAuth('valid');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    const res = await agentPost(
      request('http://localhost/api/agent', {
        token: TEST_MFA_ACCESS_TOKEN,
        body: { prompt: 'Build a landing page', modelId: 'arena-builtin' },
      })
    );
    expect(res.status).toBe(200);
  });

  describe('requireUser', () => {
    it('returns the verified user', async () => {
      stubSupabaseAuth('valid');
      const result = await requireUser(
        request('http://localhost/api/agent', { token: TEST_ACCESS_TOKEN })
      );
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.user).toEqual(TEST_USER);
    });

    it('treats an upstream 5xx as unavailable', async () => {
      stubSupabaseAuth('server-error');
      const result = await requireUser(
        request('http://localhost/api/agent', { token: TEST_ACCESS_TOKEN })
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(503);
    });

    it('fails closed when no Supabase key is configured', async () => {
      vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
      const fetchMock = stubSupabaseAuth('valid');
      const result = await requireUser(
        request('http://localhost/api/agent', { token: TEST_ACCESS_TOKEN })
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.response.status).toBe(503);
        expect((await result.response.json()).error).toBe('auth-not-configured');
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
