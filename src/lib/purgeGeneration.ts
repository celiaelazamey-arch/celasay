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

let capturedGeneration: PurgeGeneration | null = null;
let observedGeneration: PurgeGeneration = 0;
let observingStorage = false;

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

function readStoredGeneration(): PurgeGeneration {
  const storage = browserStorage();
  if (!storage) return observedGeneration;
  try {
    return parseGeneration(storage.getItem(PURGE_GENERATION_KEY)) ?? 0;
  } catch {
    return observedGeneration;
  }
}

function observeGeneration(generation: PurgeGeneration): void {
  // Generations written by this application only increase. Keeping the
  // greatest observed value makes a delayed/cleared storage event fail closed
  // for a document that has already seen a verified purge.
  observedGeneration = Math.max(observedGeneration, generation);
}

function ensureCrossTabObservation(): void {
  if (typeof window === 'undefined') return;
  observeGeneration(readStoredGeneration());
  if (observingStorage) return;

  window.addEventListener('storage', (event) => {
    if (event.key !== PURGE_GENERATION_KEY) return;
    const next = parseGeneration(event.newValue);
    if (next !== null) observeGeneration(next);
  });
  observingStorage = true;
}

/** Capture this document's immutable generation. Repeated calls are stable. */
export function capturePurgeGeneration(): PurgeGeneration {
  // Do not capture during SSR: a server module instance must never pin all
  // later browser work to generation zero.
  if (typeof window === 'undefined') return 0;
  ensureCrossTabObservation();
  if (capturedGeneration === null) capturedGeneration = observedGeneration;
  return capturedGeneration;
}

/** Return the greatest valid generation this document can currently observe. */
export function getCurrentPurgeGeneration(): PurgeGeneration {
  ensureCrossTabObservation();
  observeGeneration(readStoredGeneration());
  return observedGeneration;
}

/** True only while a captured document generation is still current. */
export function isPurgeGenerationCurrent(generation: PurgeGeneration): boolean {
  return (
    Number.isSafeInteger(generation) &&
    generation >= 0 &&
    generation === getCurrentPurgeGeneration()
  );
}

/**
 * Advance only from the server-verified purge callback. This deliberately does
 * not update `capturedGeneration`: all already-open documents become stale and
 * cannot restore their in-memory pre-purge data.
 */
export function advancePurgeGenerationAfterVerified(): AdvancePurgeGenerationResult {
  ensureCrossTabObservation();
  const current = getCurrentPurgeGeneration();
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
    storage.setItem(PURGE_GENERATION_KEY, String(next));
    observeGeneration(next);
    return { ok: true, generation: next };
  } catch {
    return {
      ok: false,
      generation: current,
      error: 'purge-generation-storage-unavailable',
    };
  }
}
