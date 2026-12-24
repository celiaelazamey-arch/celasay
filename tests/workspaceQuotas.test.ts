import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WORKSPACE_QUOTA_HTTP_TIMEOUT_MS,
  consumeWorkspaceQuota,
  getWorkspaceQuota,
  releaseWorkspaceQuota,
  reserveWorkspaceQuota,
  type WorkspaceQuota,
} from '@/lib/workspaceQuotas';

/**
 * Unit tests for src/lib/workspaceQuotas.ts (PostgREST fetch client + contract guards).
 * Transport here is a mocked `fetch` — labeled simulation, not live network calls.
 * Real SQL behavior runs in `tests/workspaceQuotasSql.test.ts` (PGlite).
 */

const URL_BASE = 'https://test-project.supabase.co';
const USER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_USER_ID = '66666666-7777-4888-8999-000000000000';

const VALID_ROW: WorkspaceQuota = {
  user_id: USER_ID,
  quota_limit: 100,
  consumed_units: 25,
  created_at: '2026-12-22T00:00:00.000Z',
  updated_at: '2026-12-22T01:00:00.000Z',
};

function installFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>
) {
  const mock = vi.fn(handler);
  vi.stubGlobal('fetch', mock);
  return mock;
}

function responseWithCode(body: unknown, status = 400): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL_BASE);
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('getWorkspaceQuota', () => {
  it('returns not-configured without calling fetch when service key or URL is missing', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installFetch(() => Response.json([]));
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', '');
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns invalid-input without calling fetch for malformed userId values', async () => {
    const fetchMock = installFetch(() => Response.json([VALID_ROW]));
    for (const bad of ['', '   ', 'not-a-uuid', '11111111-2222-4333-8444-55555555555g']) {
      expect(await getWorkspaceQuota(bad), bad).toEqual({ ok: false, reason: 'invalid-input' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('queries workspace_quotas with service headers, no-store, redirect:error, timeout, and computes remaining_units', async () => {
    const fetchMock = installFetch(async () => Response.json([VALID_ROW]));
    const outcome = await getWorkspaceQuota(`  ${USER_ID.toUpperCase()}  `);
    expect(outcome).toEqual({
      ok: true,
      quota: VALID_ROW,
      remaining_units: 75,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    const parsedUrl = new URL(String(urlArg));
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe(`${URL_BASE}/rest/v1/workspace_quotas`);
    expect(parsedUrl.searchParams.get('select')).toBe(
      'user_id,quota_limit,consumed_units,created_at,updated_at'
    );
    expect(parsedUrl.searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
    expect(parsedUrl.searchParams.get('limit')).toBe('1');
    expect(initArg?.method).toBe('GET');
    expect(initArg?.cache).toBe('no-store');
    expect(initArg?.redirect).toBe('error');
    expect(initArg?.signal).toBeInstanceOf(AbortSignal);
    const headers = initArg?.headers as Record<string, string>;
    expect(headers.apikey).toBe('test-service-role-key');
    expect(headers.Authorization).toBe('Bearer test-service-role-key');
  });

  it('supports opaque sb_ service keys in apikey only and SUPABASE_URL fallback', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', 'https://fallback-ref.supabase.co/');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_test_local_opaque');
    const fetchMock = installFetch(async () => Response.json([VALID_ROW]));

    expect(await getWorkspaceQuota(USER_ID)).toEqual({
      ok: true,
      quota: VALID_ROW,
      remaining_units: 75,
    });
    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    expect(String(urlArg)).toMatch(
      /^https:\/\/fallback-ref\.supabase\.co\/rest\/v1\/workspace_quotas\?/
    );
    const headers = initArg?.headers as Record<string, string>;
    expect(headers.apikey).toBe('sb_test_local_opaque');
    expect(headers).not.toHaveProperty('Authorization');
  });

  it('returns not-found only on HTTP 200 empty array and maps 404 PGRST205 to unavailable', async () => {
    installFetch(async () => Response.json([]));
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'not-found' });

    installFetch(async () =>
      responseWithCode({ code: 'PGRST205', message: 'Could not find the table' }, 404)
    );
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('returns unavailable on non-2xx responses, network/timeout errors, malformed JSON, wrong cardinality, or mismatched user_id', async () => {
    for (const [status, body] of [
      [503, 'Service unavailable'],
      [403, { code: '42501', message: 'permission denied' }],
    ] as const) {
      installFetch(
        async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
      );
      expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
    }

    installFetch(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });

    installFetch(async () => {
      throw new DOMException('signal timed out', 'TimeoutError');
    });
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });

    installFetch(async () => new Response('not json', { status: 200 }));
    expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });

    for (const body of [null, VALID_ROW, [VALID_ROW, VALID_ROW], [{ ...VALID_ROW, user_id: OTHER_USER_ID }]]) {
      installFetch(async () => Response.json(body));
      expect(await getWorkspaceQuota(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
    }
  });
});

describe('consumeWorkspaceQuota', () => {
  it('returns not-configured without calling fetch when service env is missing', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installFetch(() => Response.json(VALID_ROW));
    expect(await consumeWorkspaceQuota({ userId: USER_ID, amount: 5 })).toEqual({
      ok: false,
      reason: 'not-configured',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns invalid-input without calling fetch for bad userId or non-positive/unsafe amounts', async () => {
    const fetchMock = installFetch(() => Response.json(VALID_ROW));
    const badInputs = [
      { userId: 'not-a-uuid', amount: 1 },
      { userId: '', amount: 1 },
      { userId: USER_ID, amount: 0 },
      { userId: USER_ID, amount: -5 },
      { userId: USER_ID, amount: 1.5 },
      { userId: USER_ID, amount: Number.NaN },
      { userId: USER_ID, amount: Number.POSITIVE_INFINITY },
      { userId: USER_ID, amount: Number.MAX_SAFE_INTEGER + 1 },
      { userId: USER_ID, amount: '5' as unknown as number },
    ];
    for (const input of badInputs) {
      expect(await consumeWorkspaceQuota(input), JSON.stringify(input)).toEqual({
        ok: false,
        reason: 'invalid-input',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls consume_workspace_quota with exact { p_user_id, p_amount } params and returns remaining_units', async () => {
    const updated: WorkspaceQuota = { ...VALID_ROW, consumed_units: 40 };
    const fetchMock = installFetch(async () => Response.json(updated));

    const outcome = await consumeWorkspaceQuota({
      userId: `  ${USER_ID.toUpperCase()}  `,
      amount: 15,
    });
    expect(outcome).toEqual({
      ok: true,
      quota: updated,
      remaining_units: 60,
    });

    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    expect(String(urlArg)).toBe(`${URL_BASE}/rest/v1/rpc/consume_workspace_quota`);
    expect(initArg?.method).toBe('POST');
    expect(initArg?.cache).toBe('no-store');
    expect(initArg?.redirect).toBe('error');
    expect(initArg?.signal).toBeInstanceOf(AbortSignal);
    expect(WORKSPACE_QUOTA_HTTP_TIMEOUT_MS).toBeGreaterThan(0);
    expect(JSON.parse(String(initArg?.body))).toEqual({
      p_user_id: USER_ID,
      p_amount: 15,
    });
  });

  it('handles consuming right up to the exact ceiling (remaining_units = 0) and zero-limit rows', async () => {
    const exactCeiling: WorkspaceQuota = { ...VALID_ROW, consumed_units: 100 };
    installFetch(async () => Response.json(exactCeiling));
    expect(await consumeWorkspaceQuota({ userId: USER_ID, amount: 75 })).toEqual({
      ok: true,
      quota: exactCeiling,
      remaining_units: 0,
    });

    const zeroLimit: WorkspaceQuota = { ...VALID_ROW, quota_limit: 0, consumed_units: 0 };
    installFetch(async () => Response.json([zeroLimit]));
    expect(await getWorkspaceQuota(USER_ID)).toEqual({
      ok: true,
      quota: zeroLimit,
      remaining_units: 0,
    });
  });

  it('maps SQLSTATE P0010 to quota-exceeded and P0011 to quota-not-configured regardless of HTTP status envelope', async () => {
    installFetch(async () =>
      responseWithCode({ code: 'P0010', message: 'quota-exceeded' }, 400)
    );
    const exceeded = await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 });
    expect(exceeded).toEqual({ ok: false, reason: 'quota-exceeded' });

    installFetch(async () =>
      responseWithCode({ code: 'P0011', message: 'quota-not-configured' }, 400)
    );
    const missing = await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 });
    expect(missing).toEqual({ ok: false, reason: 'quota-not-configured' });
  });

  it('maps SQLSTATE 22023, 23514, and 22P02 to invalid-input without leaking upstream messages', async () => {
    for (const code of ['22023', '23514', '22P02']) {
      installFetch(async () =>
        responseWithCode({ code, message: 'invalid-quota-amount secret detail' }, 400)
      );
      const outcome = await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 });
      expect(outcome, code).toEqual({ ok: false, reason: 'invalid-input' });
      expect(JSON.stringify(outcome)).not.toContain('secret detail');
    }
  });

  it('maps missing RPC/table, permission errors, overflow 22003, unknown codes, and non-JSON errors to unavailable', async () => {
    const upstreamResponses: Response[] = [
      responseWithCode({ code: '42883', message: 'function consume_workspace_quota does not exist' }, 404),
      responseWithCode({ code: 'PGRST202', message: 'schema cache miss' }, 404),
      responseWithCode({ code: '42P01', message: 'relation does not exist' }, 400),
      responseWithCode({ code: 'PGRST205', message: 'table not found' }, 404),
      responseWithCode({ code: '42501', message: 'permission denied for function' }, 403),
      responseWithCode({ code: '22003', message: 'bigint out of range' }, 400),
      responseWithCode({ code: 'P0010_extra' }, 500),
      responseWithCode({}, 500),
      responseWithCode({ code: 12345 }, 500),
      responseWithCode([{ code: 'P0010' }], 500),
      new Response('gateway timeout', { status: 504 }),
      new Response(null, { status: 502 }),
      new Response(null, { status: 404 }),
    ];
    for (const res of upstreamResponses) {
      installFetch(async () => res);
      const outcome = await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 });
      expect(outcome).toEqual({ ok: false, reason: 'unavailable' });
      expect(JSON.stringify(outcome)).not.toContain('does not exist');
      expect(JSON.stringify(outcome)).not.toContain('permission denied');
      expect(JSON.stringify(outcome)).not.toContain('bigint');
    }
  });

  it('returns unavailable on network/timeout errors, malformed JSON, mismatched user_id, or invalid quota payloads', async () => {
    installFetch(async () => {
      throw new TypeError('socket hang up');
    });
    expect(await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 })).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    installFetch(async () => {
      throw new DOMException('signal timed out', 'TimeoutError');
    });
    expect(await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 })).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    installFetch(async () => new Response('broken', { status: 200 }));
    expect(await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 })).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    const invalidRows: unknown[] = [
      null,
      42,
      'row',
      [VALID_ROW],
      { ...VALID_ROW, user_id: OTHER_USER_ID },
      { ...VALID_ROW, user_id: 'not-a-uuid' },
      { ...VALID_ROW, quota_limit: -1 },
      { ...VALID_ROW, quota_limit: '100' },
      { ...VALID_ROW, quota_limit: 10.5 },
      { ...VALID_ROW, quota_limit: Number.MAX_SAFE_INTEGER + 1 },
      { ...VALID_ROW, consumed_units: -1 },
      { ...VALID_ROW, consumed_units: '25' },
      { ...VALID_ROW, consumed_units: 101 }, // violates consumed_units <= quota_limit
      { ...VALID_ROW, created_at: '' },
      { ...VALID_ROW, updated_at: null },
    ];
    for (const row of invalidRows) {
      installFetch(async () => Response.json(row));
      expect(await consumeWorkspaceQuota({ userId: USER_ID, amount: 1 }), JSON.stringify(row)).toEqual({
        ok: false,
        reason: 'unavailable',
      });

      installFetch(async () => Response.json([row]));
      expect(await getWorkspaceQuota(USER_ID), JSON.stringify(row)).toEqual({
        ok: false,
        reason: 'unavailable',
      });
    }
  });
});

