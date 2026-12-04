import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/supabase/route';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const url = 'https://test.invalid';
const owner = 'owner-token-123456';
let ipCounter = 100;

const authHeaders = (ip?: string) => ({
  'content-type': 'application/json',
  authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
  'x-forwarded-for': ip || `10.8.0.${++ipCounter}`,
});

const request = (body: unknown, authorization: string | null = `Bearer ${TEST_ACCESS_TOKEN}`) =>
  new NextRequest('http://localhost/api/supabase', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': `10.8.0.${++ipCounter}`,
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });

const setup = () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', url);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Supabase gateway isolation (mandatory auth + atomic RPC)', () => {
  it('rejects unauthenticated requests before touching the database', async () => {
    setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(request({ ownerToken: owner, session: { id: 'victim' } }, null));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed when the atomic authorization/write RPC is unavailable', async () => {
    setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(TEST_USER))
      .mockResolvedValueOnce(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(request({ ownerToken: owner, session: { id: 'victim' } }));
    expect(res.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(`${url}/rest/v1/rpc/sync_owned_session`);
  });

  it('fails closed if bearer verification fails, before any database write', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ msg: 'invalid' }, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(
      request({ ownerToken: owner, session: { id: 'victim' } }, 'Bearer rejected-token-long-enough')
    );
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/auth/v1/user');
  });

  it('does not fall back to anonymous identity on failed bearer verification for reads', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ msg: 'invalid' }, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await GET(
      new NextRequest('http://localhost/api/supabase', {
        headers: { authorization: 'Bearer rejected-token-long-enough', 'x-owner-token': owner },
      })
    );
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('scopes a signed-in reader by verified identity, not a supplied victim token', async () => {
    setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: 'reader-id' }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetchMock);
    const res = await GET(
      new NextRequest('http://localhost/api/supabase', {
        headers: {
          authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
          'x-owner-token': 'victim-token-123456',
          'x-forwarded-for': `10.8.0.${++ipCounter}`,
        },
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sessions: [] });
    expect(fetchMock.mock.calls[1][0]).toContain('user_id=eq.reader-id');
    expect(fetchMock.mock.calls[1][0]).not.toContain('victim-token');
  });

  it('denies an ownership mismatch and returns no successful write', async () => {
    setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(TEST_USER))
      .mockResolvedValueOnce(Response.json({ error: 'forbidden' }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(request({ ownerToken: owner, session: { id: 'victim' } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('restores only a session owned by the verified user and sanitizes file paths', async () => {
    setup();
    const sessionRow = {
      id: 'sess-restore',
      title: 'Cloud',
      mode: 'agent',
      model_id: 'auto',
      repo: 'celiaelazamey-arch/celasay',
      branch: 'main',
      created_at: '2026-12-04T00:00:00Z',
      updated_at: '2026-12-04T01:00:00Z',
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(TEST_USER))
      .mockResolvedValueOnce(Response.json([sessionRow]))
      .mockResolvedValueOnce(
        Response.json([
          {
            id: 'm1',
            role: 'user',
            content: 'hello',
            created_at: '2026-12-04T00:30:00Z',
            tool_calls: [],
          },
        ])
      )
      .mockResolvedValueOnce(
        Response.json([
          { path: 'index.html', content: '<h1>ok</h1>', updated_at: '2026-12-04T00:30:00Z' },
          { path: '../../etc/passwd', content: 'evil', updated_at: '2026-12-04T00:30:00Z' },
        ])
      );
    vi.stubGlobal('fetch', fetchMock);
    const res = await GET(
      new NextRequest('http://localhost/api/supabase?sessionId=sess-restore', {
        headers: authHeaders(),
      })
    );
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[1][0]).toContain(`user_id=eq.${TEST_USER.id}`);
    expect(fetchMock.mock.calls[2][0]).toContain('order=position.asc,created_at.asc');
    const data = await res.json();
    expect(data.session.messages).toHaveLength(1);
    expect(data.session.files.map((f: { path: string }) => f.path)).toEqual(['index.html']);
  });
});
