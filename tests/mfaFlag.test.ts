import { afterEach, describe, expect, it, vi } from 'vitest';
import { mfaFlagState, isMfaEnabled, MFA_KILL_ENV, MFA_KILL_REDIS_KEY } from '@/lib/mfaFlag';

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

  it('fails open — never takes sign-in down — when Redis throws', async () => {
    const state = await mfaFlagState(ENV_BASE, redisStub(async () => {
      throw new Error('ECONNRESET');
    }));
    expect(state).toEqual({ enabled: true, source: 'default' });
  });

  it('fails open when Upstash is not configured at all', async () => {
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
