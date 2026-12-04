import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/supabase/route';

const url = 'https://test.invalid';
const owner = 'owner-token-123456';
const request = (body: unknown, authorization?: string) => new NextRequest('http://localhost/api/supabase', {
  method: 'POST', headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) }, body: JSON.stringify(body),
});
const setup = () => { vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', url); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key'); };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Supabase gateway isolation', () => {
  it('fails closed when the atomic authorization/write RPC is unavailable', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(request({ ownerToken: owner, session: { id: 'victim' } }));
    expect(res.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${url}/rest/v1/rpc/sync_owned_session`);
  });
  it('fails closed if bearer verification fails, before any database write', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(request({ ownerToken: owner, session: { id: 'victim' } }, 'Bearer test-token-long-enough'));
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/auth/v1/user');
  });
  it('does not fall back to anonymous identity on failed bearer verification for reads', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await GET(new NextRequest('http://localhost/api/supabase', { headers: { authorization: 'Bearer test-token-long-enough', 'x-owner-token': owner } }));
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('scopes a signed-in reader by verified identity, not a supplied victim token', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ id: 'reader-id' })).mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetchMock);
    const res = await GET(new NextRequest('http://localhost/api/supabase', { headers: { authorization: 'Bearer test-token-long-enough', 'x-owner-token': 'victim-token-123456' } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sessions: [] });
    expect(fetchMock.mock.calls[1][0]).toContain('user_id=eq.reader-id');
    expect(fetchMock.mock.calls[1][0]).not.toContain('victim-token');
  });
  it('denies an ownership mismatch and returns no successful write', async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ error: 'forbidden' }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(request({ ownerToken: owner, session: { id: 'victim' } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
