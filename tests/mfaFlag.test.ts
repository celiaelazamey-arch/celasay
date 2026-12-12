import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mfaFlagState, isMfaEnabled, __resetMfaFlagCache, MFA_KILL_ENV, MFA_KILL_REDIS_KEY, MAX_KILL_TTL_SECONDS } from '@/lib/mfaFlag';

/**
 * A kill switch that needs a redeploy is not a kill switch. These tests pin the
 * three sources in priority order and the deliberate fail-open when the store
 * holding the switch cannot be read.
 */

const ENV_BASE = {
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'token',
};

function redisStub(get: () => Promise<unknown>, ttl: () => Promise<unknown> = async () => 600) {
  return (() => ({ get, ttl })) as never;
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

  it('disables when the Redis key exists with a bounded TTL, and reports the source', async () => {
    const get = vi.fn(async () => '1');
    const ttl = vi.fn(async () => 600);
    const state = await mfaFlagState(ENV_BASE, redisStub(get, ttl));
    expect(state).toEqual({ enabled: false, source: 'redis' });
    expect(get).toHaveBeenCalledWith(MFA_KILL_REDIS_KEY);
    expect(ttl).toHaveBeenCalledWith(MFA_KILL_REDIS_KEY);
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

  it('does not hold a disabled decision longer than an enabled one', async () => {
    // The 30s window was a hole: re-enabling MFA left up to half a minute in
    // which a factor holder was not asked for AAL2. One window for both.
    const get = vi.fn(async () => '1');
    const t0 = 1_000_000;
    await mfaFlagState(ENV_BASE, redisStub(get), t0);
    const stillCached = await mfaFlagState(ENV_BASE, redisStub(get), t0 + 4_000);
    expect(stillCached).toEqual({ enabled: false, source: 'cache' });
    const refreshed = await mfaFlagState(ENV_BASE, redisStub(get), t0 + 6_000);
    expect(refreshed.source).toBe('redis');
    expect(get).toHaveBeenCalledTimes(2);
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

describe('a global off-switch must expire by itself', () => {
  beforeEach(() => __resetMfaFlagCache());
  afterEach(() => vi.unstubAllEnvs());

  const withTtl = (ttl: number) =>
    mfaFlagState(ENV_BASE, redisStub(async () => '1', async () => ttl));

  it('honours a key whose TTL is inside the cap', async () => {
    expect(await withTtl(600)).toEqual({ enabled: false, source: 'redis' });
  });

  it('ignores a key that never expires (Redis returns -1)', async () => {
    // This is the forgotten-disable case the cap exists to prevent.
    expect(await withTtl(-1)).toEqual({ enabled: true, source: 'redis' });
  });

  it('ignores a key asking for longer than the cap', async () => {
    expect(await withTtl(MAX_KILL_TTL_SECONDS + 1)).toEqual({ enabled: true, source: 'redis' });
  });

  it('ignores an already-expired key (Redis returns -2)', async () => {
    expect(await withTtl(-2)).toEqual({ enabled: true, source: 'redis' });
  });

  it('caps the window at two hours', () => {
    expect(MAX_KILL_TTL_SECONDS).toBe(2 * 60 * 60);
  });
});

describe('an operator who forgets EX gets told the exact command', () => {
  beforeEach(() => __resetMfaFlagCache());
  afterEach(() => vi.unstubAllGlobals());

  it('logs a copy-pasteable fix when the key has no expiry', async () => {
    const lines: string[] = [];
    vi.stubGlobal('console', { ...console, error: (m: string) => lines.push(m) });
    const state = await mfaFlagState(ENV_BASE, redisStub(async () => '1', async () => -1));
    expect(state.enabled).toBe(true);
    expect(lines.join('\n')).toContain('SET celasay:mfa:disabled 1 EX 7200');
  });
});
