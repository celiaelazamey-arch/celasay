import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as agentPost } from '../src/app/api/agent/route';
import { GET as githubGet } from '../src/app/api/github/route';
import { POST as vercelPost } from '../src/app/api/vercel/route';
import { resolveVercelStatus } from '../src/lib/vercelStatus';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

function makeJsonRequest(url: string, body: unknown, ip = '10.0.0.1'): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
    },
    body: JSON.stringify(body),
  });
}

describe('API Routes Integration (signed-in user)', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_TOKEN', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    stubSupabaseAuth('valid');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe('/api/agent', () => {
    it('rejects malformed JSON body with 400', async () => {
      const req = new NextRequest('http://localhost/api/agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '10.0.0.10',
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
        },
        body: '{not-valid-json',
      });
      const res = await agentPost(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe('invalid-json');
    });

    it('rejects empty prompt with 400', async () => {
      const req = makeJsonRequest('http://localhost/api/agent', { prompt: '   ' }, '10.0.0.2');
      const res = await agentPost(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });

    it('returns simulated response when using builtin model without external keys', async () => {
      const req = makeJsonRequest(
        'http://localhost/api/agent',
        {
          prompt: 'Build a landing page',
          modelId: 'arena-builtin',
          files: [],
        },
        '10.0.0.3'
      );
      const res = await agentPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.simulated).toBe(true);
    });
  });

  describe('/api/vercel', () => {
    it('returns configured: false when VERCEL_TOKEN is missing on POST deploy', async () => {
      const req = makeJsonRequest('http://localhost/api/vercel', { action: 'deploy' }, '10.0.0.5');
      const res = await vercelPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.connected).toBe(false);
      expect(data.configured).toBe(false);
    });

    it('denies non-admin users from deploying or reading status with the server VERCEL_TOKEN', async () => {
      vi.stubEnv('VERCEL_TOKEN', 'srv-vercel-secret');
      vi.stubEnv('ADMIN_USER_IDS', '00000000-0000-4000-8000-000000000099');
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/auth/v1/user')) {
          return Response.json(TEST_USER);
        }
        throw new Error(`Unexpected outbound fetch: ${String(input)}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const deployRes = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'deploy' }, '10.0.0.6')
      );
      expect(deployRes.status).toBe(403);
      expect((await deployRes.json()).error).toBe('forbidden');

      const statusRes = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.7')
      );
      expect(statusRes.status).toBe(403);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('returns configured, state, and url at top level for resolveVercelStatus when admin checks status', async () => {
      vi.stubEnv('VERCEL_TOKEN', 'srv-vercel-secret');
      vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/v1/user')) return Response.json(TEST_USER);
        if (url.includes('/v2/user')) return Response.json({ user: { username: 'celia' } });
        if (url.includes('/v9/projects')) return Response.json({ projects: [{ id: 'p1', name: 'celasay', framework: 'nextjs' }] });
        if (url.includes('/v6/deployments')) {
          return Response.json({
            deployments: [
              { uid: 'd1', name: 'celasay', url: 'celasay.vercel.app', state: 'READY', created: 1700000000 },
            ],
          });
        }
        return new Response('', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const res = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.8')
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.connected).toBe(true);
      expect(data.configured).toBe(true);
      expect(data.state).toBe('READY');
      expect(data.url).toBe('https://celasay.vercel.app');
      expect(resolveVercelStatus(data, 'en').isLive).toBe(true);
    });
  });

  describe('/api/github', () => {
    it('rejects dot and parent-traversal repo slugs before calling GitHub API', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/auth/v1/user')) {
          return Response.json(TEST_USER);
        }
        throw new Error(`Unexpected GitHub fetch: ${String(input)}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      for (const bad of ['../users', './users', 'owner/..', 'owner/.', '../..']) {
        const req = new NextRequest(
          `http://localhost/api/github?repo=${encodeURIComponent(bad)}`,
          {
            headers: {
              Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
              'x-forwarded-for': '10.0.0.9',
            },
          }
        );
        const res = await githubGet(req);
        expect(res.status, bad).toBe(400);
        expect((await res.json()).error).toBe('invalid-repo-param');
      }
    });
  });
});
