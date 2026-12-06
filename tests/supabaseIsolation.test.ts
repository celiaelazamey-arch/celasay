import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/supabase/route';
import * as requireAuth from '@/lib/requireAuth';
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
  vi.restoreAllMocks();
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

let uniqueUserSeq = 1;
const mockAuthed = (withApplyCookies = true) => {
  const userId = `00000000-0000-4000-8000-50000000${String(uniqueUserSeq++).padStart(4, '0')}`;
  const cookieSpy = vi.fn();
  const applyCookies = <T extends Response>(res: T): T => {
    cookieSpy(res.status);
    res.headers.append('x-test-cookie', 'refreshed');
    return res;
  };
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: userId, email: 'sync@example.com' },
    ...(withApplyCookies ? { applyCookies } : {}),
  });
  return { userId, cookieSpy };
};

describe('Supabase gateway GET branch coverage', () => {
  it('returns 503 supabase-not-configured when service role key is missing (default URL fallback)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    mockAuthed();
    const res = await GET(new NextRequest('http://localhost/api/supabase'));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      ok: false,
      connected: false,
      liveReachable: false,
      error: 'supabase-not-configured',
      sessions: [],
    });
  });

  it('enforces 120/min per-user read rate limit with Retry-After', async () => {
    setup();
    mockAuthed();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    for (let i = 0; i < 120; i++) {
      const ok = await GET(new NextRequest('http://localhost/api/supabase'));
      expect(ok.status).toBe(200);
    }
    const limited = await GET(new NextRequest('http://localhost/api/supabase'));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect(await limited.json()).toMatchObject({ ok: false, error: 'rate-limited' });
  });

  it('handles list PostgREST errors, non-array payload, network failures, and applyCookies', async () => {
    setup();
    const { cookieSpy } = mockAuthed();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('err', { status: 504 })));
    const r504 = await GET(new NextRequest('http://localhost/api/supabase'));
    expect(r504.status).toBe(502);
    expect(await r504.json()).toMatchObject({ error: 'postgrest-error', upstreamStatus: 504 });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ notAnArray: true })));
    const rObj = await GET(new NextRequest('http://localhost/api/supabase'));
    expect(rObj.status).toBe(200);
    expect(await rObj.json()).toMatchObject({ ok: true, sessions: [] });
    expect(rObj.headers.get('x-test-cookie')).toBe('refreshed');
    expect(cookieSpy).toHaveBeenCalledWith(200);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('network')));
    const rNet = await GET(new NextRequest('http://localhost/api/supabase'));
    expect(rNet.status).toBe(502);
    expect(await rNet.json()).toMatchObject({ error: 'supabase-unreachable', upstreamStatus: 0 });
  });

  it('handles restore errors (500 session, 404 empty, 500 messages, 503 files, network throw)', async () => {
    setup();
    mockAuthed();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('bad', { status: 500 })));
    expect(
      (await GET(new NextRequest('http://localhost/api/supabase?sessionId=s1'))).status
    ).toBe(502);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json([])));
    const r404 = await GET(new NextRequest('http://localhost/api/supabase?sessionId=missing'));
    expect(r404.status).toBe(404);
    expect(await r404.json()).toEqual({ ok: false, error: 'session-not-found' });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json([{ id: 's1' }]))
        .mockResolvedValueOnce(new Response('err', { status: 500 }))
        .mockResolvedValueOnce(Response.json([]))
    );
    const rMsgErr = await GET(new NextRequest('http://localhost/api/supabase?sessionId=s1'));
    expect(rMsgErr.status).toBe(502);
    expect(await rMsgErr.json()).toMatchObject({ upstreamStatus: 500 });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json([{ id: 's1' }]))
        .mockResolvedValueOnce(Response.json([]))
        .mockResolvedValueOnce(new Response('err', { status: 503 }))
    );
    const rFileErr = await GET(new NextRequest('http://localhost/api/supabase?sessionId=s1'));
    expect(rFileErr.status).toBe(502);
    expect(await rFileErr.json()).toMatchObject({ upstreamStatus: 503 });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('timeout')));
    const rThrow = await GET(new NextRequest('http://localhost/api/supabase?sessionId=s1'));
    expect(rThrow.status).toBe(502);
    expect(await rThrow.json()).toMatchObject({ error: 'supabase-unreachable' });
  });

  it('normalizes restored session/message/file defaults, battle/direct modes, and non-array replies', async () => {
    setup();
    const { cookieSpy } = mockAuthed();

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json([{ id: 's-rich', mode: 'battle' }]))
        .mockResolvedValueOnce(
          Response.json([
            {
              id: '',
              role: 'assistant',
              content: '',
              thinking: 'reason',
              thinking_duration_ms: 420,
              tool_calls: [{ id: 't1' }],
              battle_candidates: [{ slot: 'A' }],
              battle_vote: 'tie',
            },
            {
              id: 'm2',
              role: 'assistant',
              content: 'v',
              thinking: 123,
              thinking_duration_ms: 'bad',
              tool_calls: 'not-array',
              battle_vote: 'invalid',
            },
          ])
        )
        .mockResolvedValueOnce(Response.json([{ path: 'notes.md' }, { path: '' }]))
    );
    const res = await GET(new NextRequest('http://localhost/api/supabase?sessionId=s-rich'));
    expect(res.status).toBe(200);
    expect(cookieSpy).toHaveBeenCalledWith(200);
    const data = await res.json();
    expect(data.session).toMatchObject({
      id: 's-rich',
      title: 'Agent Session',
      mode: 'battle',
      modelId: 'auto',
      repo: 'celiaelazamey-arch/celasay',
      branch: 'main',
    });
    expect(data.session.messages[0]).toMatchObject({
      id: '',
      role: 'assistant',
      thinking: 'reason',
      thinkingDurationMs: 420,
      battleVote: 'tie',
    });
    expect(data.session.messages[1].thinking).toBeUndefined();
    expect(data.session.messages[1].thinkingDurationMs).toBeUndefined();
    expect(data.session.messages[1].toolCalls).toBeUndefined();
    expect(data.session.messages[1].battleVote).toBeUndefined();
    expect(data.session.files).toHaveLength(1);
    expect(data.session.files[0]).toMatchObject({ path: 'notes.md', content: '', language: 'markdown' });

    // Non-array messages/files + direct mode without applyCookies callback
    mockAuthed(false);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json([{ id: 's-direct', mode: 'direct' }]))
        .mockResolvedValueOnce(Response.json({ bad: true }))
        .mockResolvedValueOnce(Response.json({ bad: true }))
    );
    const rDirect = await GET(new NextRequest('http://localhost/api/supabase?sessionId=s-direct'));
    expect(rDirect.status).toBe(200);
    expect(await rDirect.json()).toMatchObject({
      session: { id: 's-direct', mode: 'direct', messages: [], files: [] },
    });
  });
});