const REQUEST_ID = '22222222-3333-4444-8555-666666666666';
const OTHER_REQUEST_ID = '33333333-4444-4555-8666-777777777777';

describe('reserveWorkspaceQuota (G4)', () => {
  it('returns not-configured without calling fetch when service env is missing', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installFetch(() => Response.json(VALID_ROW));
    expect(
      await reserveWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID, amount: 5 })
    ).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns invalid-input without calling fetch for bad userId/requestId or non-positive/unsafe amounts', async () => {
    const fetchMock = installFetch(() => Response.json(VALID_ROW));
    const badInputs = [
      { userId: 'not-a-uuid', requestId: REQUEST_ID, amount: 1 },
      { userId: USER_ID, requestId: 'not-a-uuid', amount: 1 },
      { userId: USER_ID, requestId: '', amount: 1 },
      { userId: USER_ID, requestId: '   ', amount: 1 },
      { userId: USER_ID, requestId: REQUEST_ID, amount: 0 },
      { userId: USER_ID, requestId: REQUEST_ID, amount: -2 },
      { userId: USER_ID, requestId: REQUEST_ID, amount: 2.5 },
      { userId: USER_ID, requestId: REQUEST_ID, amount: Number.NaN },
      { userId: USER_ID, requestId: REQUEST_ID, amount: Number.MAX_SAFE_INTEGER + 1 },
    ];
    for (const input of badInputs) {
      expect(await reserveWorkspaceQuota(input), JSON.stringify(input)).toEqual({
        ok: false,
        reason: 'invalid-input',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls reserve_workspace_quota with exact { p_user_id, p_request_id, p_amount } and surfaces replayed flag', async () => {
    const updated: WorkspaceQuota = { ...VALID_ROW, consumed_units: 40 };
    const fetchMock = installFetch(async () =>
      Response.json({ ...updated, reservation_replayed: false })
    );

    const outcome = await reserveWorkspaceQuota({
      userId: `  ${USER_ID.toUpperCase()}  `,
      requestId: `  ${REQUEST_ID.toUpperCase()}  `,
      amount: 15,
    });
    expect(outcome).toEqual({
      ok: true,
      quota: updated,
      remaining_units: 60,
      replayed: false,
    });

    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    expect(String(urlArg)).toBe(`${URL_BASE}/rest/v1/rpc/reserve_workspace_quota`);
    expect(initArg?.method).toBe('POST');
    expect(initArg?.cache).toBe('no-store');
    expect(initArg?.redirect).toBe('error');
    expect(initArg?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(initArg?.body))).toEqual({
      p_user_id: USER_ID,
      p_request_id: REQUEST_ID,
      p_amount: 15,
    });

    installFetch(async () =>
      Response.json({ ...updated, reservation_replayed: true })
    );
    expect(
      await reserveWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID, amount: 15 })
    ).toEqual({ ok: true, quota: updated, remaining_units: 60, replayed: true });
  });

  it('maps P0010/P0011/P0013/P0014 and 22023-family to closed reasons without leaking upstream text', async () => {
    const cases: Array<[string, string]> = [
      ['P0010', 'quota-exceeded'],
      ['P0011', 'quota-not-configured'],
      ['P0013', 'reservation-mismatch'],
      ['P0014', 'reservation-released'],
      ['22023', 'invalid-input'],
      ['23514', 'invalid-input'],
      ['22P02', 'invalid-input'],
    ];
    for (const [code, reason] of cases) {
      installFetch(async () =>
        responseWithCode({ code, message: 'internal detail should not leak' }, 400)
      );
      const outcome = await reserveWorkspaceQuota({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 1,
      });
      expect(outcome, code).toEqual({ ok: false, reason });
      expect(JSON.stringify(outcome)).not.toContain('internal detail');
    }
  });

  it('maps unknown codes, network/timeout, malformed payloads, missing/non-boolean flag, and mismatched user_id to unavailable', async () => {
    for (const code of ['P0012', '42883', 'PGRST202', '42501', '22003']) {
      installFetch(async () => responseWithCode({ code, message: 'nope' }, 404));
      expect(
        await reserveWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID, amount: 1 }),
        code
      ).toEqual({ ok: false, reason: 'unavailable' });
    }

    installFetch(async () => {
      throw new TypeError('fetch failed');
    });
    expect(
      await reserveWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID, amount: 1 })
    ).toEqual({ ok: false, reason: 'unavailable' });

    installFetch(async () => {
      throw new DOMException('signal timed out', 'TimeoutError');
    });
    expect(
      await reserveWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID, amount: 1 })
    ).toEqual({ ok: false, reason: 'unavailable' });

    const badPayloads: unknown[] = [
      null,
      VALID_ROW, // missing reservation_replayed flag
      { ...VALID_ROW, reservation_replayed: 'false' },
      { ...VALID_ROW, reservation_replayed: 0 },
      { ...VALID_ROW, reservation_replayed: true, user_id: OTHER_USER_ID },
      { ...VALID_ROW, reservation_replayed: true, consumed_units: 101 },
    ];
    for (const body of badPayloads) {
      installFetch(async () => Response.json(body));
      expect(
        await reserveWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID, amount: 1 }),
        JSON.stringify(body)
      ).toEqual({ ok: false, reason: 'unavailable' });
    }
  });
});

