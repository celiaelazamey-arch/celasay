import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoundedJsonBodyResult, ReadJsonBodyOptions } from '@/lib/bodyGuard';
import { AUTH_MAX_BODY_BYTES, readJsonBodyWithLimit } from '@/lib/bodyGuard';
import { resetRateLimits } from '@/lib/rateLimit';
import * as supabaseServerAuth from '@/lib/supabaseServerAuth';
import { GET, POST } from '@/app/api/admin/entitlements/route';
import {
  TEST_ACCESS_TOKEN,
  TEST_USER,
  stubFetchWithAuth,
  stubSupabaseAuth,
} from './helpers/authStub';

/**
 * Phase 1 — `/api/admin/entitlements` route boundary tests.
 *
 * Two lanes, kept explicit:
 *  1. `401 / 403 / 503 / 409 / P0001 ...` matrix with mocked `fetch` transport (simulation, no live network).
 *  2. PGlite-backed integration bridge: the REAL route handlers run `requireUser` (via authStub) +
 *     `isAdminUser` + CSRF + rate limit + body guards, then `src/lib/accountEntitlements.ts` fetches
 *     PostgREST-shaped requests which this test executes against REAL PostgreSQL SQL in PGlite
 *     (`set local role service_role` calling `admin_set_account_entitlement` and reading the table).
 *     Only `/auth/v1/user` and the HTTP transport envelope are simulated; SQL, locks, RLS and errors
 *     (`P0001`, `23503`) come from the real migration chain on PGlite. No production DB is touched.
 */

type BodyReaderFn = (
  req: Request,
  maxBytes?: number,
  options?: ReadJsonBodyOptions
) => Promise<BoundedJsonBodyResult>;

const readerState = vi.hoisted(() => ({ realImpl: undefined as unknown as BodyReaderFn }));

vi.mock('@/lib/bodyGuard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/bodyGuard')>();
  readerState.realImpl = actual.readJsonBodyWithLimit;
  return { ...actual, readJsonBodyWithLimit: vi.fn(actual.readJsonBodyWithLimit) };
});

const SUPABASE_TEST_URL = 'https://test-project.supabase.co';
const ADMIN_ID = TEST_USER.id; // 11111111-1111-4111-8111-111111111111
const OTHER_ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const TARGET_ID = '33333333-3333-4333-8333-333333333333';
const TARGET_2_ID = '44444444-4444-4444-8444-444444444444';
const NO_AUTH_USER_ID = '55555555-6666-4777-8888-999999999999';

const SAMPLE_ENTITLEMENT = {
  user_id: TARGET_ID,
  plan: 'pro',
  status: 'active',
  version: 1,
  updated_by: ADMIN_ID,
  reason: null,
  created_at: '2026-12-21T12:00:00.000Z',
  updated_at: '2026-12-21T12:00:00.000Z',
};

function getReq(
  query: Record<string, string> | string = { userId: TARGET_ID },
  headers: Record<string, string> = { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` }
): NextRequest {
  const qs = typeof query === 'string' ? query : new URLSearchParams(query).toString();
  const suffix = qs ? `?${qs}` : '';
  return new NextRequest(`http://localhost/api/admin/entitlements${suffix}`, {
    method: 'GET',
    headers,
  });
}

function postReq(
  body: unknown,
  options: { headers?: Record<string, string>; rawBody?: string } = {}
): NextRequest {
  const raw = options.rawBody !== undefined ? options.rawBody : JSON.stringify(body);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
    'Content-Type': 'application/json',
    ...(options.headers ?? {}),
  };
  return new NextRequest('http://localhost/api/admin/entitlements', {
    method: 'POST',
    headers,
    body: raw,
  });
}

function validSetBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userId: TARGET_ID,
    plan: 'pro',
    status: 'active',
    expectedVersion: 0,
    reason: 'phase-1 test',
    ...overrides,
  };
}

function expectNoRestCalls(fetchMock: ReturnType<typeof vi.fn>) {
  const restCalls = fetchMock.mock.calls.filter(([input]) => String(input).includes('/rest/v1/'));
  expect(restCalls).toEqual([]);
}

function stubDefaultEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_TEST_URL);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  vi.stubEnv('ADMIN_USER_IDS', ADMIN_ID);
  vi.stubEnv('CELASAY_PROVISIONING', '');
}

