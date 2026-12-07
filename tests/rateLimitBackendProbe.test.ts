import { describe, expect, it } from 'vitest';
import { probeBackend, validateConfig } from '../tools/rateLimitBackendProbe.mjs';

const config = { url: 'https://redis.example.test', token: 'secret-token' };
const key = 'celasay:rl:20:60000:signin:user:123';
function fakeRedis(scan: unknown, ttl: unknown = 60000) {
  const commands: unknown[][] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const args = JSON.parse(String(init.body));
    commands.push(args);
    return Response.json({ result: args[0] === 'SCAN' ? scan : ttl });
  };
  return { fetchImpl: fetchImpl as unknown as typeof fetch, commands };
}

describe('rate limit backend observation', () => {
  it('requires confirmation and credentials and refuses remote plain HTTP', () => {
    expect(validateConfig({}, false)).toBe('confirmation-required');
    expect(validateConfig({}, true)).toBe('credentials-missing');
    expect(validateConfig({ UPSTASH_REDIS_REST_URL: 'http://example.com', UPSTASH_REDIS_REST_TOKEN: 'x' }, true)).toBe('invalid-rest-url');
    expect(validateConfig({ KV_REST_API_URL: 'https://redis.example.test', KV_REST_API_TOKEN: 'x' }, true)).toEqual({ url: 'https://redis.example.test', token: 'x' });
  });

  it('observes a matching live key using only SCAN and PTTL without leaking the key', async () => {
    const redis = fakeRedis(['0', [key]], 1000);
    const result = await probeBackend(config, redis.fetchImpl);
    expect(result).toMatchObject({ ok: true, observedKeys: 1, activeKeys: 1, scanTruncated: false });
    expect(redis.commands.map(c => c[0])).toEqual(['SCAN', 'PTTL']);
    expect(JSON.stringify(result)).not.toContain(key);
    expect(JSON.stringify(result)).not.toContain(config.token);
  });

  it('does not claim success without a matching live key', async () => {
    expect(await probeBackend(config, fakeRedis(['0', []]).fetchImpl)).toMatchObject({ ok: false, observedKeys: 0 });
    expect(await probeBackend(config, fakeRedis(['0', [key]], -2).fetchImpl)).toMatchObject({ ok: false, vanishedKeys: 1 });
    expect(await probeBackend(config, fakeRedis(['0', [key]], -1).fetchImpl)).toMatchObject({ ok: false, invalidKeys: 1 });
    expect(await probeBackend(config, fakeRedis(['0', [key]], 121002).fetchImpl)).toMatchObject({ ok: false, invalidKeys: 1 });
  });

  it('caps scans and reports truncation, without reporting identities', async () => {
    const keys = Array.from({ length: 60 }, (_, i) => `celasay:rl:20:60000:private-${i}`);
    const result = await probeBackend(config, fakeRedis(['1', keys], 1000).fetchImpl);
    expect(result).toMatchObject({ ok: true, observedKeys: 50, activeKeys: 50, scanTruncated: true });
    expect(JSON.stringify(result)).not.toContain('private-');
  });

  it('fails closed on malformed responses and network errors without echoing them', async () => {
    expect(await probeBackend(config, fakeRedis(['0', ['other-key']]).fetchImpl)).toMatchObject({ ok: false, error: 'redis-probe-failed' });
    const fetchImpl = async () => { throw new Error('secret-token key and hostname'); };
    const result = await probeBackend(config, fetchImpl as unknown as typeof fetch);
    expect(result).toMatchObject({ ok: false, error: 'redis-probe-failed' });
    expect(JSON.stringify(result)).not.toContain('secret-token');
  });
});
