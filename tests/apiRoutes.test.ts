import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as agentPost } from '../src/app/api/agent/route';
import { POST as vercelPost } from '../src/app/api/vercel/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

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
    });
  });
});