describe('Supabase gateway POST validation, sanitization, and RPC error branches', () => {
  it('returns 503 when unconfigured and 400 on invalid JSON, session, ownerToken, or idempotencyKey', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    mockAuthed();
    const r503 = await POST(
      new NextRequest('http://localhost/api/supabase', { method: 'POST', body: '{}' })
    );
    expect(r503.status).toBe(503);

    setup();
    const rBadJson = await POST(
      new NextRequest('http://localhost/api/supabase', { method: 'POST', body: '{bad' })
    );
    expect(rBadJson.status).toBe(400);
    expect(await rBadJson.json()).toEqual({ ok: false, error: 'invalid-json' });

    for (const payload of [{}, { session: null }, { session: { id: '   ' } }]) {
      const r = await POST(
        new NextRequest('http://localhost/api/supabase', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      );
      expect(r.status).toBe(400);
      expect((await r.json()).error).toBe('Missing session payload');
    }

    for (const badToken of ['', 'short', 'x'.repeat(129)]) {
      const r = await POST(
        new NextRequest('http://localhost/api/supabase', {
          method: 'POST',
          body: JSON.stringify({ session: { id: 's1' }, ownerToken: badToken }),
        })
      );
      expect(r.status).toBe(400);
      expect((await r.json()).error).toBe('invalid-owner-token');
    }

    for (const badKey of [123, 'short', 'has space!', 'k'.repeat(129)]) {
      const r = await POST(
        new NextRequest('http://localhost/api/supabase', {
          method: 'POST',
          body: JSON.stringify({
            action: 'claim',
            session: { id: 's1' },
            ownerToken: owner,
            idempotencyKey: badKey,
          }),
        })
      );
      expect(r.status).toBe(400);
      expect((await r.json()).error).toBe('invalid-idempotency-key');
    }
  });

  it('enforces 60/min per-user write rate limit with Retry-After', async () => {
    setup();
    mockAuthed();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true })));
    for (let i = 0; i < 60; i++) {
      const ok = await POST(
        new NextRequest('http://localhost/api/supabase', {
          method: 'POST',
          body: JSON.stringify({ session: { id: 's1' }, ownerToken: owner }),
        })
      );
      expect(ok.status).toBe(200);
    }
    const limited = await POST(
      new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        body: JSON.stringify({ session: { id: 's1' }, ownerToken: owner }),
      })
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('sanitizes files & messages, sets p_prune when > 50 messages, ignores sync idempotencyKey, and maps RPC responses', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `${url}/`);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_2027_key');
    const { cookieSpy } = mockAuthed();

    const manyMessages = Array.from({ length: 52 }, (_, i) => ({
      id: `m-${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `msg-${i}`,
      thinking: i === 51 ? 'deep' : 42,
      thinkingDurationMs: i === 51 ? 250 : i === 50 ? -5 : 1.5,
      toolCalls: i === 51 ? [{ id: 'tc1' }] : 'invalid',
      battleCandidates: i === 51 ? [{ slot: 'A' }] : undefined,
      battleVote: i === 51 ? 'A' : i === 50 ? 'B' : 'nope',
    }));

    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const okRes = await POST(
      new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        body: JSON.stringify({
          action: 'sync',
          idempotencyKey: 'ignored-on-sync-key',
          ownerToken: owner,
          session: {
            id: 's-full',
            title: 'Full',
            mode: 'direct',
            modelId: 'gpt-6-luna',
            repo: 'org/repo',
            branch: 'feat',
            files: [
              null,
              { path: '../bad.js', content: 'x' },
              { path: 'app.ts', content: 'export const x = 1;' },
            ],
            messages: [
              { id: 'drop-sys', role: 'system', content: 'no' },
              ...manyMessages,
            ],
          },
        }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('x-test-cookie')).toBe('refreshed');
    expect(cookieSpy).toHaveBeenCalledWith(200);

    const [rpcUrl, rpcInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(rpcUrl).toBe(`${url}/rest/v1/rpc/sync_owned_session`);
    expect((rpcInit.headers as Record<string, string>).Authorization).toBeUndefined();
    const rpcBody = JSON.parse(String(rpcInit.body));
    expect(rpcBody.p_action).toBe('sync');
    expect(rpcBody.p_idempotency_key).toBeUndefined();
    expect(rpcBody.p_prune).toBe(true);
    expect(rpcBody.p_files).toEqual([
      { path: 'app.ts', language: 'typescript', content: 'export const x = 1;' },
    ]);
    expect(rpcBody.p_messages).toHaveLength(50);
    expect(rpcBody.p_messages[49]).toMatchObject({
      id: 'm-51',
      thinking: 'deep',
      thinking_duration_ms: 250,
      battle_vote: 'A',
      position: 49,
    });
    expect(rpcBody.p_messages[48].thinking_duration_ms).toBeNull();
    expect(rpcBody.p_messages[48].battle_vote).toBe('B');
    expect(rpcBody.p_messages[47].battle_vote).toBeNull();

    // Claim with valid idempotencyKey + not-found (404), invalid RPC result (502), network throw (502)
    const claimMock = vi.fn().mockResolvedValueOnce(Response.json({ error: 'not-found' }));
    vi.stubGlobal('fetch', claimMock);
    const r404 = await POST(
      new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        body: JSON.stringify({
          action: 'claim',
          idempotencyKey: 'claim-key-12345678',
          ownerToken: owner,
          session: { id: 's-missing', mode: 'battle' },
        }),
      })
    );
    expect(r404.status).toBe(404);
    expect(JSON.parse(String((claimMock.mock.calls[0][1] as RequestInit).body)).p_idempotency_key).toBe(
      'claim-key-12345678'
    );

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ok: false })));
    const rInvalid = await POST(
      new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        body: JSON.stringify({
          action: 'claim',
          idempotencyKey: null,
          ownerToken: owner,
          session: { id: 's-inv' },
        }),
      })
    );
    expect(rInvalid.status).toBe(502);
    expect(await rInvalid.json()).toEqual({ ok: false, error: 'supabase-invalid-response' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')));
    const rNet = await POST(
      new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        body: JSON.stringify({ ownerToken: owner, session: { id: 's-net' } }),
      })
    );
    expect(rNet.status).toBe(502);
    expect(await rNet.json()).toEqual({ ok: false, error: 'supabase-unreachable' });
  });
});
