import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import type { OfflineJob } from '@/lib/offlineQueue';

const engineMocks = vi.hoisted(() => ({
  runAgentLoop: vi.fn(),
  runExternalLLM: vi.fn(),
}));

vi.mock('@/lib/agentEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agentEngine')>();
  return {
    ...actual,
    runAgentLoop: engineMocks.runAgentLoop,
    runExternalLLM: engineMocks.runExternalLLM,
  };
});

import { POST as drainPost } from '@/app/api/agent/queue/drain/route';

const USER = '00000000-0000-4000-8000-000000000001';
const PROJECT_REF = 'abcdefghijklmnopqrst';
const SUPABASE_URL = `https://${PROJECT_REF}.supabase.co`;
// Named `CRON_HEADER_VALUE`, not `*_SECRET`: the credential scanner treats the
// *name* as the claim — a literal assigned to a credential-sounding name is
// reported even when the value is an obvious fake. The name says what it is.
const CRON_HEADER_VALUE = 'cron-drain-quota-fixture';
const NOW = '2026-12-29T00:00:00.000Z';

interface Reservation {
  userId: string;
  amount: number;
  released: boolean;
}

let quotaLimit: number;
let consumedUnits: number;
let reservations: Map<string, Reservation>;
let claimedJobs: OfflineJob[];
let claimIndex: number;
let queuePatches: Array<Record<string, unknown>>;

function makeJob(id: string): OfflineJob {
  return {
    id,
    user_id: USER,
    idempotency_key: 'k'.repeat(16),
    payload: {
      prompt: `please summarize ${id}`,
      lang: 'en',
      mode: 'direct',
      modelId: 'auto',
      files: [],
    },
    status: 'processing',
    attempts: 1,
    max_attempts: 3,
    last_error: null,
    result_text: null,
    created_at: NOW,
    updated_at: NOW,
  };
}

function quotaRow(userId = USER) {
  return {
    user_id: userId,
    quota_limit: quotaLimit,
    consumed_units: consumedUnits,
    created_at: NOW,
    updated_at: NOW,
  };
}

function rpcError(code: string): Response {
  return Response.json({ code, message: 'fixture error' }, { status: 400 });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * A synchronous, atomic in-memory implementation of the two quota RPCs. The
 * route and the real workspaceQuotas/agentQuota clients are exercised; only
 * PostgREST and the provider are simulated.
 */
function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(requestUrl(input));
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : null;

      if (url.pathname === '/rest/v1/offline_agent_queue' && method === 'GET') {
        return new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' },
        });
      }
      if (url.pathname === '/rest/v1/rpc/claim_offline_jobs' && method === 'POST') {
        const job = claimedJobs[claimIndex];
        claimIndex += 1;
        return Response.json(job ? [job] : []);
      }
      if (url.pathname === '/rest/v1/offline_agent_queue' && method === 'PATCH') {
        queuePatches.push(body as Record<string, unknown>);
        return new Response(null, { status: 204 });
      }
      if (url.pathname === '/rest/v1/rpc/reserve_workspace_quota' && method === 'POST') {
        const userId = body.p_user_id as string;
        const requestId = body.p_request_id as string;
        const amount = body.p_amount as number;
        const existing = reservations.get(requestId);
        if (existing) {
          if (existing.released) return rpcError('P0014');
          if (existing.userId !== userId || existing.amount !== amount) return rpcError('P0013');
          return Response.json({ ...quotaRow(userId), reservation_replayed: true });
        }
        if (consumedUnits + amount > quotaLimit) return rpcError('P0010');
        consumedUnits += amount;
        reservations.set(requestId, { userId, amount, released: false });
        return Response.json({ ...quotaRow(userId), reservation_replayed: false });
      }
      if (url.pathname === '/rest/v1/rpc/release_workspace_quota' && method === 'POST') {
        const userId = body.p_user_id as string;
        const requestId = body.p_request_id as string;
        const reservation = reservations.get(requestId);
        if (!reservation) return rpcError('P0012');
        if (reservation.userId !== userId) return rpcError('P0013');
        const releasedNow = !reservation.released;
        if (releasedNow) {
          consumedUnits -= reservation.amount;
          reservation.released = true;
        }
        return Response.json({
          ...quotaRow(userId),
          quota_released: releasedNow,
        });
      }
      throw new Error(`unexpected-fetch: ${method} ${url.pathname}`);
    })
  );
}

function drainRequest(): NextRequest {
  return new NextRequest('https://example.invalid/api/agent/queue/drain?limit=3', {
    method: 'POST',
    headers: { 'x-cron-secret': CRON_HEADER_VALUE },
  });
}

