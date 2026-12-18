import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  clientKey,
  rateLimit,
  enforceRateLimit,
  isPrivateOrLocalHost,
  isDistributedRateLimitConfigured,
  isValidUpstashRestUrl,
  resolveUpstashCredentials,
} from '@/lib/rateLimit';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Real Upstash REST reply: single command → {result}; /pipeline → [{result}, ...]. */
function upstashFetch(nextResult: () => unknown, status = 200) {
  return vi.fn().mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (status !== 200) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const parsed = JSON.parse(String(init?.body ?? '[]'));
    const body = Array.isArray(parsed)
      ? parsed.map(() => ({ result: nextResult() }))
      : { result: nextResult() };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function bearerOf(init?: RequestInit): string | null {
  return new Headers(init?.headers).get('authorization');
}

const uniqueKey = () => `upstash-test-${Math.random().toString(36).slice(2)}`;

describe('rateLimit', () => {
  it('allows up to the limit, then blocks with a retry hint', () => {
    const key = `test-allow-${Math.random().toString(36).slice(2)}`;
    for (let i = 0; i < 3; i += 1) {
      expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    }
    const blocked = rateLimit(key, 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it('tracks different keys independently', () => {
    const a = `test-a-${Math.random().toString(36).slice(2)}`;
    const b = `test-b-${Math.random().toString(36).slice(2)}`;
    for (let i = 0; i < 2; i += 1) rateLimit(a, 1, 60_000);
    expect(rateLimit(a, 1, 60_000).ok).toBe(false);
    expect(rateLimit(b, 1, 60_000).ok).toBe(true);
  });

  it('resets after the window expires', async () => {
    const key = `test-window-${Math.random().toString(36).slice(2)}`;
    expect(rateLimit(key, 1, 30).ok).toBe(true);
    expect(rateLimit(key, 1, 30).ok).toBe(false);
    await new Promise((r) => setTimeout(r, 45));
    expect(rateLimit(key, 1, 30).ok).toBe(true);
  });
});

describe('clientKey (rate-limit identity — spoof-resistant)', () => {
  const req = (headers: Record<string, string>) => new Request('https://celasay.pro/api/agent', { headers });

  it('prefers x-real-ip over x-forwarded-for when both are present', () => {
    const key = clientKey(
      req({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '1.2.3.4, 203.0.113.9' })
    );
    expect(key).toBe('203.0.113.9');
  });

  it('uses the last x-forwarded-for hop, not the client-supplied first entry', () => {
    // The left-most value is whatever the caller typed; the right-most is the
    // address our own edge recorded. Keying on the first lets an attacker
    // rotate a header and mint a fresh quota on every request.
    const key = clientKey(req({ 'x-forwarded-for': '1.2.3.4, 10.0.0.7' }));
    expect(key).toBe('10.0.0.7');
  });

  it('rotating the spoofable first entry cannot change the key', () => {
    const a = clientKey(req({ 'x-forwarded-for': '1.1.1.1, 198.51.100.4' }));
    const b = clientKey(req({ 'x-forwarded-for': '2.2.2.2, 198.51.100.4' }));
    const c = clientKey(req({ 'x-forwarded-for': '3.3.3.3, 198.51.100.4' }));
    expect(a).toBe('198.51.100.4');
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('trims whitespace and ignores empty hops', () => {
    expect(clientKey(req({ 'x-forwarded-for': '  1.2.3.4 ,  10.0.0.7  ' }))).toBe('10.0.0.7');
    expect(clientKey(req({ 'x-forwarded-for': '1.2.3.4, , ' }))).toBe('1.2.3.4');
    expect(clientKey(req({ 'x-real-ip': '  203.0.113.9  ' }))).toBe('203.0.113.9');
  });

  it('falls back to a single honest unknown bucket when no address header exists', () => {
    expect(clientKey(req({}))).toBe('unknown');
    expect(clientKey(req({ 'x-forwarded-for': ' , ', 'x-real-ip': '   ' }))).toBe('unknown');
  });

  it('caps the key at 64 characters so a long header cannot bloat a Redis key', () => {
    const long = 'a'.repeat(120);
    expect(clientKey(req({ 'x-real-ip': long }))).toHaveLength(64);
    expect(clientKey(req({ 'x-forwarded-for': `1.2.3.4, ${long}` }))).toHaveLength(64);
  });
});

describe('isPrivateOrLocalHost (SSRF guard)', () => {
  it('blocks loopback, private ranges and cloud-metadata hosts', () => {
    expect(isPrivateOrLocalHost('localhost')).toBe(true);
    expect(isPrivateOrLocalHost('LOCALHOST')).toBe(true);
    expect(isPrivateOrLocalHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrLocalHost('10.1.2.3')).toBe(true);
    expect(isPrivateOrLocalHost('192.168.0.10')).toBe(true);
    expect(isPrivateOrLocalHost('172.16.31.1')).toBe(true);
    expect(isPrivateOrLocalHost('169.254.169.254')).toBe(true);
    expect(isPrivateOrLocalHost('metadata.google.internal')).toBe(true);
    expect(isPrivateOrLocalHost('router.local')).toBe(true);
    expect(isPrivateOrLocalHost('::1')).toBe(true);
  });

  it('allows public hosts', () => {
    expect(isPrivateOrLocalHost('api.openai.com')).toBe(false);
    expect(isPrivateOrLocalHost('openrouter.ai')).toBe(false);
    expect(isPrivateOrLocalHost('8.8.8.8')).toBe(false);
    expect(isPrivateOrLocalHost('172.32.0.1')).toBe(false); // just outside RFC1918
  });
});

describe('Upstash credential resolution & REST URL validation', () => {
  it('prefers UPSTASH_REDIS_REST_* and falls back to Vercel Marketplace KV_REST_API_*', () => {
    expect(
      resolveUpstashCredentials({
        KV_REST_API_URL: 'https://kv-db.upstash.io',
        KV_REST_API_TOKEN: 'kv-token',
      })
    ).toEqual({ url: 'https://kv-db.upstash.io', token: 'kv-token' });

    expect(
      resolveUpstashCredentials({
        UPSTASH_REDIS_REST_URL: '  https://primary.upstash.io  ',
        UPSTASH_REDIS_REST_TOKEN: ' primary-token ',
        KV_REST_API_URL: 'https://kv-db.upstash.io',
        KV_REST_API_TOKEN: 'kv-token',
      })
    ).toEqual({ url: 'https://primary.upstash.io', token: 'primary-token' });

    expect(resolveUpstashCredentials({ UPSTASH_REDIS_REST_URL: 'https://only-url.upstash.io' })).toBeNull();
    expect(resolveUpstashCredentials({})).toBeNull();
  });

  it('accepts https REST URLs (and localhost http for dev), rejects rediss:// and remote http', () => {
    expect(isValidUpstashRestUrl('https://usw1-apt-bird-12345.upstash.io')).toBe(true);
    expect(isValidUpstashRestUrl('http://localhost:8079')).toBe(true);
    expect(isValidUpstashRestUrl('http://127.0.0.1:8079')).toBe(true);
    expect(isValidUpstashRestUrl('rediss://default:pw@db.upstash.io:6379')).toBe(false);
    expect(isValidUpstashRestUrl('redis://localhost:6379')).toBe(false);
    expect(isValidUpstashRestUrl('http://db.upstash.io')).toBe(false);
    expect(isValidUpstashRestUrl('not-a-url')).toBe(false);
  });

  it('reports distributedRateLimit configured for both UPSTASH_* and KV_*, false for rediss://', () => {
    expect(
      isDistributedRateLimitConfigured({
        UPSTASH_REDIS_REST_URL: 'https://db.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'tok',
      })
    ).toBe(true);
    expect(
      isDistributedRateLimitConfigured({
        KV_REST_API_URL: 'https://kv.upstash.io',
        KV_REST_API_TOKEN: 'tok',
      })
    ).toBe(true);
    expect(
      isDistributedRateLimitConfigured({
        UPSTASH_REDIS_REST_URL: 'rediss://default:pw@db.upstash.io:6379',
        UPSTASH_REDIS_REST_TOKEN: 'tok',
      })
    ).toBe(false);
  });
});

describe('enforceRateLimit (Upstash distributed backend)', () => {
  it('uses per-instance memory when Upstash env vars are absent', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await enforceRateLimit(uniqueKey(), 5, 60_000);
    expect(res).toMatchObject({ ok: true, remaining: 4, backend: 'memory' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('enforces the real sliding-window pipeline over Upstash REST and computes retryAfterSec', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://db-live.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'live-token');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');

    const results = [[14, 15], [-1, 15]]; // allowed (14 remaining), then over limit
    const fetchMock = upstashFetch(() => results.shift() ?? [-1, 15]);
    vi.stubGlobal('fetch', fetchMock);

    const key = uniqueKey();
    const allowed = await enforceRateLimit(key, 15, 60_000);
    expect(allowed).toEqual({ ok: true, remaining: 14, retryAfterSec: 0, backend: 'upstash' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('https://db-live.upstash.io/');
    expect(bearerOf(fetchMock.mock.calls[0][1])).toBe('Bearer live-token');

    const blocked = await enforceRateLimit(`${key}-other`, 15, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.backend).toBe('upstash');
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it('uses Vercel Marketplace KV_REST_API_* when UPSTASH_REDIS_REST_* are not set', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', 'https://vercel-kv.upstash.io');
    vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');

    const fetchMock = upstashFetch(() => [9, 10]);
    vi.stubGlobal('fetch', fetchMock);

    const res = await enforceRateLimit(uniqueKey(), 10, 60_000);
    expect(res).toMatchObject({ ok: true, remaining: 9, backend: 'upstash' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('https://vercel-kv.upstash.io/');
    expect(bearerOf(fetchMock.mock.calls[0][1])).toBe('Bearer kv-secret');
  });

  it('rebuilds the Redis client when credentials rotate instead of reusing stale tokens', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://db-one.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token-one');
    const fetchMock = upstashFetch(() => [4, 5]);
    vi.stubGlobal('fetch', fetchMock);

    await enforceRateLimit(uniqueKey(), 5, 60_000);
    expect(String(fetchMock.mock.calls[0][0])).toContain('https://db-one.upstash.io/');
    expect(bearerOf(fetchMock.mock.calls[0][1])).toBe('Bearer token-one');

    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://db-two.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token-two');
    await enforceRateLimit(uniqueKey(), 5, 60_000);

    const lastCall = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    expect(String(lastCall[0])).toContain('https://db-two.upstash.io/');
    expect(bearerOf(lastCall[1])).toBe('Bearer token-two');
  });

  it('rejects rediss:// TLS strings without calling fetch and enforces the local guard', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'rediss://default:pw@db.upstash.io:6379');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'pw');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const key = uniqueKey();
    const first = await enforceRateLimit(key, 1, 60_000);
    const second = await enforceRateLimit(key, 1, 60_000);
    expect(first).toMatchObject({ ok: true, backend: 'memory-fallback' });
    expect(second).toMatchObject({ ok: false, backend: 'memory-fallback' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('REST API https://'));
  });

  it('falls back to enforcing local memory on Upstash 401 (wrong token)', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://bad-token.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'wrong');
    vi.stubGlobal('fetch', upstashFetch(() => null, 401));

    const key = uniqueKey();
    const first = await enforceRateLimit(key, 1, 60_000);
    const second = await enforceRateLimit(key, 1, 60_000);
    expect(first).toMatchObject({ ok: true, remaining: 0, backend: 'memory-fallback' });
    expect(second).toMatchObject({ ok: false, backend: 'memory-fallback' });
    expect(second.retryAfterSec).toBeGreaterThan(0);
  });

  it('never fails open on Upstash timeout: falls back at 2.5s and still blocks over-limit traffic', async () => {
    vi.useFakeTimers();
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://slow.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'tok');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise(() => {})));

    const key = uniqueKey();
    const p1 = enforceRateLimit(key, 1, 60_000);
    await vi.advanceTimersByTimeAsync(2500);
    const first = await p1;
    expect(first).toMatchObject({ ok: true, backend: 'memory-fallback' });

    const p2 = enforceRateLimit(key, 1, 60_000);
    await vi.advanceTimersByTimeAsync(2500);
    const second = await p2;
    expect(second).toMatchObject({ ok: false, remaining: 0, backend: 'memory-fallback' });
  });
});