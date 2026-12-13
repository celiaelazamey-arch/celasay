import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mfaFlagState, __resetMfaFlagCache, MFA_KILL_REDIS_KEY, MAX_KILL_TTL_SECONDS } from '@/lib/mfaFlag';
import { isRedisConfigured, getRedis } from '@/lib/redis';

/**
 * The kill switch against a REAL network store, not a mock.
 *
 * tools/upstashStub.mjs speaks the Upstash REST dialect over HTTP and keeps
 * real TTL semantics. The flag is imported unmodified; only the URL changes.
 * This is the closest thing to "tested against Redis" that a sandbox without
 * redis-server or docker can honestly claim — and what it proves is exactly
 * the part that was previously asserted only against stubs: that a key set
 * with EX disables, that a key set without EX is refused, and that the TTL
 * is read from the store rather than assumed.
 */

let child: ChildProcess;
let base: string;

beforeAll(async () => {
  // Port 0: the OS picks a free port and the stub prints it. A fixed port
  // collides with any leftover process, and the resulting ECONNREFUSED looks
  // like a product bug instead of test hygiene.
  child = spawn(process.execPath, ['tools/upstashStub.mjs', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('stub did not start')), 15_000);
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const match = out.match(/listening on (\d+)/);
      if (match) {
        base = `http://127.0.0.1:${match[1]}`;
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (!base) reject(new Error(`stub exited early with ${code}`));
    });
  });
}, 20_000);

afterAll(() => {
  child?.kill();
});

beforeEach(async () => {
  __resetMfaFlagCache();
  // Clear any key from a previous case through the same HTTP dialect.
  await fetch(`${base}/del/${MFA_KILL_REDIS_KEY}`).catch(() => undefined);
});

const env = () => ({
  UPSTASH_REDIS_REST_URL: base,
  UPSTASH_REDIS_REST_TOKEN: 'stub-token',
});

describe('the switch, against a real HTTP store with real TTL', () => {
  it('reports the store as configured, so the test is not silently skipping', () => {
    expect(isRedisConfigured(env())).toBe(true);
    expect(getRedis(env())).not.toBeNull();
  });

  it('is enabled when the key does not exist', async () => {
    expect(await mfaFlagState(env())).toEqual({ enabled: true, source: 'redis' });
  });

  it('disables when the operator sets the key WITH an expiry', async () => {
    const set = await fetch(`${base}/set/${MFA_KILL_REDIS_KEY}/1/EX/600`);
    expect(set.ok).toBe(true);
    __resetMfaFlagCache();
    expect(await mfaFlagState(env())).toEqual({ enabled: false, source: 'redis' });
  });

  it('refuses a key set WITHOUT an expiry — the forgotten-EX case', async () => {
    await fetch(`${base}/set/${MFA_KILL_REDIS_KEY}/1`);
    __resetMfaFlagCache();
    const ttl = await (await fetch(`${base}/ttl/${MFA_KILL_REDIS_KEY}`)).json();
    expect(ttl.result).toBe(-1); // what Redis returns, read for real
    expect(await mfaFlagState(env())).toEqual({ enabled: true, source: 'redis' });
  });

  it('refuses a TTL above the cap', async () => {
    await fetch(`${base}/set/${MFA_KILL_REDIS_KEY}/1/EX/${MAX_KILL_TTL_SECONDS + 60}`);
    __resetMfaFlagCache();
    expect(await mfaFlagState(env())).toEqual({ enabled: true, source: 'redis' });
  });

  it('goes back to enabled once the key expires on the store side', async () => {
    await fetch(`${base}/set/${MFA_KILL_REDIS_KEY}/1/EX/1`);
    __resetMfaFlagCache();
    expect(await mfaFlagState(env())).toEqual({ enabled: false, source: 'redis' });
    await new Promise((r) => setTimeout(r, 1_200));
    __resetMfaFlagCache();
    expect(await mfaFlagState(env())).toEqual({ enabled: true, source: 'redis' });
  });

  it('enforces when the store is unreachable', async () => {
    __resetMfaFlagCache();
    const state = await mfaFlagState({
      UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:1',
      UPSTASH_REDIS_REST_TOKEN: 'x',
    });
    expect(state).toEqual({ enabled: true, source: 'default' });
  });
});