beforeEach(() => {
  quotaLimit = 10;
  consumedUnits = 0;
  reservations = new Map();
  claimedJobs = [makeJob('job-1')];
  claimIndex = 0;
  queuePatches = [];
  engineMocks.runAgentLoop.mockReset();
  engineMocks.runExternalLLM.mockReset();
  engineMocks.runExternalLLM.mockResolvedValue({ content: 'provider result' });

  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL);
  vi.stubEnv('SUPABASE_URL', SUPABASE_URL);
  // Keeps the broad `sb_` prefix that `buildHeaders()` uses to decide whether
  // to send an `Authorization` header, but not the `sb_secret_` shape the
  // credential scanner treats as a live provider key. Fake, never a key.
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_test_drain_quota_fixture');
  vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', PROJECT_REF);
  vi.stubEnv('CELASAY_PROVISIONING', 'false');
  vi.stubEnv('CELASAY_PROVISIONING_USER_IDS', '');
  vi.stubEnv('AGENT_USER_DAY_UNITS', undefined);
  vi.stubEnv('AGENT_PLATFORM_DAY_UNITS', undefined);
  vi.stubEnv('AGENT_PLATFORM_MONTH_UNITS', undefined);
  vi.stubEnv('AGENT_EXECUTION_PAUSED', undefined);
  vi.stubEnv('ADMIN_USER_IDS', '');
  vi.stubEnv('AGENT_QUOTA_ENFORCEMENT', '1');
  vi.stubEnv('CRON_SECRET', CRON_HEADER_VALUE);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('VERCEL_ENV', 'test');
  installFetch();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/agent/queue/drain — cumulative quota lifecycle', () => {
  it('keeps one unit after a successful provider result', async () => {
    const response = await drainPost(drainRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ claimed: 1, completed: 1, failed: 0 });
    expect(consumedUnits).toBe(1);
    expect(reservations.size).toBe(1);
    expect([...reservations.values()][0]?.released).toBe(false);
    expect(queuePatches[0]).toMatchObject({ status: 'completed' });
  });

  it('refunds the reservation when provider execution fails', async () => {
    engineMocks.runExternalLLM.mockRejectedValue(new Error('provider-down'));

    const response = await drainPost(drainRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ claimed: 1, completed: 0, failed: 1 });
    expect(consumedUnits).toBe(0);
    expect([...reservations.values()][0]?.released).toBe(true);
    expect(queuePatches[0]).toMatchObject({ status: 'queued', last_error: 'provider-down' });
  });

  it.each([
    ['null', null],
    ['empty', { content: '   ' }],
  ])('refunds the reservation for a %s provider result', async (_label, result) => {
    engineMocks.runExternalLLM.mockResolvedValue(result);

    const response = await drainPost(drainRequest());

    expect(await response.json()).toMatchObject({ claimed: 1, completed: 0, failed: 1 });
    expect(consumedUnits).toBe(0);
    expect([...reservations.values()][0]?.released).toBe(true);
    expect(queuePatches[0]).toMatchObject({
      status: 'queued',
      last_error: result === null ? 'no-server-provider' : 'empty-result',
    });
  });

  it('fails closed before provider execution when the atomic reservation exceeds the ceiling', async () => {
    quotaLimit = 0;

    const response = await drainPost(drainRequest());

    expect(await response.json()).toMatchObject({ claimed: 1, completed: 0, failed: 1 });
    expect(engineMocks.runExternalLLM).not.toHaveBeenCalled();
    expect(consumedUnits).toBe(0);
    expect(queuePatches[0]).toMatchObject({ status: 'queued', last_error: 'quota_exceeded' });
  });

  it('reserves independently for concurrent drains and keeps both successful units', async () => {
    quotaLimit = 2;
    claimedJobs = [makeJob('job-1'), makeJob('job-2')];
    let active = 0;
    let maxActive = 0;
    let releaseProviders!: () => void;
    const providerGate = new Promise<void>((resolve) => {
      releaseProviders = resolve;
    });
    engineMocks.runExternalLLM.mockImplementation(async (prompt: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await providerGate;
      active -= 1;
      return { content: `done: ${prompt}` };
    });

    const first = drainPost(drainRequest());
    const second = drainPost(drainRequest());
    try {
      await vi.waitFor(() => {
        expect(engineMocks.runExternalLLM).toHaveBeenCalledTimes(2);
        expect(consumedUnits).toBe(2);
      });
      expect(maxActive).toBe(2);
      expect(new Set([...reservations.keys()]).size).toBe(2);
    } finally {
      releaseProviders();
    }

    const responses = await Promise.all([first, second]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const summaries = await Promise.all(responses.map((response) => response.json()));
    expect(summaries).toEqual([
      expect.objectContaining({ claimed: 1, completed: 1, failed: 0 }),
      expect.objectContaining({ claimed: 1, completed: 1, failed: 0 }),
    ]);
    expect(consumedUnits).toBe(2);
    expect([...reservations.values()].every((reservation) => !reservation.released)).toBe(true);
  });
});
