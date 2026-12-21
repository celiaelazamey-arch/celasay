import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ENTITLEMENT_HTTP_TIMEOUT_MS,
  MAX_ENTITLEMENT_REASON_LENGTH,
  adminSetAccountEntitlement,
  getAccountEntitlement,
  parseAdminSetEntitlementBody,
  type AccountEntitlement,
} from '@/lib/accountEntitlements';

/**
 * Unit tests for src/lib/accountEntitlements.ts (PostgREST fetch client + payload guards).
 * Transport here is a mocked `fetch` — labeled simulation, not live network calls.
 * Real SQL behavior runs in `tests/accountEntitlementsSql.test.ts` (PGlite).
 */

const URL_BASE = 'https://test-project.supabase.co';
const USER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_USER_ID = '66666666-7777-4888-8999-000000000000';
const ACTOR_ID = '99999999-8888-4777-8666-555555555555';

const VALID_ROW: AccountEntitlement = {
  user_id: USER_ID,
  plan: 'pro',
  status: 'active',
  version: 1,
  updated_by: ACTOR_ID,
  reason: 'granted',
  created_at: '2026-12-21T12:00:00.000Z',
  updated_at: '2026-12-21T12:00:00.000Z',
};

function installFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>) {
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

describe('parseAdminSetEntitlementBody', () => {
  it('accepts a minimal valid body and normalizes userId casing and whitespace', () => {
    const result = parseAdminSetEntitlementBody({
      userId: `  ${USER_ID.toUpperCase()}  `,
      plan: 'team',
      status: 'active',
      expectedVersion: 0,
      actorId: OTHER_USER_ID,
      version: 99,
    });
    expect(result).toEqual({
      ok: true,
      value: {
        userId: USER_ID,
        plan: 'team',
        status: 'active',
        expectedVersion: 0,
        reason: null,
      },
    });
    if (result.ok) {
      expect(Object.keys(result.value).sort()).toEqual([
        'expectedVersion',
        'plan',
        'reason',
        'status',
        'userId',
      ]);
    }
  });

  it('normalizes reason strings (trimmed, empty -> null, max 500 characters)', () => {
    const base = { userId: USER_ID, plan: 'pro', status: 'active', expectedVersion: 3 };
    const cases: Array<{ input: unknown; expectedReason: string | null }> = [
      { input: { ...base }, expectedReason: null },
      { input: { ...base, reason: null }, expectedReason: null },
      { input: { ...base, reason: '' }, expectedReason: null },
      { input: { ...base, reason: '   ' }, expectedReason: null },
      { input: { ...base, reason: '  upgraded plan  ' }, expectedReason: 'upgraded plan' },
      { input: { ...base, reason: 'x'.repeat(MAX_ENTITLEMENT_REASON_LENGTH) }, expectedReason: 'x'.repeat(500) },
    ];
    for (const entry of cases) {
      const parsed = parseAdminSetEntitlementBody(entry.input);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.value.reason).toBe(entry.expectedReason);
    }
  });

  it('rejects malformed bodies and invalid fields without throwing', () => {
    const valid = { userId: USER_ID, plan: 'pro', status: 'active', expectedVersion: 1 };
    const invalidValues: unknown[] = [
      null,
      undefined,
      'string-body',
      123,
      [valid],
      {},
      { ...valid, userId: 123 },
      { ...valid, userId: 'not-a-uuid' },
      { ...valid, plan: 'enterprise' },
      { ...valid, plan: 7 },
      { ...valid, status: 'paused' },
      { ...valid, status: null },
      { ...valid, expectedVersion: '1' },
      { ...valid, expectedVersion: -1 },
      { ...valid, expectedVersion: 1.5 },
      { ...valid, expectedVersion: Number.NaN },
      { ...valid, expectedVersion: Number.POSITIVE_INFINITY },
      { ...valid, expectedVersion: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, reason: 42 },
      { ...valid, reason: ['not-string'] },
      { ...valid, reason: 'y'.repeat(MAX_ENTITLEMENT_REASON_LENGTH + 1) },
    ];
    for (const value of invalidValues) {
      expect(parseAdminSetEntitlementBody(value)).toEqual({ ok: false });
    }
  });
});

