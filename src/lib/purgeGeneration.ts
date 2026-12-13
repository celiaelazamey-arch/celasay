/**
 * Browser-local purge generation guard.
 *
 * A document captures one immutable generation for its lifetime. After a
 * server-verified purge, the stored generation advances; every document that
 * was already open (including the one that requested the purge) is then stale
 * and must not persist its pre-purge state. A reload/new tab captures the new
 * generation, while generation-tagged local state from before the purge is
 * rejected by storage.ts.
 */

export const PURGE_GENERATION_KEY = 'celasay_arena_purge_generation_v1';

export type PurgeGeneration = number;

export interface AdvancePurgeGenerationResult {
  ok: boolean;
  generation: PurgeGeneration;
  error?: 'purge-generation-storage-unavailable' | 'purge-generation-exhausted';
}

// A purge in one account must not invalidate another account's workspace.
const captures = new Map<string, number>();
const observed = new Map<string, number>();
let observingStorage = false;
function generationKey(account?: string) {
  return account === undefined ? PURGE_GENERATION_KEY : `celasay:v2:${encodeURIComponent(account)}:generation`;
}

function parseGeneration(value: string | null): PurgeGeneration | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function browserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readStoredGeneration(key: string): PurgeGeneration {
  const storage = browserStorage();
  if (!storage) return observed.get(key) ?? 0;
  try {
    return parseGeneration(storage.getItem(key)) ?? 0;
  } catch {
    return observed.get(key) ?? 0;
  }
}

function observeGeneration(key: string, generation: PurgeGeneration): void {
  // Generations written by this application only increase. Keeping the
  // greatest observed value makes a delayed/cleared storage event fail closed
  // for a document that has already seen a verified purge.
  observed.set(key, Math.max(observed.get(key) ?? 0, generation));
}

function ensureCrossTabObservation(key: string): void {
  if (typeof window === 'undefined') return;
  observeGeneration(key, readStoredGeneration(key));
  if (observingStorage) return;

  window.addEventListener('storage', (event) => {
    if (!event.key || !observed.has(event.key)) return;
    const next = parseGeneration(event.newValue);
    if (next !== null) observeGeneration(event.key, next);
  });
  observingStorage = true;
}

/** Capture this document's immutable generation. Repeated calls are stable. */
export function capturePurgeGeneration(account?: string): PurgeGeneration {
  // Do not capture during SSR: a server module instance must never pin all
  // later browser work to generation zero.
  if (typeof window === 'undefined') return 0;
  const key = generationKey(account);
  ensureCrossTabObservation(key);
  if (!captures.has(key)) captures.set(key, observed.get(key) ?? 0);
  return captures.get(key)!;
}

/** Return the greatest valid generation this document can currently observe. */
export function getCurrentPurgeGeneration(account?: string): PurgeGeneration {
  const key = generationKey(account);
  ensureCrossTabObservation(key);
  return observed.get(key) ?? 0;
}

/** True only while a captured document generation is still current. */
export function isPurgeGenerationCurrent(generation: PurgeGeneration, account?: string): boolean {
  return (
    Number.isSafeInteger(generation) &&
    generation >= 0 &&
    generation === getCurrentPurgeGeneration(account)
  );
}

/**
 * Advance only from the server-verified purge callback. This deliberately does
 * not update `capturedGeneration`: all already-open documents become stale and
 * cannot restore their in-memory pre-purge data.
 */
export function advancePurgeGenerationAfterVerified(account?: string): AdvancePurgeGenerationResult {
  const key = generationKey(account);
  ensureCrossTabObservation(key);
  const current = getCurrentPurgeGeneration(account);
  if (current >= Number.MAX_SAFE_INTEGER) {
    return { ok: false, generation: current, error: 'purge-generation-exhausted' };
  }

  const storage = browserStorage();
  if (!storage) {
    return {
      ok: false,
      generation: current,
      error: 'purge-generation-storage-unavailable',
    };
  }

  const next = current + 1;
  try {
    storage.setItem(key, String(next));
    observeGeneration(key, next);
    return { ok: true, generation: next };
  } catch {
    return {
      ok: false,
      generation: current,
      error: 'purge-generation-storage-unavailable',
    };
  }
}
