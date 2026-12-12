import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mfaFlagState, isMfaEnabled, __resetMfaFlagCache, MFA_KILL_ENV, MFA_KILL_REDIS_KEY } from '@/lib/mfaFlag';

/**
 * A kill switch that needs a redeploy is not a kill switch. These tests pin the
 * three sources in priority order and the deliberate fail-open when the store
 * holding the switch cannot be read.
 */

const ENV_BASE = {
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'token',
};

function redisStub(get: () => Promise<unknown>) {
  return (() => ({ get })) as never;
}

describe('MFA runtime flag', () => {
  beforeEach(() => __resetMfaFlagCache());
  afterEach(() => vi.unstubAllEnvs());

  it('disables on the environment variable even when Redis says enabled', async () => {
    const state = await mfaFlagState(
      { ...ENV_BASE, [MFA_KILL_ENV]: '1' },
      redisStub(async () => null)
    );
    expect(state).toEqual({ enabled: false, source: 'env' });
  });

  it('accepts true as well as 1 for the environment switch', async () => {
    const state = await mfaFlagState({ ...ENV_BASE, [MFA_KILL_ENV]: 'true' }, redisStub(async () => null));
    expect(state.enabled).toBe(false);
  });

  it('stays enabled when the environment switch holds anything else', async () => {
    for (const value of ['0', 'false', 'yes', '', 'disabled']) {
      const state = await mfaFlagState(
        { ...ENV_BASE, [MFA_KILL_ENV]: value },
        (() => null) as never
      );
      // Redis unreachable -> default; the point is only that the env value did
      // not disable the feature.
      expect(state.enabled).toBe(true);
    }
  });

  it('disables when the Redis key exists, and reports the source', async () => {
    const get = vi.fn(async () => '1');
    const state = await mfaFlagState(ENV_BASE, redisStub(get));
    expect(state).toEqual({ enabled: false, source: 'redis' });
    expect(get).toHaveBeenCalledWith(MFA_KILL_REDIS_KEY);
  });

  it('stays enabled when the Redis key is absent', async () => {
    const state = await mfaFlagState(ENV_BASE, redisStub(async () => null));
    expect(state).toEqual({ enabled: true, source: 'redis' });
  });

  it('enforces (fail-closed) when Redis throws', async () => {
    const state = await mfaFlagState(ENV_BASE, redisStub(async () => {
      throw new Error('ECONNRESET');
    }));
    expect(state).toEqual({ enabled: true, source: 'default' });
  });

  it('stays enabled when Upstash is not configured at all', async () => {
    const state = await mfaFlagState({}, redisStub(async () => '1'));
    expect(state).toEqual({ enabled: true, source: 'default' });
  });

  it('treats a slow store as unreadable rather than as a set key', async () => {
    // The store never answers within the read budget. This must not be mistaken
    // for "the kill key exists" — that would turn a slow Redis into a lockout.
    const state = await mfaFlagState(
      ENV_BASE,
      redisStub(() => new Promise(() => {}))
    );
    expect(state.enabled).toBe(true);
  });

  it('exposes a boolean helper for the hot path', async () => {
    expect(await isMfaEnabled({ ...ENV_BASE, [MFA_KILL_ENV]: '1' })).toBe(false);
    expect(await isMfaEnabled({})).toBe(true);
  });
});

describe('MFA flag parsing is deliberate about what counts as off', () => {
  beforeEach(() => __resetMfaFlagCache());
  afterEach(() => vi.unstubAllEnvs());

  it('treats TRUE, True and true with padding as off', async () => {
    for (const value of ['true', 'TRUE', 'True', ' true ']) {
      const state = await mfaFlagState({ ...ENV_BASE, [MFA_KILL_ENV]: value }, (() => null) as never);
      expect(state.enabled).toBe(false);
    }
  });

  it('does not treat every non-empty value as off', async () => {
    for (const value of ['0', 'no', 'false', 'off', 'disabled']) {
      const state = await mfaFlagState({ ...ENV_BASE, [MFA_KILL_ENV]: value }, (() => null) as never);
      expect(state.enabled).toBe(true);
    }
  });
});

describe('reading the switch is cheap and bounded', () => {
  beforeEach(() => __resetMfaFlagCache());
  afterEach(() => vi.unstubAllEnvs());

  it('serves a second read from cache instead of the store', async () => {
    const get = vi.fn(async () => null);
    const t0 = 1_000_000;
    await mfaFlagState(ENV_BASE, redisStub(get), t0);
    await mfaFlagState(ENV_BASE, redisStub(get), t0 + 1_000);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('re-reads after the enabled window (5s) expires', async () => {
    const get = vi.fn(async () => null);
    const t0 = 1_000_000;
    await mfaFlagState(ENV_BASE, redisStub(get), t0);
    await mfaFlagState(ENV_BASE, redisStub(get), t0 + 6_000);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('holds a disabled decision longer (30s) than an enabled one', async () => {
    const get = vi.fn(async () => '1');
    const t0 = 1_000_000;
    await mfaFlagState(ENV_BASE, redisStub(get), t0);
    const stillCached = await mfaFlagState(ENV_BASE, redisStub(get), t0 + 20_000);
    expect(stillCached).toEqual({ enabled: false, source: 'cache' });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('lets the environment switch bypass a cached enabled decision', async () => {
    const get = vi.fn(async () => null);
    const t0 = 1_000_000;
    await mfaFlagState(ENV_BASE, redisStub(get), t0);
    const killed = await mfaFlagState({ ...ENV_BASE, [MFA_KILL_ENV]: '1' }, redisStub(get), t0 + 1_000);
    expect(killed).toEqual({ enabled: false, source: 'env' });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('never caches an unreadable store', async () => {
    let calls = 0;
    const get = vi.fn(async () => {
      calls += 1;
      throw new Error('boom');
    });
    const t0 = 1_000_000;
    await mfaFlagState(ENV_BASE, redisStub(get), t0);
    await mfaFlagState(ENV_BASE, redisStub(get), t0 + 100);
    expect(calls).toBe(2);
  });
});