beforeEach(() => {
  resetRateLimits();
  vi.mocked(readJsonBodyWithLimit).mockReset();
  vi.mocked(readJsonBodyWithLimit).mockImplementation(readerState.realImpl);
  stubDefaultEnv();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetRateLimits();
});

describe('/api/admin/entitlements — authentication (401) and identity guards', () => {
  it('returns 401 for GET and POST without credentials and never touches PostgREST', async () => {
    const fetchMock = stubSupabaseAuth('valid');
    const getRes = await GET(getReq({ userId: TARGET_ID }, {}));
    expect(getRes.status).toBe(401);
    expect(getRes.headers.get('cache-control')).toContain('no-store');

    const postOnlyCookieHeader: Record<string, string> = { Origin: 'http://localhost' };
    const postRes = await POST(
      new NextRequest('http://localhost/api/admin/entitlements', {
        method: 'POST',
        headers: postOnlyCookieHeader,
        body: JSON.stringify(validSetBody()),
      })
    );
    expect(postRes.status).toBe(401);
    expect(postRes.headers.get('cache-control')).toContain('no-store');
    expectNoRestCalls(fetchMock);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes through requireUser 401 on rejected bearer tokens', async () => {
    stubSupabaseAuth('rejected');
    expect((await GET(getReq())).status).toBe(401);
    expect((await POST(postReq(validSetBody()))).status).toBe(401);
  });

  it('passes through requireUser 503 when Supabase Auth is unavailable', async () => {
    stubSupabaseAuth('server-error');
    const res = await GET(getReq());
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect((await res.json()).error).toBe('auth-unavailable');
  });

  it('passes through requireUser 409 account-changed when x-expected-user disagrees', async () => {
    const fetchMock = stubSupabaseAuth('valid');
    const res = await GET(getReq({ userId: TARGET_ID }, {
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      'x-expected-user': OTHER_ADMIN_ID,
    }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('account-changed');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expectNoRestCalls(fetchMock);
  });
});

describe('/api/admin/entitlements — admin authorization (403) and CSRF boundaries', () => {
  it.each([
    ['different admin list', OTHER_ADMIN_ID],
    ['empty string list', ''],
    ['whitespace and commas only', ' ,  , '],
  ])('returns 403 forbidden for non-admin users on GET and POST (ADMIN_USER_IDS=%s)', async (_label, envValue) => {
    vi.stubEnv('ADMIN_USER_IDS', envValue);
    const fetchMock = stubFetchWithAuth(async () => Response.json([]));
    const getRes = await GET(getReq());
    expect(getRes.status).toBe(403);
    expect(await getRes.json()).toEqual({ ok: false, error: 'forbidden' });
    expect(getRes.headers.get('cache-control')).toContain('no-store');

    const postRes = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(postRes.status).toBe(403);
    expect(await postRes.json()).toEqual({ ok: false, error: 'forbidden' });
    expect(postRes.headers.get('cache-control')).toContain('no-store');
    expectNoRestCalls(fetchMock);
  });

  it('returns 403 forbidden when ADMIN_USER_IDS is completely undefined', async () => {
    delete process.env.ADMIN_USER_IDS;
    stubFetchWithAuth(async () => Response.json([]));
    expect((await GET(getReq())).status).toBe(403);
    expect((await POST(postReq(validSetBody()))).status).toBe(403);
  });

  it('parses ADMIN_USER_IDS tolerantly (spaces and empty entries filtered)', async () => {
    vi.stubEnv('ADMIN_USER_IDS', ` , ${ADMIN_ID} , ${OTHER_ADMIN_ID},`);
    installUpstreamOk();
    const res = await GET(getReq());
    expect(res.status).toBe(200);
  });

  it('rejects cross-site admin mutations with 403 CSRF codes before any database write', async () => {
    const fetchMock = stubFetchWithAuth(async () => Response.json(SAMPLE_ENTITLEMENT));
    const cookie = `sb-example-auth-token=${TEST_ACCESS_TOKEN}`;

    const foreignOrigin = await POST(
      postReq(validSetBody(), {
        headers: {
          Cookie: cookie,
          Origin: 'https://evil.example',
        },
      })
    );
    expect(foreignOrigin.status).toBe(403);
    expect((await foreignOrigin.json()).error).toBe('csrf-origin-mismatch');

    const nullOrigin = await POST(
      postReq(validSetBody(), {
        headers: {
          Cookie: cookie,
          Origin: 'null',
        },
      })
    );
    expect(nullOrigin.status).toBe(403);
    expect((await nullOrigin.json()).error).toBe('csrf-origin-forbidden');

    const missingOriginWithCookie = await POST(
      postReq(validSetBody(), {
        headers: { Cookie: cookie },
      })
    );
    expect(missingOriginWithCookie.status).toBe(403);
    expect((await missingOriginWithCookie.json()).error).toBe('csrf-origin-required');

    const foreignReferer = await POST(
      postReq(validSetBody(), {
        headers: { Referer: 'https://evil.example/submit' },
      })
    );
    expect(foreignReferer.status).toBe(403);
    expect((await foreignReferer.json()).error).toBe('csrf-origin-mismatch');
    expectNoRestCalls(fetchMock);
  });

  it('allows bearer-only admin clients without Origin and cookie clients with matching Referer', async () => {
    const fetchMock = stubFetchWithAuth(async (url) => {
      if (url.includes('/rest/v1/rpc/admin_set_account_entitlement')) {
        return Response.json({ ...SAMPLE_ENTITLEMENT, version: 1 });
      }
      throw new Error(`unexpected url ${url}`);
    });

    // Bearer-only with neither Origin nor Referer (programmatic API caller).
    const bearerOnly = await POST(postReq(validSetBody()));
    expect(bearerOnly.status).toBe(200);
    expect(bearerOnly.headers.get('cache-control')).toContain('no-store');

    // Referer-only with matching origin.
    const refererOk = await POST(
      postReq(validSetBody(), {
        headers: { Referer: 'http://localhost/admin/entitlements' },
      })
    );
    expect(refererOk.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
  });
});

describe('/api/admin/entitlements — rate limiting (429)', () => {
  it('rejects GET request 61 with 429, Retry-After and no-store', async () => {
    const fetchMock = installUpstreamOk();
    for (let i = 0; i < 60; i++) {
      const res = await GET(getReq());
      expect(res.status).toBe(200);
    }
    fetchMock.mockClear();
    const denied = await GET(getReq());
    expect(denied.status).toBe(429);
    expect((await denied.json()).error).toBe('rate-limited');
    expect(Number(denied.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(denied.headers.get('cache-control')).toContain('no-store');
    expectNoRestCalls(fetchMock);
  });

  it('rejects POST request 31 with 429 and Retry-After', async () => {
    installUpstreamOk();
    for (let i = 0; i < 30; i++) {
      const res = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
      expect(res.status).toBe(200);
    }
    const denied = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(denied.status).toBe(429);
    expect(denied.headers.get('retry-after')).toBeTruthy();
  });
});

describe('/api/admin/entitlements — input and body limits (400, 408, 413)', () => {
  it('returns 400 invalid-user-id on GET with missing or malformed userId', async () => {
    const fetchMock = installUpstreamOk();
    for (const query of ['', 'userId=not-a-uuid', 'userId=123', 'userId=' + TARGET_ID + '-extra']) {
      const res = await GET(getReq(query));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid-user-id');
    }
    expectNoRestCalls(fetchMock);
  });

  it('returns 400 invalid-content-length for malformed Content-Length', async () => {
    const fetchMock = installUpstreamOk();
    const res = await POST(
      postReq(validSetBody(), { headers: { Origin: 'http://localhost', 'Content-Length': 'abc' } })
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expectNoRestCalls(fetchMock);
  });

  it('returns 413 when declared or actual body exceeds AUTH_MAX_BODY_BYTES', async () => {
    const fetchMock = installUpstreamOk();
    const tooLongHeader = await POST(
      postReq(validSetBody(), {
        headers: { Origin: 'http://localhost', 'Content-Length': String(AUTH_MAX_BODY_BYTES + 1) },
      })
    );
    expect(tooLongHeader.status).toBe(413);

    // No Content-Length header -> readJsonBodyWithLimit streaming cap still enforces 413.
    const bigRaw = 'a'.repeat(AUTH_MAX_BODY_BYTES + 64);
    const tooLongStream = await POST(
      postReq(null, { rawBody: bigRaw, headers: { Origin: 'http://localhost' } })
    );
    expect(tooLongStream.status).toBe(413);
    expect(tooLongStream.headers.get('cache-control')).toContain('no-store');
    expectNoRestCalls(fetchMock);
  });

  it('returns 400 invalid-json on malformed JSON bodies', async () => {
    const fetchMock = installUpstreamOk();
    const res = await POST(
      postReq(null, { rawBody: '{"userId": broken', headers: { Origin: 'http://localhost' } })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid-json');
    expectNoRestCalls(fetchMock);
  });

  it('returns 408 request-body-timeout when the bounded body reader times out', async () => {
    installUpstreamOk();
    vi.mocked(readJsonBodyWithLimit).mockResolvedValueOnce({
      ok: false,
      reason: 'timeout',
      maxBytes: AUTH_MAX_BODY_BYTES,
    });
    const res = await POST(
      postReq(validSetBody(), { headers: { Origin: 'http://localhost' } })
    );
    expect(res.status).toBe(408);
    expect((await res.json()).error).toBe('request-body-timeout');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('returns 400 invalid-entitlement-input on invalid field values without calling PostgREST', async () => {
    const fetchMock = installUpstreamOk();
    const invalidBodies: unknown[] = [
      [],
      null,
      validSetBody({ userId: 'bad' }),
      validSetBody({ plan: 'platinum' }),
      validSetBody({ status: 'banned' }),
      validSetBody({ expectedVersion: -1 }),
      validSetBody({ expectedVersion: 1.2 }),
      validSetBody({ reason: 'x'.repeat(501) }),
    ];
    for (const body of invalidBodies) {
      const res = await POST(postReq(body, { headers: { Origin: 'http://localhost' } }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid-entitlement-input');
    }
    expectNoRestCalls(fetchMock);
  });
});

/** Install a stubbed fetch returning a happy RPC response and count requests. */
function installUpstreamOk(entitlement: Record<string, unknown> = SAMPLE_ENTITLEMENT) {
  return stubFetchWithAuth(async (url) => {
    if (url.includes('/rest/v1/rpc/admin_set_account_entitlement')) {
      return Response.json(entitlement);
    }
    if (url.includes('/rest/v1/account_entitlements')) {
      return Response.json([entitlement]);
    }
    throw new Error(`unexpected non-rest fetch in route test: ${url}`);
  });
}

describe('/api/admin/entitlements — resilience matrix (503, 409, P0001, 23505, 404, 200)', () => {
  it('returns 503 entitlements-not-configured when service key env is missing (no PostgREST call)', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installUpstreamOk();
    const g = await GET(getReq());
    const p = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(g.status).toBe(503);
    expect((await g.json()).error).toBe('entitlements-not-configured');
    expect(g.headers.get('cache-control')).toContain('no-store');
    expect(p.status).toBe(503);
    expect((await p.json()).error).toBe('entitlements-not-configured');
    expectNoRestCalls(fetchMock);
  });

  it('GET returns 404 entitlement-not-found on empty row array and 200 with valid row', async () => {
    const fetchMock = stubFetchWithAuth(async () => Response.json([]));
    const missing = await GET(getReq());
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe('entitlement-not-found');
    expect(missing.headers.get('cache-control')).toContain('no-store');

    vi.unstubAllGlobals();
    installUpstreamOk();
    const found = await GET(getReq());
    expect(found.status).toBe(200);
    expect((await found.json())).toEqual({ ok: true, entitlement: SAMPLE_ENTITLEMENT });
    expect(fetchMock).toBeTruthy();
  });

  it('GET maps missing table (HTTP 404 PGRST205), 5xx, and fetch throw to 503 entitlements-unavailable', async () => {
    for (const responder of [
      async () => Response.json({ code: 'PGRST205', message: 'Could not find the table' }, { status: 404 }),
      async () => Response.json({ code: '42P01' }, { status: 404 }),
      async () => new Response('upstream down', { status: 503 }),
      async () => Response.json({ unexpected: true }, { status: 200 }),
      async () => {
        throw new TypeError('network down');
      },
    ]) {
      stubFetchWithAuth(async (url) => {
        if (url.includes('/rest/v1/account_entitlements')) return responder();
        throw new Error('unexpected');
      });
      const res = await GET(getReq());
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe('entitlements-unavailable');
      expect(res.headers.get('cache-control')).toContain('no-store');
      vi.unstubAllGlobals();
      stubDefaultEnv();
    }
  });

  it('POST maps P0001 (wrapped in HTTP 400) to 409 entitlement-version-conflict and never leaks upstream details', async () => {
    stubFetchWithAuth(async () =>
      Response.json(
        { code: 'P0001', message: 'entitlement-version-conflict', detail: 'internal key detail' },
        { status: 400 }
      )
    );
    const res = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toEqual({ ok: false, error: 'entitlement-version-conflict' });
    expect(JSON.stringify(body)).not.toContain('internal key detail');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('POST maps 23505 to 409 entitlement-unique-conflict and 23503 to 404 entitlement-user-not-found', async () => {
    stubFetchWithAuth(async () =>
      Response.json({ code: '23505' }, { status: 409 })
    );
    const unique = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(unique.status).toBe(409);
    expect((await unique.json()).error).toBe('entitlement-unique-conflict');

    stubFetchWithAuth(async () => Response.json({ code: '23503' }, { status: 409 }));
    const missingUser = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(missingUser.status).toBe(404);
    expect((await missingUser.json()).error).toBe('entitlement-user-not-found');
  });

  it('POST maps upstream invalid-input (22023), missing function (PGRST202), and network throw to 400 or 503', async () => {
    stubFetchWithAuth(async () => Response.json({ code: '22023' }, { status: 400 }));
    expect((await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }))).status).toBe(400);

    stubFetchWithAuth(async () => Response.json({ code: 'PGRST202' }, { status: 404 }));
    const missingFn = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(missingFn.status).toBe(503);
    expect((await missingFn.json()).error).toBe('entitlements-unavailable');

    stubFetchWithAuth(async () => {
      throw new TypeError('connection reset');
    });
    const netDown = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(netDown.status).toBe(503);

    stubFetchWithAuth(async () => Response.json({ bogus: true }, { status: 200 }));
    expect((await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }))).status).toBe(503);
  });

  it('POST returns 200 and sends verified auth.user.id as p_actor_id (ignoring spoofed actorId in body)', async () => {
    let seenBody: Record<string, unknown> | null = null;
    stubFetchWithAuth(async (url, init) => {
      expect(url).toContain('/rest/v1/rpc/admin_set_account_entitlement');
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({ ...SAMPLE_ENTITLEMENT, version: 1 });
    });
    const res = await POST(
      postReq(validSetBody({ actorId: OTHER_ADMIN_ID, version: 999 }), {
        headers: { Origin: 'http://localhost' },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(seenBody).not.toBeNull();
    expect(seenBody!['p_actor_id']).toBe(ADMIN_ID);
    expect(seenBody!['p_user_id']).toBe(TARGET_ID);
    expect(seenBody!['version']).toBeUndefined();
  });
});

describe('/api/admin/entitlements — cookie session applyCookies wiring', () => {
  it('applies SSR session cookies on a cookie-authenticated admin GET', async () => {
    let applied = 0;
    function applyCookies<T extends Response>(res: T): T {
      applied += 1;
      res.headers.set('x-test-cookie-applied', 'yes');
      return res;
    }
    const spy = vi
      .spyOn(supabaseServerAuth, 'createSupabaseRouteClient')
      .mockReturnValue({
        supabase: {
          auth: {
            getUser: async () => ({
              data: { user: { id: ADMIN_ID, email: 'owner@example.com', factors: [] } },
              error: null,
            }),
          },
        } as unknown as ReturnType<typeof supabaseServerAuth.createSupabaseRouteClient>['supabase'],
        applyCookies,
        pendingCookies: [],
      });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/rest/v1/account_entitlements')) return Response.json([SAMPLE_ENTITLEMENT]);
        throw new Error(`unexpected fetch: ${url}`);
      })
    );

    const res = await GET(
      getReq({ userId: TARGET_ID }, { Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}` })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-test-cookie-applied')).toBe('yes');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(applied).toBeGreaterThan(0);
    spy.mockRestore();
  });
});

describe('/api/admin/entitlements — cookie-session applyCookies on all failure exits', () => {
  let cookieIpSeq = 0;
  function applyCookies<T extends Response>(res: T): T {
    res.headers.set('set-cookie', 'sb-example-auth-token=refreshed; Path=/; HttpOnly');
    return res;
  }

  function withCookieUser(userId: string) {
    vi.spyOn(supabaseServerAuth, 'createSupabaseRouteClient').mockReturnValue({
      supabase: {
        auth: {
          getUser: async () => ({
            data: { user: { id: userId, email: 'owner@example.com' } },
            error: null,
          }),
        },
      } as unknown as ReturnType<typeof supabaseServerAuth.createSupabaseRouteClient>['supabase'],
      applyCookies,
      pendingCookies: [],
    });
  }

  function cookieReq(method: 'GET' | 'POST', body?: unknown, extra: Record<string, string> = {}): NextRequest {
    cookieIpSeq += 1;
    const isGet = method === 'GET';
    const qs = isGet ? (typeof body === 'string' ? body : `userId=${TARGET_ID}`) : '';
    return new NextRequest(`http://localhost/api/admin/entitlements${qs ? `?${qs}` : ''}`, {
      method,
      headers: {
        Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`,
        Origin: 'http://localhost',
        'Content-Type': 'application/json',
        'x-forwarded-for': `10.205.${Math.floor(cookieIpSeq / 250)}.${(cookieIpSeq % 250) + 1}`,
        ...extra,
      },
      ...(isGet ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  }

  it('wraps non-admin GET 403 and POST 403 with applyCookies', async () => {
    withCookieUser(OTHER_ADMIN_ID);
    const g = await GET(cookieReq('GET'));
    expect(g.status).toBe(403);
    expect(g.headers.get('set-cookie')).toContain('refreshed');

    const p = await POST(cookieReq('POST', validSetBody()));
    expect(p.status).toBe(403);
    expect(p.headers.get('set-cookie')).toContain('refreshed');
  });

  it('wraps GET 429, 400 invalid-user-id and 503 failure with applyCookies', async () => {
    withCookieUser(ADMIN_ID);
    installUpstreamOk();

    for (let i = 0; i < 60; i++) expect((await GET(cookieReq('GET'))).status).toBe(200);
    const limited = await GET(cookieReq('GET'));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('set-cookie')).toContain('refreshed');

    resetRateLimits();
    const badId = await GET(cookieReq('GET', 'userId=bad'));
    expect(badId.status).toBe(400);
    expect(badId.headers.get('set-cookie')).toContain('refreshed');

    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const unconfigured = await GET(cookieReq('GET'));
    expect(unconfigured.status).toBe(503);
    expect(unconfigured.headers.get('set-cookie')).toContain('refreshed');
  });

  it('wraps POST CSRF, 429, 413, 408, invalid-json and invalid-entitlement-input with applyCookies', async () => {
    withCookieUser(ADMIN_ID);
    installUpstreamOk();

    const csrfDenied = await POST(cookieReq('POST', validSetBody(), { Origin: 'https://evil.example' }));
    expect(csrfDenied.status).toBe(403);
    expect(csrfDenied.headers.get('set-cookie')).toContain('refreshed');

    resetRateLimits();
    for (let i = 0; i < 30; i++) expect((await POST(cookieReq('POST', validSetBody()))).status).toBe(200);
    const limited = await POST(cookieReq('POST', validSetBody()));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('set-cookie')).toContain('refreshed');

    resetRateLimits();
    const size413 = await POST(cookieReq('POST', validSetBody(), { 'Content-Length': String(AUTH_MAX_BODY_BYTES + 1) }));
    expect(size413.status).toBe(413);
    expect(size413.headers.get('set-cookie')).toContain('refreshed');

    resetRateLimits();
    vi.mocked(readJsonBodyWithLimit).mockResolvedValueOnce({
      ok: false,
      reason: 'timeout',
      maxBytes: AUTH_MAX_BODY_BYTES,
    });
    const timeout408 = await POST(cookieReq('POST', validSetBody()));
    expect(timeout408.status).toBe(408);
    expect(timeout408.headers.get('set-cookie')).toContain('refreshed');

    resetRateLimits();
    const invalidJson = await POST(cookieReq('POST', '{broken'));
    expect(invalidJson.status).toBe(400);
    expect(invalidJson.headers.get('set-cookie')).toContain('refreshed');

    resetRateLimits();
    const invalidFields = await POST(cookieReq('POST', validSetBody({ expectedVersion: -5 })));
    expect(invalidFields.status).toBe(400);
    expect(invalidFields.headers.get('set-cookie')).toContain('refreshed');
  });
});

/**
 * Lane 2 — real PostgreSQL SQL in PGlite behind the real route handlers.
 */
describe('PGlite-backed integration — route handlers calling real SQL RPC and locked concurrency', () => {
  let pglite: PGlite;
  let restRequests: string[] = [];

  const BRIDGE_MIGRATIONS_DIR = resolve(__dirname, '../supabase/migrations');

  async function bridgeOtherwise(url: string, init?: RequestInit): Promise<Response> {
    restRequests.push(url);
    const apikey = new Headers(init?.headers).get('apikey');
    if (apikey !== 'test-service-role-key') {
      return Response.json({ code: '42501', message: 'permission denied' }, { status: 401 });
    }

    const u = new URL(url);
    if (u.pathname === '/rest/v1/rpc/admin_set_account_entitlement' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      try {
        const result = await pglite.transaction(async (tx) => {
          await tx.exec('set local role service_role');
          return tx.query(
            'select public.admin_set_account_entitlement($1::uuid, $2, $3, $4::bigint, $5::uuid, $6) as row',
            [
              body.p_user_id ?? null,
              body.p_plan ?? null,
              body.p_status ?? null,
              body.p_expected_version ?? null,
              body.p_actor_id ?? null,
              body.p_reason ?? null,
            ]
          );
        });
        return Response.json((result.rows[0] as { row: unknown }).row, { status: 200 });
      } catch (err) {
        const pgErr = err as { code?: string; message?: string };
        const code = pgErr.code ?? 'XX000';
        // PostgREST SQLSTATE -> HTTP mapping (P0001/22023 -> 400; 23505/23503 -> 409); callers map by `code`.
        const status = code === '23505' || code === '23503' ? 409 : 400;
        return Response.json(
          { code, message: String(pgErr.message ?? 'database error').split('\n')[0] },
          { status }
        );
      }
    }

    if (u.pathname === '/rest/v1/account_entitlements' && (init?.method ?? 'GET') === 'GET') {
      const filter = u.searchParams.get('user_id') ?? '';
      const userId = filter.startsWith('eq.') ? filter.slice(3) : '';
      const result = await pglite.transaction(async (tx) => {
        await tx.exec('set local role service_role');
        return tx.query(
          'select user_id, plan, status, version, updated_by, reason, created_at, updated_at from public.account_entitlements where user_id = $1::uuid limit 1',
          [userId]
        );
      });
      return Response.json(result.rows, { status: 200 });
    }

    return Response.json({ code: 'PGRST404' }, { status: 404 });
  }

  beforeAll(async () => {
    pglite = new PGlite();
    await pglite.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key, email text);
      create or replace function auth.uid() returns uuid
        language sql stable as $$ select null::uuid $$;
      create or replace function auth.role() returns text
        language sql stable as $$ select 'service_role'::text $$;
      grant usage on schema public to anon, authenticated, service_role;
    `);
    for (const file of readdirSync(BRIDGE_MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
      await pglite.exec(readFileSync(resolve(BRIDGE_MIGRATIONS_DIR, file), 'utf8'));
    }
    for (const id of [TARGET_ID, TARGET_2_ID, ADMIN_ID]) {
      await pglite.query('insert into auth.users(id) values ($1) on conflict do nothing', [id]);
    }
  }, 120_000);

  beforeEach(async () => {
    await pglite.query('delete from public.account_entitlements');
    restRequests = [];
    stubFetchWithAuth((url, init) => bridgeOtherwise(url, init), 'valid');
  });

  afterAll(async () => {
    await pglite?.close();
  });

  async function getFresh(userId: string) {
    const res = await GET(getReq({ userId }));
    const body = await res.json();
    return { status: res.status, body };
  }

  async function setRow(body: Record<string, unknown>) {
    const res = await POST(postReq(body, { headers: { Origin: 'http://localhost' } }));
    const json = await res.json();
    return { status: res.status, body: json };
  }

  it('unauthenticated (401) and non-admin (403) requests never reach PostgreSQL', async () => {
    const unauth = await POST(
      new NextRequest('http://localhost/api/admin/entitlements', {
        method: 'POST',
        headers: { Origin: 'http://localhost' },
        body: JSON.stringify(validSetBody()),
      })
    );
    expect(unauth.status).toBe(401);

    vi.stubEnv('ADMIN_USER_IDS', OTHER_ADMIN_ID);
    const nonAdminGet = await GET(getReq({ userId: TARGET_ID }));
    const nonAdminPost = await POST(postReq(validSetBody(), { headers: { Origin: 'http://localhost' } }));
    expect(nonAdminGet.status).toBe(403);
    expect(nonAdminPost.status).toBe(403);
    expect(restRequests).toEqual([]);
  });

  it('full lifecycle through route -> lib -> real SQL RPC as service_role (404 -> 200 insert -> GET -> P0001 409)', async () => {
    const beforeCreate = await getFresh(TARGET_ID);
    expect(beforeCreate.status).toBe(404);
    expect(beforeCreate.body).toEqual({ ok: false, error: 'entitlement-not-found' });
    expect(restRequests.length).toBe(1);

    const created = await setRow(validSetBody({ actorId: NO_AUTH_USER_ID }));
    expect(created.status).toBe(200);
    expect(created.body.ok).toBe(true);
    expect(created.body.entitlement).toMatchObject({
      user_id: TARGET_ID,
      plan: 'pro',
      status: 'active',
      version: 1,
      updated_by: ADMIN_ID,
      reason: 'phase-1 test',
    });

    const afterCreate = await getFresh(TARGET_ID);
    expect(afterCreate.status).toBe(200);
    expect(afterCreate.body.entitlement.version).toBe(1);

    // Replaying create (`expectedVersion: 0`) on an existing row raises real SQLSTATE P0001 -> HTTP 409.
    const replay = await setRow(validSetBody({ plan: 'team', expectedVersion: 0 }));
    expect(replay.status).toBe(409);
    expect(replay.body).toEqual({ ok: false, error: 'entitlement-version-conflict' });

    // Still unchanged in real SQL.
    expect((await getFresh(TARGET_ID)).body.entitlement.plan).toBe('pro');
  });

  it('stale concurrent version writes surface P0001 as 409 and never overwrite newer state', async () => {
    const created = await setRow(validSetBody({ expectedVersion: 0, plan: 'free' }));
    expect(created.status).toBe(200);

    const [readA, readB] = await Promise.all([getFresh(TARGET_ID), getFresh(TARGET_ID)]);
    expect(readA.body.entitlement.version).toBe(1);
    expect(readB.body.entitlement.version).toBe(1);

    const win = await setRow(validSetBody({ expectedVersion: 1, plan: 'team', reason: 'winner' }));
    expect(win.status).toBe(200);
    expect(win.body.entitlement.version).toBe(2);

    const stale = await setRow(validSetBody({ expectedVersion: 1, plan: 'free', status: 'revoked', reason: 'loser' }));
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ ok: false, error: 'entitlement-version-conflict' });

    const afterStale = await getFresh(TARGET_ID);
    expect(afterStale.body.entitlement).toMatchObject({ plan: 'team', status: 'active', version: 2, reason: 'winner' });

    // Retry with freshly read version succeeds and advances version to 3.
    const retry = await setRow(validSetBody({ expectedVersion: afterStale.body.entitlement.version, plan: 'pro' }));
    expect(retry.status).toBe(200);
    expect(retry.body.entitlement.version).toBe(3);
  });

  it('competing updates with the same expectedVersion produce exactly one winner and 409 losers (PGlite lane)', async () => {
    await setRow(validSetBody({ expectedVersion: 0, plan: 'free' }));
    // Four concurrent POST handlers all expecting version 1; PGlite serializes its transactions
    // and the SQL lock + version precondition guarantees only one commits.
    const outcomes = await Promise.all([
      setRow(validSetBody({ expectedVersion: 1, plan: 'pro' })),
      setRow(validSetBody({ expectedVersion: 1, plan: 'team' })),
      setRow(validSetBody({ expectedVersion: 1, status: 'suspended' })),
      setRow(validSetBody({ expectedVersion: 1, status: 'revoked' })),
    ]);
    const winners = outcomes.filter((o) => o.status === 200);
    const losers = outcomes.filter((o) => o.status === 409 && o.body.error === 'entitlement-version-conflict');
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(3);
    expect((await getFresh(TARGET_ID)).body.entitlement.version).toBe(2);
  });

  it('creates independently for two accounts and maps real SQL 23503 to 404 entitlement-user-not-found', async () => {
    const a = await setRow(validSetBody({ userId: TARGET_ID, plan: 'pro', expectedVersion: 0 }));
    const b = await setRow(validSetBody({ userId: TARGET_2_ID, plan: 'team', expectedVersion: 0 }));
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((await getFresh(TARGET_ID)).body.entitlement.plan).toBe('pro');
    expect((await getFresh(TARGET_2_ID)).body.entitlement.plan).toBe('team');

    // NO_AUTH_USER_ID is not in auth.users -> FK raises real SQLSTATE 23503.
    const missingSubject = await setRow(validSetBody({ userId: NO_AUTH_USER_ID, expectedVersion: 0 }));
    expect(missingSubject.status).toBe(404);
    expect(missingSubject.body).toEqual({ ok: false, error: 'entitlement-user-not-found' });
  });
});