describe('releaseWorkspaceQuota (G4)', () => {
  it('returns not-configured/invalid-input without calling fetch for missing env or bad ids', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installFetch(() => Response.json(VALID_ROW));
    expect(await releaseWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID })).toEqual({
      ok: false,
      reason: 'not-configured',
    });

    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
    for (const input of [
      { userId: 'bad', requestId: REQUEST_ID },
      { userId: USER_ID, requestId: 'bad' },
      { userId: USER_ID, requestId: '' },
    ]) {
      expect(await releaseWorkspaceQuota(input)).toEqual({
        ok: false,
        reason: 'invalid-input',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls release_workspace_quota with exact { p_user_id, p_request_id } and surfaces released flag (true then false no-op)', async () => {
    const afterRelease: WorkspaceQuota = { ...VALID_ROW, consumed_units: 10 };
    const fetchMock = installFetch(async () =>
      Response.json({ ...afterRelease, quota_released: true })
    );

    const outcome = await releaseWorkspaceQuota({
      userId: `  ${USER_ID.toUpperCase()}  `,
      requestId: `  ${REQUEST_ID.toUpperCase()}  `,
    });
    expect(outcome).toEqual({
      ok: true,
      quota: afterRelease,
      remaining_units: 90,
      released: true,
    });

    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    expect(String(urlArg)).toBe(`${URL_BASE}/rest/v1/rpc/release_workspace_quota`);
    expect(JSON.parse(String(initArg?.body))).toEqual({
      p_user_id: USER_ID,
      p_request_id: REQUEST_ID,
    });

    // Second release of the same key: server reports a safe no-op.
    installFetch(async () => Response.json({ ...afterRelease, quota_released: false }));
    expect(await releaseWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID })).toEqual({
      ok: true,
      quota: afterRelease,
      remaining_units: 90,
      released: false,
    });
  });

  it('maps P0011/P0012/P0013 and 22023-family to closed reasons without leaking upstream text', async () => {
    const cases: Array<[string, string]> = [
      ['P0011', 'quota-not-configured'],
      ['P0012', 'reservation-not-found'],
      ['P0013', 'reservation-mismatch'],
      ['22023', 'invalid-input'],
      ['23514', 'invalid-input'],
      ['22P02', 'invalid-input'],
    ];
    for (const [code, reason] of cases) {
      installFetch(async () =>
        responseWithCode({ code, message: 'internal detail should not leak' }, 400)
      );
      const outcome = await releaseWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID });
      expect(outcome, code).toEqual({ ok: false, reason });
      expect(JSON.stringify(outcome)).not.toContain('internal detail');
    }
  });

  it('maps unknown codes, network/timeout, malformed payloads, missing/non-boolean flag, and mismatched user_id to unavailable', async () => {
    for (const code of ['P0010', '42883', '42501', 'PGRST205']) {
      installFetch(async () => responseWithCode({ code, message: 'nope' }, 404));
      expect(
        await releaseWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID }),
        code
      ).toEqual({ ok: false, reason: 'unavailable' });
    }

    installFetch(async () => {
      throw new DOMException('signal timed out', 'TimeoutError');
    });
    expect(await releaseWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID })).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    const badPayloads: unknown[] = [
      null,
      VALID_ROW, // missing quota_released flag
      { ...VALID_ROW, quota_released: 'true' },
      { ...VALID_ROW, quota_released: true, user_id: OTHER_USER_ID },
    ];
    for (const body of badPayloads) {
      installFetch(async () => Response.json(body));
      expect(
        await releaseWorkspaceQuota({ userId: USER_ID, requestId: REQUEST_ID }),
        JSON.stringify(body)
      ).toEqual({ ok: false, reason: 'unavailable' });
    }

    // A different request id releases independently (sanity: no shared state between keys).
    installFetch(async () =>
      Response.json({ ...VALID_ROW, quota_released: true })
    );
    expect(
      await releaseWorkspaceQuota({ userId: USER_ID, requestId: OTHER_REQUEST_ID })
    ).toEqual({ ok: true, quota: VALID_ROW, remaining_units: 75, released: true });
  });
});
