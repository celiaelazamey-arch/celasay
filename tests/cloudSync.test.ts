import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { syncSessionToCloud } from '../src/lib/cloudSync';
import { POST as supabasePost } from '../src/app/api/supabase/route';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function bodies(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map(
    (call) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>
  );
}

const session = { id: 'sess-1', title: 'Hello', messages: [], files: [] };

describe('syncSessionToCloud', () => {
  it('sends an anonymous sync with only the owner token', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: true, status: 200, claimed: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['x-owner-token']).toBe('owner-12345678');
    expect(headers.Authorization).toBeUndefined();
  });

  it('claims an anonymous session after sign-in, then retries the sync', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(403, { ok: false, error: 'owner-mismatch' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true, claimed: true }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      accessToken: 'user-access-token',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: true, status: 200, claimed: true });
    const sent = bodies(fetchMock);
    expect(sent).toHaveLength(3);
    expect(sent[0].action).toBeUndefined();
    expect(sent[1]).toEqual({
      action: 'claim',
      session: { id: 'sess-1' },
      ownerToken: 'owner-12345678',
    });
    expect(sent[2].session).toMatchObject({ id: 'sess-1', title: 'Hello' });
    for (const call of fetchMock.mock.calls) {
      const headers = (call[1] as RequestInit).headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer user-access-token');
    }
  });

  it('claims an anonymous session when signedIn is true (HttpOnly cookie mode) without a JS bearer token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(403, { ok: false, error: 'owner-mismatch' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true, claimed: true }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      signedIn: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: true, status: 200, claimed: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry when the claim is refused (session belongs to someone else)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(403, { ok: false, error: 'owner-mismatch' }))
      .mockResolvedValueOnce(jsonResponse(403, { ok: false, error: 'forbidden' }));

    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      accessToken: 'user-access-token',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: false, status: 403, claimed: false });
    expect(result.data).toEqual({ ok: false, error: 'owner-mismatch' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never attempts a claim for an anonymous browser', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(403, { ok: false, error: 'owner-mismatch' }));
    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats a 200 without ok:true as a failure', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: false, error: 'nope' }));
    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
  });
});

describe('/api/supabase claim guard', () => {
  it('rejects a claim without a verified user and writes nothing', async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-for-test';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    const upstream = vi.fn(async () => jsonResponse(200, []));
    vi.stubGlobal('fetch', upstream);
    try {
      const req = new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'claim',
          session: { id: 'sess-1' },
          ownerToken: 'owner-12345678',
        }),
      });
      const res = await supabasePost(req);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
      // No Authorization header → no token check and no database call at all.
      expect(upstream).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    }
  });
});
