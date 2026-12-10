// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistedState } from '@/lib/storage';

const state: PersistedState = {
  lang: 'en',
  darkMode: true,
  sessions: [
    {
      id: 'session-1',
      title: 'Before purge',
      mode: 'agent',
      modelId: 'auto',
      repo: 'owner/repo',
      branch: 'main',
      createdAt: '2026-12-09T00:00:00.000Z',
      updatedAt: '2026-12-09T00:00:00.000Z',
      messages: [],
      files: [],
      terminalLogs: [],
    },
  ],
  activeSessionId: 'session-1',
  connectors: [],
  apiSettings: { provider: 'auto', apiKey: '', baseUrl: '', customModel: '' },
  ownerToken: 'owner-token-123456789',
  councilDecisions: [],
};

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('purge generation', () => {
  it('captures one deterministic generation for the document lifetime', async () => {
    localStorage.setItem('celasay_arena_purge_generation_v1', '4');
    const generation = await import('@/lib/purgeGeneration');

    expect(generation.capturePurgeGeneration()).toBe(4);
    expect(generation.capturePurgeGeneration()).toBe(4);
    expect(generation.getCurrentPurgeGeneration()).toBe(4);
  });

  it('observes a newer cross-tab generation without refreshing its capture', async () => {
    localStorage.setItem('celasay_arena_purge_generation_v1', '7');
    const generation = await import('@/lib/purgeGeneration');
    const captured = generation.capturePurgeGeneration();

    localStorage.setItem(generation.PURGE_GENERATION_KEY, '8');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: generation.PURGE_GENERATION_KEY,
        oldValue: '7',
        newValue: '8',
        storageArea: localStorage,
      })
    );

    expect(generation.getCurrentPurgeGeneration()).toBe(8);
    expect(generation.capturePurgeGeneration()).toBe(captured);
    expect(generation.isPurgeGenerationCurrent(captured)).toBe(false);
  });

  it('advances monotonically while deliberately making the calling document stale', async () => {
    const generation = await import('@/lib/purgeGeneration');
    const captured = generation.capturePurgeGeneration();

    expect(generation.advancePurgeGenerationAfterVerified()).toEqual({
      ok: true,
      generation: 1,
    });
    expect(localStorage.getItem(generation.PURGE_GENERATION_KEY)).toBe('1');
    expect(generation.capturePurgeGeneration()).toBe(captured);
    expect(generation.isPurgeGenerationCurrent(captured)).toBe(false);
  });
});

describe('generation-tagged browser persistence', () => {
  it('writes and loads state only at its captured current generation', async () => {
    const generation = await import('@/lib/purgeGeneration');
    const storage = await import('@/lib/storage');
    const captured = generation.capturePurgeGeneration();

    expect(storage.savePersistedState(state, captured)).toEqual({ ok: true });
    expect(JSON.parse(localStorage.getItem(storage.STORAGE_KEY) ?? '{}')).toMatchObject({
      purgeGeneration: 0,
      activeSessionId: 'session-1',
    });
    expect(storage.loadPersistedState([], captured)?.sessions[0].id).toBe('session-1');
  });

  it('rejects a stale tab before any state or owner-token localStorage write', async () => {
    const generation = await import('@/lib/purgeGeneration');
    const storage = await import('@/lib/storage');
    const captured = generation.capturePurgeGeneration();
    expect(generation.advancePurgeGenerationAfterVerified().ok).toBe(true);

    localStorage.removeItem(storage.OWNER_TOKEN_KEY);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    setItem.mockClear();

    expect(storage.savePersistedState(state, captured)).toEqual({
      ok: false,
      error: 'stale-purge-generation',
    });
    storage.getOrCreateOwnerToken(captured);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.getItem(storage.STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(storage.OWNER_TOKEN_KEY)).toBeNull();
  });

  it('does not hydrate pre-purge state in a fresh document at the new generation', async () => {
    let generation = await import('@/lib/purgeGeneration');
    let storage = await import('@/lib/storage');
    const oldGeneration = generation.capturePurgeGeneration();
    expect(storage.savePersistedState(state, oldGeneration).ok).toBe(true);
    expect(generation.advancePurgeGenerationAfterVerified().ok).toBe(true);

    // A module reset models a reload/new tab: it captures generation one, but
    // the local workspace is still tagged as generation zero.
    vi.resetModules();
    generation = await import('@/lib/purgeGeneration');
    storage = await import('@/lib/storage');
    const freshGeneration = generation.capturePurgeGeneration();

    expect(freshGeneration).toBe(1);
    expect(storage.loadPersistedState([], freshGeneration)).toBeNull();
  });
});
