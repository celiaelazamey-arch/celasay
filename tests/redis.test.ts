import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getRedis,
  isRedisConfigured,
  isValidUpstashRestUrl,
  resolveUpstashCredentials,
} from '@/lib/redis';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function clearUpstashEnv() {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  vi.stubEnv('KV_REST_API_URL', '');
  vi.stubEnv('KV_REST_API_TOKEN', '');
}

function restReply(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('lib/redis — shared Upstash client (upstash-redis-js skill)', () => {
  it('is safe to import & call without env vars (returns null, never throws at build time)', () => {
    clearUpstashEnv();
    expect(getRedis()).toBeNull();
    expect(isRedisConfigured()).toBe(false);
  });

  it('returns a cached singleton per credential pair and rebuilds on rotation', () => {
    clearUpstashEnv();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://shared-one.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'tok-one');

    const a = getRedis();
    const b = getRedis();
    expect(a).not.toBeNull();
    expect(a).toBe(b);

    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'tok-two');
    const c = getRedis();
    expect(c).not.toBeNull();
    expect(c).not.toBe(a);
    expect(getRedis()).toBe(c);
  });

  it('sends authenticated REST requests with no-store cache and native JSON auto-serialization', async () => {
    clearUpstashEnv();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://shared-rest.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'secret-rest-token');

    const store = new Map<string, string>();
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      // Default enableAutoPipelining: true -> POST /pipeline with [[cmd, ...args], ...]
      const commands = JSON.parse(String(init?.body ?? '[]')) as [string, ...string[]][];
      const results = commands.map(([cmd, key, ...rest]) => {
        if (cmd.toLowerCase() === 'set') {
          store.set(key, rest[0]);
          return { result: 'OK' };
        }
        if (cmd.toLowerCase() === 'get') {
          return { result: store.get(key) ?? null };
        }
        throw new Error(`Unexpected command at ${url}: ${cmd}`);
      });
      return restReply(results);
    });
    vi.stubGlobal('fetch', fetchMock);

    const redis = getRedis();
    expect(redis).not.toBeNull();
    const payload = { project: 'celasay', year: 2027, ok: true };

    await redis!.set('celasay:test:doc', payload, { ex: 60 });
    const [setUrl, setInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(setUrl).toBe('https://shared-rest.upstash.io/pipeline');
    expect(setInit.cache).toBe('no-store');
    expect(new Headers(setInit.headers).get('authorization')).toBe('Bearer secret-rest-token');

    // Native object back without manual JSON.parse (skill best practice).
    const read = await redis!.get<typeof payload>('celasay:test:doc');
    expect(read).toEqual(payload);
  });

  it('reads Vercel Marketplace KV_REST_API_* via the same client', async () => {
    clearUpstashEnv();
    vi.stubEnv('KV_REST_API_URL', 'https://marketplace-kv.upstash.io');
    vi.stubEnv('KV_REST_API_TOKEN', 'kv-tok');

    const fetchMock = vi.fn().mockResolvedValue(restReply([{ result: 'PONG' }]));
    vi.stubGlobal('fetch', fetchMock);

    const redis = getRedis();
    expect(isRedisConfigured()).toBe(true);
    await expect(redis!.ping()).resolves.toBe('PONG');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://marketplace-kv.upstash.io/pipeline');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer kv-tok');
  });

  it('refuses rediss:// URLs with a single warning and no client', () => {
    clearUpstashEnv();
    const env = {
      UPSTASH_REDIS_REST_URL: 'rediss://default:pw@db.upstash.io:6379',
      UPSTASH_REDIS_REST_TOKEN: 'pw',
    };
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(getRedis(env)).toBeNull();
    expect(getRedis(env)).toBeNull();
    expect(isRedisConfigured(env)).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('REST API https://'));
  });

  it('validates REST URL schemes & credential precedence (same contract as Redis.fromEnv)', () => {
    expect(isValidUpstashRestUrl('https://celasay-ratelimit.upstash.io')).toBe(true);
    expect(isValidUpstashRestUrl('http://localhost:8079')).toBe(true);
    expect(isValidUpstashRestUrl('redis://localhost:6379')).toBe(false);
    expect(isValidUpstashRestUrl('http://public.upstash.io')).toBe(false);

    expect(
      resolveUpstashCredentials({
        UPSTASH_REDIS_REST_URL: 'https://explicit.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'explicit',
        KV_REST_API_URL: 'https://fallback.upstash.io',
        KV_REST_API_TOKEN: 'fallback',
      })
    ).toEqual({ url: 'https://explicit.upstash.io', token: 'explicit' });
  });
});
