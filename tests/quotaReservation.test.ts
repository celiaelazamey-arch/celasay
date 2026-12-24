import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  QuotaReservationError,
  runWithQuotaReservation,
  type QuotaReservationDeps,
} from '@/lib/quotaReservation';
import type {
  ReleaseWorkspaceQuotaOutcome,
  ReserveWorkspaceQuotaOutcome,
  WorkspaceQuota,
} from '@/lib/workspaceQuotas';

/**
 * G4 — wrapper contract tests with an injected fake ledger that mirrors the
 * SQL state machine (consumed -> released, release is idempotent, a released
 * key cannot be reserved again). The real SQL behavior is proven separately
 * in `tests/workspaceQuotasSql.test.ts` (PGlite); this file proves the
 * try/finally wiring: who releases, when, and what surfaces on failure.
 */

const USER_ID = '11111111-2222-4333-8444-555555555555';
const REQUEST_ID = '22222222-3333-4444-8555-666666666666';
const REQUEST_ID_2 = '33333333-4444-4555-8666-777777777777';

interface LedgerEntry {
  userId: string;
  amount: number;
  state: 'consumed' | 'released';
}

function makeFakeLedger(quotaLimit = 100) {
  const entries = new Map<string, LedgerEntry>();
  let consumed = 0;
  const row = (): WorkspaceQuota => ({
    user_id: USER_ID,
    quota_limit: quotaLimit,
    consumed_units: consumed,
    created_at: '2026-12-24T00:00:00.000Z',
    updated_at: '2026-12-24T00:00:00.000Z',
  });

  const reserve = vi.fn(
    async (input: {
      userId: string;
      requestId: string;
      amount: number;
    }): Promise<ReserveWorkspaceQuotaOutcome> => {
      const existing = entries.get(input.requestId);
      if (existing) {
        if (existing.userId !== input.userId || existing.amount !== input.amount) {
          return { ok: false, reason: 'reservation-mismatch' };
        }
        if (existing.state === 'released') {
          return { ok: false, reason: 'reservation-released' };
        }
        return {
          ok: true,
          quota: row(),
          remaining_units: quotaLimit - consumed,
          replayed: true,
        };
      }
      if (input.amount > quotaLimit - consumed) {
        return { ok: false, reason: 'quota-exceeded' };
      }
      entries.set(input.requestId, {
        userId: input.userId,
        amount: input.amount,
        state: 'consumed',
      });
      consumed += input.amount;
      return {
        ok: true,
        quota: row(),
        remaining_units: quotaLimit - consumed,
        replayed: false,
      };
    }
  );

  const release = vi.fn(
    async (input: {
      userId: string;
      requestId: string;
    }): Promise<ReleaseWorkspaceQuotaOutcome> => {
      const existing = entries.get(input.requestId);
      if (!existing) return { ok: false, reason: 'reservation-not-found' };
      if (existing.userId !== input.userId) {
        return { ok: false, reason: 'reservation-mismatch' };
      }
      if (existing.state === 'released') {
        return {
          ok: true,
          quota: row(),
          remaining_units: quotaLimit - consumed,
          released: false,
        };
      }
      existing.state = 'released';
      consumed -= existing.amount;
      return {
        ok: true,
        quota: row(),
        remaining_units: quotaLimit - consumed,
        released: true,
      };
    }
  );

  return {
    deps: { reserve, release } satisfies QuotaReservationDeps,
    reserve,
    release,
    consumed: () => consumed,
    entry: (id: string) => entries.get(id),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runWithQuotaReservation — success keeps the deduction', () => {
  it('reserves, runs work, returns its result, and never releases', async () => {
    const ledger = makeFakeLedger();
    const work = vi.fn(async () => 'provider-result');

    const result = await runWithQuotaReservation({
      userId: USER_ID,
      requestId: REQUEST_ID,
      amount: 30,
      work,
      deps: ledger.deps,
    });

    expect(result).toBe('provider-result');
    expect(work).toHaveBeenCalledTimes(1);
    expect(ledger.reserve).toHaveBeenCalledTimes(1);
    expect(ledger.release).not.toHaveBeenCalled();
    expect(ledger.consumed()).toBe(30);
    expect(ledger.entry(REQUEST_ID)?.state).toBe('consumed');
  });
});