describe('getAccountEntitlement', () => {
  it('returns not-configured without calling fetch when service key is missing', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installFetch(() => Response.json([]));
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns not-configured when both Supabase URL variables are absent', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', '');
    const fetchMock = installFetch(() => Response.json([]));
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('queries the table endpoint with service headers, redirect:error, no-store and timeout', async () => {
    const fetchMock = installFetch(async () => Response.json([VALID_ROW]));
    const outcome = await getAccountEntitlement(`  ${USER_ID.toUpperCase()}  `);
    expect(outcome).toEqual({ ok: true, entitlement: VALID_ROW });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    const parsedUrl = new URL(String(urlArg));
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe(`${URL_BASE}/rest/v1/account_entitlements`);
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

  it('supports opaque sb_ service keys in apikey only (no Bearer header) and SUPABASE_URL fallback', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', 'https://fallback-ref.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_test_local_opaque');
    const fetchMock = installFetch(async () => Response.json([VALID_ROW]));

    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: true, entitlement: VALID_ROW });
    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    expect(String(urlArg)).toMatch(/^https:\/\/fallback-ref\.supabase\.co\/rest\/v1\/account_entitlements\?/);
    const headers = initArg?.headers as Record<string, string>;
    expect(headers.apikey).toBe('sb_test_local_opaque');
    expect(headers).not.toHaveProperty('Authorization');
  });

  it('returns not-found only when a successful query returns an empty array', async () => {
    installFetch(async () => Response.json([]));
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'not-found' });
  });

  it('maps HTTP 404 PGRST205 (missing table/migration) to unavailable, never not-found', async () => {
    installFetch(async () =>
      responseWithCode({ code: 'PGRST205', message: 'Could not find the table' }, 404)
    );
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('maps non-2xx responses (503, 403/42501) to unavailable', async () => {
    for (const [status, body] of [
      [503, 'Service unavailable'],
      [403, { code: '42501', message: 'permission denied' }],
    ] as const) {
      installFetch(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
      expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
    }
  });

  it('maps fetch network errors and timeout rejections to unavailable', async () => {
    installFetch(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });

    installFetch(async () => {
      throw new DOMException('signal timed out', 'TimeoutError');
    });
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('returns unavailable on malformed JSON, non-array payload, wrong row count, or mismatched user_id', async () => {
    const fetcher = installFetch(() => new Response('not json', { status: 200 }));
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
    expect(fetcher).toHaveBeenCalledTimes(1);

    for (const body of [
      null,
      { row: VALID_ROW },
      [VALID_ROW, { ...VALID_ROW, version: 2 }],
    ]) {
      installFetch(async () => Response.json(body));
      expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
    }

    installFetch(async () => Response.json([{ ...VALID_ROW, user_id: OTHER_USER_ID }]));
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('rejects entitlement objects with invalid types, enums, versions, or timestamps', async () => {
    const invalidRows: unknown[] = [
      null,
      42,
      'row-string',
      [VALID_ROW],
      { ...VALID_ROW, user_id: 123 },
      { ...VALID_ROW, user_id: 'not-uuid' },
      { ...VALID_ROW, plan: 'enterprise' },
      { ...VALID_ROW, plan: 10 },
      { ...VALID_ROW, status: 'paused' },
      { ...VALID_ROW, status: 10 },
      { ...VALID_ROW, version: '1' },
      { ...VALID_ROW, version: 1.5 },
      { ...VALID_ROW, version: 0 },
      { ...VALID_ROW, updated_by: 42 },
      { ...VALID_ROW, reason: 42 },
      { ...VALID_ROW, created_at: 42 },
      { ...VALID_ROW, updated_at: null },
    ];

    for (const row of invalidRows) {
      installFetch(async () => Response.json([row]));
      expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: false, reason: 'unavailable' });

      installFetch(async () => Response.json(row));
      const writeOutcome = await adminSetAccountEntitlement({
        userId: USER_ID,
        plan: 'pro',
        status: 'active',
        expectedVersion: 0,
        actorId: ACTOR_ID,
      });
      expect(writeOutcome).toEqual({ ok: false, reason: 'unavailable' });
    }
  });

  it('accepts nullable updated_by and reason fields on a valid row', async () => {
    const nullables = { ...VALID_ROW, updated_by: null, reason: null };
    installFetch(async () => Response.json([nullables]));
    expect(await getAccountEntitlement(USER_ID)).toEqual({ ok: true, entitlement: nullables });
  });
});

describe('adminSetAccountEntitlement', () => {
  const baseInput = {
    userId: USER_ID,
    plan: 'team' as const,
    status: 'active' as const,
    expectedVersion: 0,
    actorId: ACTOR_ID,
  };

  it('returns not-configured without network when SUPABASE_SERVICE_ROLE_KEY is missing', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetchMock = installFetch(() => Response.json(VALID_ROW));
    expect(await adminSetAccountEntitlement(baseInput)).toEqual({ ok: false, reason: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls the RPC with exact named params, redirect:error, timeout and no-store', async () => {
    const fetchMock = installFetch(async () => Response.json({ ...VALID_ROW, plan: 'team' }));
    const outcome = await adminSetAccountEntitlement({ ...baseInput, reason: 'manual upgrade' });
    expect(outcome).toEqual({ ok: true, entitlement: { ...VALID_ROW, plan: 'team' } });

    const [urlArg, initArg] = fetchMock.mock.calls[0]!;
    expect(String(urlArg)).toBe(`${URL_BASE}/rest/v1/rpc/admin_set_account_entitlement`);
    expect(initArg?.method).toBe('POST');
    expect(initArg?.cache).toBe('no-store');
    expect(initArg?.redirect).toBe('error');
    expect(initArg?.signal).toBeInstanceOf(AbortSignal);
    expect(ENTITLEMENT_HTTP_TIMEOUT_MS).toBeGreaterThan(0);
    expect(JSON.parse(String(initArg?.body))).toEqual({
      p_user_id: USER_ID,
      p_plan: 'team',
      p_status: 'active',
      p_expected_version: 0,
      p_actor_id: ACTOR_ID,
      p_reason: 'manual upgrade',
    });
  });

  it('sends p_reason null when reason is omitted', async () => {
    const fetchMock = installFetch(async () => Response.json({ ...VALID_ROW, plan: 'team' }));
    await adminSetAccountEntitlement(baseInput);
    const [, initArg] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String(initArg?.body))).toMatchObject({ p_reason: null });
  });

  it('maps SQLSTATE P0001 to version-conflict even when PostgREST wraps it in HTTP 400', async () => {
    installFetch(async () =>
      responseWithCode({ code: 'P0001', message: 'entitlement-version-conflict' }, 400)
    );
    expect(await adminSetAccountEntitlement(baseInput)).toEqual({ ok: false, reason: 'version-conflict' });
  });

  it('maps SQLSTATE 23505 to unique-conflict and 23503 to subject-not-found', async () => {
    installFetch(async () => responseWithCode({ code: '23505', message: 'duplicate key' }, 409));
    expect(await adminSetAccountEntitlement(baseInput)).toEqual({ ok: false, reason: 'unique-conflict' });

    installFetch(async () => responseWithCode({ code: '23503', message: 'fk violation' }, 409));
    expect(await adminSetAccountEntitlement(baseInput)).toEqual({ ok: false, reason: 'subject-not-found' });
  });

  it('maps parameter/constraint SQLSTATEs to invalid-input', async () => {
    for (const code of ['22023', '23514', '22001', '22P02']) {
      installFetch(async () => responseWithCode({ code, message: 'invalid value' }, 400));
      expect(await adminSetAccountEntitlement(baseInput), code).toEqual({ ok: false, reason: 'invalid-input' });
    }
  });

  it('maps missing functions/tables, permissions, server errors and non-JSON errors to unavailable', async () => {
    const upstreamResponses: Response[] = [
      responseWithCode({ code: '42883', message: 'function admin_set_account_entitlement does not exist' }, 404),
      responseWithCode({ code: 'PGRST202', message: 'schema cache' }, 404),
      responseWithCode({ code: '42P01', message: 'relation does not exist' }, 400),
      responseWithCode({ code: '42501', message: 'permission denied for function' }, 403),
      responseWithCode({ code: 'P0001_extra' }, 500),
      responseWithCode({}, 500),
      responseWithCode({ code: 12345 }, 500),
      responseWithCode([{ code: 'P0001' }], 500),
      new Response('gateway timeout', { status: 504 }),
      new Response(null, { status: 502 }),
      new Response(null, { status: 404 }),
    ];
    for (const res of upstreamResponses) {
      installFetch(async () => res);
      const outcome = await adminSetAccountEntitlement(baseInput);
      expect(outcome).toEqual({ ok: false, reason: 'unavailable' });
      expect(JSON.stringify(outcome)).not.toContain('does not exist');
      expect(JSON.stringify(outcome)).not.toContain('permission denied');
    }
  });

  it('maps fetch rejections (network/timeout) to unavailable', async () => {
    installFetch(async () => {
      throw new TypeError('socket hang up');
    });
    expect(await adminSetAccountEntitlement(baseInput)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('returns unavailable on 2xx with malformed or non-JSON body', async () => {
    installFetch(async () => new Response('broken', { status: 200 }));
    expect(await adminSetAccountEntitlement(baseInput)).toEqual({ ok: false, reason: 'unavailable' });
  });
});
