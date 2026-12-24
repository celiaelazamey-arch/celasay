import { logStructuredEvent } from '@/lib/structuredLog';
import {
  releaseWorkspaceQuota,
  reserveWorkspaceQuota,
  type ReleaseWorkspaceQuotaOutcome,
  type ReserveWorkspaceQuotaFailure,
  type ReserveWorkspaceQuotaOutcome,
} from '@/lib/workspaceQuotas';

/**
 * G4 — try/finally reservation wrapper over the idempotent quota contract.
 *
 * Guarantees:
 * - The quota is reserved BEFORE `work` runs; if reservation fails, `work`
 *   never runs and a `QuotaReservationError` (closed reason vocabulary, no
 *   upstream detail) is thrown instead.
 * - If `work` REJECTS for any reason — provider 5xx/4xx rejection, timeout,
 *   network failure, or client abort surfacing as a rejection — the
 *   reservation is released exactly once (the SQL ledger makes any repeat a
 *   no-op) and the ORIGINAL error is rethrown unchanged.
 * - If `work` RESOLVES, the deduction stands. (A client that aborts while the
 *   provider still completes successfully has consumed real provider work;
 *   keep the charge rather than refunding completed work.)
 * - A failed release never masks the original error and never drops the
 *   request: it is logged via `logStructuredEvent` with the closed reason
 *   vocabulary only — no user id, no upstream message (structuredLog forbids
 *   identifiers; the per-attempt request id is a correlation key, not a secret).
 *
 * `requestId` discipline: generate ONE idempotency key per attempt. After a
 * failure released it, the same key cannot be reserved again
 * (`reservation-released`); a retry is a new attempt and needs a new key.
 *
 * `signal` (optional): if already aborted when called, nothing is reserved
 * and an `AbortError` is thrown. During `work`, aborts are the work's own
 * responsibility to surface as rejections (pass the signal into the provider
 * call), which the catch path then refunds.
 */

export class QuotaReservationError extends Error {
  readonly reason: ReserveWorkspaceQuotaFailure;

  constructor(reason: ReserveWorkspaceQuotaFailure) {
    super('quota-reservation-failed');
    this.name = 'QuotaReservationError';
    this.reason = reason;
  }
}

export interface QuotaReservationDeps {
  reserve: (input: {
    userId: string;
    requestId: string;
    amount: number;
  }) => Promise<ReserveWorkspaceQuotaOutcome>;
  release: (input: {
    userId: string;
    requestId: string;
  }) => Promise<ReleaseWorkspaceQuotaOutcome>;
}

export interface RunWithQuotaReservationInput<T> {
  userId: string;
  requestId: string;
  amount: number;
  work: () => Promise<T>;
  signal?: AbortSignal;
  deps?: Partial<QuotaReservationDeps>;
}

const defaultDeps: QuotaReservationDeps = {
  reserve: reserveWorkspaceQuota,
  release: releaseWorkspaceQuota,
};

async function releaseBestEffort(
  deps: QuotaReservationDeps,
  userId: string,
  requestId: string
): Promise<void> {
  try {
    const outcome = await deps.release({ userId, requestId });
    if (!outcome.ok) {
      logStructuredEvent('quota.release_failed', outcome.reason, { requestId });
    }
  } catch {
    // The clients never throw by contract; if an injected dep ever does, log
    // the closed category and still let the original error propagate.
    logStructuredEvent('quota.release_failed', 'exception', { requestId });
  }
}

export async function runWithQuotaReservation<T>(
  input: RunWithQuotaReservationInput<T>
): Promise<T> {
  if (input.signal?.aborted) {
    throw new DOMException('signal aborted before quota reservation', 'AbortError');
  }

  const deps: QuotaReservationDeps = { ...defaultDeps, ...input.deps };

  const reserved = await deps.reserve({
    userId: input.userId,
    requestId: input.requestId,
    amount: input.amount,
  });
  if (!reserved.ok) {
    throw new QuotaReservationError(reserved.reason);
  }

  try {
    return await input.work();
  } catch (err) {
    await releaseBestEffort(deps, input.userId, input.requestId);
    throw err;
  }
}
