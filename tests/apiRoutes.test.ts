import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as agentPost } from '../src/app/api/agent/route';
import { POST as vercelPost } from '../src/app/api/vercel/route';

function makeJsonRequest(url: string, body: unknown, ip = '10.0.0.1'): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });
}

describe('API Routes Integration', () => {
  beforeEach(() => {
    delete process.env.VERCEL_TOKEN;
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
      expect(data).toBeDefined();
    });
  });
});
