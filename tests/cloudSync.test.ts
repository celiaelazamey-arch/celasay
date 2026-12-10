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
    expect(sent[1]).toMatchObject({
      action: 'claim',
      session: { id: 'sess-1' },
      ownerToken: 'owner-12345678',
    });
    // F9b: the claim carries a URL-safe key the DB will accept.
    expect(String(sent[1].idempotencyKey)).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
    // `sync` must never carry a key.
    expect(sent[0].idempotencyKey).toBeUndefined();
    expect(sent[2].idempotencyKey).toBeUndefined();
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

  it('rejects a stale document locally before the first cloud fetch', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true }));
    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      // Node has no browser generation store, so its current baseline is zero.
      generation: 1,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result).toMatchObject({
      ok: false,
      status: 409,
      data: { ok: false, error: 'stale-purge-generation' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('F9b — idempotency key contract', () => {
  const claimResponse = () => jsonResponse(200, { ok: true, claimed: true });

  const sequence = () =>
    vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(403, { ok: false, error: 'owner-mismatch' }))
      .mockResolvedValueOnce(claimResponse())
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

  it('starts every new claim attempt with a different key', async () => {
    const keys: string[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const fetchMock = sequence();
      await syncSessionToCloud({
        session,
        ownerToken: 'owner-12345678',
        accessToken: 'user-access-token',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      keys.push(String(bodies(fetchMock)[1].idempotencyKey));
    }
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('reuses the caller-provided key when retrying the same claim attempt', async () => {
    const keys: string[] = [];
    for (let retry = 0; retry < 2; retry += 1) {
      const fetchMock = sequence();
      await syncSessionToCloud({
        session,
        ownerToken: 'owner-12345678',
        accessToken: 'user-access-token',
        claimKey: 'retry-same-key-0001',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      keys.push(String(bodies(fetchMock)[1].idempotencyKey));
    }
    // Same key both times ⇒ the server can replay the recorded outcome.
    expect(keys).toEqual(['retry-same-key-0001', 'retry-same-key-0001']);
  });

  it('reports claimedButNotSaved when the sync after a successful claim fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(403, { ok: false, error: 'owner-mismatch' }))
      .mockResolvedValueOnce(claimResponse())
      .mockResolvedValueOnce(jsonResponse(502, { ok: false, error: 'supabase-sync-failed' }));

    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      accessToken: 'user-access-token',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    // The claim really happened; the content did not. Both facts are reported.
    expect(result).toMatchObject({ ok: false, status: 502, claimed: true, claimedButNotSaved: true });
  });

  it('does not set claimedButNotSaved when the retried sync succeeds', async () => {
    const fetchMock = sequence();
    const result = await syncSessionToCloud({
      session,
      ownerToken: 'owner-12345678',
      accessToken: 'user-access-token',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: true, claimed: true, claimedButNotSaved: false });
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

describe('/api/supabase idempotency key validation (F9b)', () => {
  const post = async (body: unknown) => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-for-test';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    const upstream = vi.fn(async () => jsonResponse(200, { ok: true, claimed: true }));
    vi.stubGlobal('fetch', upstream);
    try {
      const req = new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const res = await supabasePost(req);
      return { res, upstream };
    } finally {
      vi.unstubAllGlobals();
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    }
  };

  const authedPost = async (body: unknown) => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-for-test';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void init;
      if (String(input).endsWith('/auth/v1/user')) return jsonResponse(200, { id: 'user-1' });
      return jsonResponse(200, { ok: true, claimed: true });
    });
    vi.stubGlobal('fetch', upstream);
    try {
      const req = new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer test-access-token-1234567890' },
        body: JSON.stringify(body),
      });
      const res = await supabasePost(req);
      return { res, upstream };
    } finally {
      vi.unstubAllGlobals();
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    }
  };

  it('rejects a claim with a malformed key before any upstream call', async () => {
    for (const bad of ['short', 'has space in it', 'bad!chars!here', 'x'.repeat(129), 42]) {
      const { res, upstream } = await post({
        action: 'claim',
        session: { id: 'sess-1' },
        ownerToken: 'owner-12345678',
        idempotencyKey: bad,
      });
      expect(res.status).toBe(401);
      expect(upstream).not.toHaveBeenCalled();
    }
  });

  it('rejects a malformed key on an authenticated claim, before the RPC', async () => {
    const { res, upstream } = await authedPost({
      action: 'claim',
      session: { id: 'sess-1' },
      ownerToken: 'owner-token-12345678',
      idempotencyKey: 'bad!chars!here',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, error: 'invalid-idempotency-key' });
    // Only the auth check ran; the RPC was never called.
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(String(upstream.mock.calls[0][0])).toContain('/auth/v1/user');
  });

  it('forwards a valid key as p_idempotency_key on claim, and nothing on sync', async () => {
    const claim = await authedPost({
      action: 'claim',
      session: { id: 'sess-1' },
      ownerToken: 'owner-token-12345678',
      idempotencyKey: 'valid-key-12345678',
    });
    expect(claim.res.status).toBe(200);
    const rpcBody = JSON.parse(String((claim.upstream.mock.calls[1][1] as RequestInit).body ?? '{}'));
    expect(rpcBody.p_idempotency_key).toBe('valid-key-12345678');
    expect(rpcBody.p_action).toBe('claim');

    const sync = await authedPost({
      session: { id: 'sess-1' },
      ownerToken: 'owner-token-12345678',
      idempotencyKey: 'valid-key-12345678',
    });
    const syncBody = JSON.parse(String((sync.upstream.mock.calls[1][1] as RequestInit).body ?? '{}'));
    expect(syncBody.p_action).toBe('sync');
    expect('p_idempotency_key' in syncBody).toBe(false);
  });

  it('never forwards a key on the sync path', async () => {
    const { res, upstream } = await post({
      session: { id: 'sess-1' },
      ownerToken: 'owner-12345678',
      idempotencyKey: 'valid-key-12345678',
    });
    // Still 401 here because the call is unauthenticated: the important claim
    // is that a key on `sync` is not an active, silently accepted input.
    expect(res.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });
});
