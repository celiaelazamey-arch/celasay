import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as diagnosticsGet } from '@/app/api/diagnostics/route';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

describe('/api/diagnostics read-only GitHub checks', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('requires authentication before contacting GitHub', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await diagnosticsGet(
      new NextRequest('http://localhost/api/diagnostics?repo=owner/repo&branch=main')
    );
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects branch traversal before a GitHub request', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/v1/user')) return Response.json(TEST_USER);
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const response = await diagnosticsGet(
      new NextRequest('http://localhost/api/diagnostics?repo=owner/repo&branch=../secret', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(response.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects oversized GitHub payloads before parsing them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) return Response.json(TEST_USER);
        if (url.includes('/commits/main/status')) {
          return new Response('{}', {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Content-Length': '3000000' },
          });
        }
        if (url.includes('/actions/runs?')) return Response.json({ workflow_runs: [] });
        throw new Error(`Unexpected fetch: ${url}`);
      })
    );
    const response = await diagnosticsGet(
      new NextRequest('http://localhost/api/diagnostics?repo=owner/repo&branch=main', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(response.status).toBe(502);
    expect((await response.json()).error).toBe('github-diagnostics-unavailable');
  });

  it('returns bounded live statuses and workflow conclusions without lending its token to arbitrary repositories', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'server-github-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) return Response.json(TEST_USER);
        expect(init?.method).toBeUndefined();
        expect(new Headers(init?.headers).get('authorization')).toBeNull();
        if (url.includes('/commits/main/status')) {
          return Response.json({
            sha: 'a'.repeat(40),
            state: 'success',
            statuses: [
              { context: 'Vercel', state: 'success', description: 'Deployment completed' },
            ],
          });
        }
        if (url.includes('/actions/runs?')) {
          return Response.json({
            workflow_runs: [
              {
                id: 42,
                name: 'CI',
                status: 'completed',
                conclusion: 'success',
                head_sha: 'a'.repeat(40),
                html_url: 'https://github.com/owner/repo/actions/runs/42',
              },
            ],
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      })
    );

    const response = await diagnosticsGet(
      new NextRequest('http://localhost/api/diagnostics?repo=owner/repo&branch=main', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      ok: true,
      source: 'github-live-read-only',
      combinedStatus: 'success',
      commitSha: 'a'.repeat(40),
      statuses: [{ context: 'Vercel', state: 'success' }],
      workflows: [{ id: 42, name: 'CI', conclusion: 'success' }],
    });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });
});