describe('runWithQuotaReservation — failure releases exactly once', () => {
  it('releases on provider failure and rethrows the ORIGINAL error unchanged', async () => {
    const ledger = makeFakeLedger();
    const providerError = new Error('provider returned 503');
    const work = vi.fn(async () => {
      throw providerError;
    });

    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 25,
        work,
        deps: ledger.deps,
      })
    ).rejects.toBe(providerError);

    expect(ledger.release).toHaveBeenCalledTimes(1);
    expect(ledger.release).toHaveBeenCalledWith({
      userId: USER_ID,
      requestId: REQUEST_ID,
    });
    expect(ledger.consumed()).toBe(0);
    expect(ledger.entry(REQUEST_ID)?.state).toBe('released');
  });

  it('releases on timeout rejection', async () => {
    const ledger = makeFakeLedger();
    const timeoutError = new DOMException('signal timed out', 'TimeoutError');
    const work = async () => {
      throw timeoutError;
    };

    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 10,
        work,
        deps: ledger.deps,
      })
    ).rejects.toBe(timeoutError);
    expect(ledger.release).toHaveBeenCalledTimes(1);
    expect(ledger.consumed()).toBe(0);
  });

  it('releases on client abort rejection', async () => {
    const ledger = makeFakeLedger();
    const abortError = new DOMException('The operation was aborted', 'AbortError');
    const work = async () => {
      throw abortError;
    };

    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 10,
        work,
        deps: ledger.deps,
      })
    ).rejects.toBe(abortError);
    expect(ledger.release).toHaveBeenCalledTimes(1);
    expect(ledger.consumed()).toBe(0);
  });

  it('two parallel failing attempts with the SAME requestId refund once in total (no double credit)', async () => {
    const ledger = makeFakeLedger();
    const work = async () => {
      throw new Error('provider down');
    };
    const attempt = () =>
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 40,
        work,
        deps: ledger.deps,
      });

    const results = await Promise.allSettled([attempt(), attempt()]);

    // Both attempts surface the provider failure; the ledger returns to zero
    // exactly once — the second release is the server-side no-op (released:false).
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(ledger.release).toHaveBeenCalledTimes(2);
    expect(ledger.consumed()).toBe(0);
    expect(ledger.entry(REQUEST_ID)?.state).toBe('released');
  });

  it('a released requestId cannot be reserved again; work never runs', async () => {
    const ledger = makeFakeLedger();
    const failing = async () => {
      throw new Error('boom');
    };
    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 10,
        work: failing,
        deps: ledger.deps,
      })
    ).rejects.toThrow('boom');

    const work = vi.fn(async () => 'should-not-run');
    const error = await runWithQuotaReservation({
      userId: USER_ID,
      requestId: REQUEST_ID,
      amount: 10,
      work,
      deps: ledger.deps,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QuotaReservationError);
    expect((error as QuotaReservationError).reason).toBe('reservation-released');
    expect(work).not.toHaveBeenCalled();
    expect(ledger.consumed()).toBe(0);
  });

  it('distinct requestIds are independent: one failure refunds only its own reservation', async () => {
    const ledger = makeFakeLedger();
    await runWithQuotaReservation({
      userId: USER_ID,
      requestId: REQUEST_ID_2,
      amount: 20,
      work: async () => 'ok',
      deps: ledger.deps,
    });
    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 15,
        work: async () => {
          throw new Error('boom');
        },
        deps: ledger.deps,
      })
    ).rejects.toThrow('boom');

    expect(ledger.consumed()).toBe(20);
  });
});

describe('runWithQuotaReservation — reservation gates work execution', () => {
  it('quota-exceeded: work never runs, release never called, closed reason surfaces', async () => {
    const ledger = makeFakeLedger(10);
    const work = vi.fn(async () => 'nope');

    const error = await runWithQuotaReservation({
      userId: USER_ID,
      requestId: REQUEST_ID,
      amount: 50,
      work,
      deps: ledger.deps,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QuotaReservationError);
    expect((error as QuotaReservationError).reason).toBe('quota-exceeded');
    expect((error as Error).message).toBe('quota-reservation-failed');
    expect(work).not.toHaveBeenCalled();
    expect(ledger.release).not.toHaveBeenCalled();
    expect(ledger.consumed()).toBe(0);
  });

  it('pre-aborted signal: nothing is reserved and AbortError is thrown', async () => {
    const ledger = makeFakeLedger();
    const work = vi.fn(async () => 'nope');
    const controller = new AbortController();
    controller.abort();

    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 10,
        work,
        signal: controller.signal,
        deps: ledger.deps,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(ledger.reserve).not.toHaveBeenCalled();
    expect(work).not.toHaveBeenCalled();
  });
});

describe('runWithQuotaReservation — release failure is logged, never masks the original error', () => {
  it('release returns unavailable: original error propagates; structuredLog carries event+reason+requestId and NO userId', async () => {
    const ledger = makeFakeLedger();
    const failingRelease = vi.fn(
      async (): Promise<ReleaseWorkspaceQuotaOutcome> => ({
        ok: false,
        reason: 'unavailable',
      })
    );
    const deps: QuotaReservationDeps = {
      reserve: ledger.reserve,
      release: failingRelease,
    };
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const providerError = new Error('provider exploded with internal detail');

    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 10,
        work: async () => {
          throw providerError;
        },
        deps,
      })
    ).rejects.toBe(providerError);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const line = String(logSpy.mock.calls[0]![0]);
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.event).toBe('quota.release_failed');
    expect(parsed.outcome).toBe('unavailable');
    expect(parsed.requestId).toBe(REQUEST_ID);
    expect(line).not.toContain(USER_ID);
    expect(line).not.toContain('internal detail');
  });

  it('release throws unexpectedly: still logged with closed category, original error propagates', async () => {
    const reserve = vi.fn(
      async (input: {
        userId: string;
        requestId: string;
        amount: number;
      }): Promise<ReserveWorkspaceQuotaOutcome> => ({
        ok: true,
        quota: {
          user_id: input.userId,
          quota_limit: 100,
          consumed_units: input.amount,
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
        remaining_units: 100 - input.amount,
        replayed: false,
      })
    );
    const release = vi.fn(async () => {
      throw new Error('store exploded');
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const providerError = new Error('provider down');

    await expect(
      runWithQuotaReservation({
        userId: USER_ID,
        requestId: REQUEST_ID,
        amount: 5,
        work: async () => {
          throw providerError;
        },
        deps: { reserve, release },
      })
    ).rejects.toBe(providerError);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(logSpy.mock.calls[0]![0])) as Record<string, unknown>;
    expect(parsed.event).toBe('quota.release_failed');
    expect(parsed.outcome).toBe('exception');
    expect(String(logSpy.mock.calls[0]![0])).not.toContain('store exploded');
    expect(String(logSpy.mock.calls[0]![0])).not.toContain(USER_ID);
  });
});
