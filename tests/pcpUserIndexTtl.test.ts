import { beforeEach, describe, expect, it, vi } from 'vitest';

const redis = vi.hoisted(() => {
  type Entry = { members: Set<string>; expiresAt: number | null };
  let now = 0;
  const entries = new Map<string, Entry>();

  const live = (key: string): Entry | null => {
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= now) {
      entries.delete(key);
      return null;
    }
    return entry;
  };
  const getOrCreate = (key: string): Entry => {
    const entry = live(key) ?? { members: new Set<string>(), expiresAt: null };
    entries.set(key, entry);
    return entry;
  };

  const api = {
    sadd: vi.fn(async (key: string, member: string) => {
      const entry = getOrCreate(key);
      const size = entry.members.size;
      entry.members.add(member);
      return entry.members.size === size ? 0 : 1;
    }),
    expire: vi.fn(async (key: string, seconds: number, option?: string) => {
      const entry = live(key);
      if (!entry) return 0;
      const next = now + seconds * 1000;
      const normalized = option?.toUpperCase();
      if (normalized === 'NX' && entry.expiresAt !== null) return 0;
      if (normalized === 'GT' && entry.expiresAt !== null && entry.expiresAt <= next) return 0;
      entry.expiresAt = next;
      return 1;
    }),
    ttl: vi.fn(async (key: string) => {
      const entry = live(key);
      if (!entry) return -2;
      if (entry.expiresAt === null) return -1;
      return Math.max(0, Math.ceil((entry.expiresAt - now) / 1000));
    }),
    exec: vi.fn(async (command: [string, ...Array<string | number | boolean>]) => {
      const [name, script, keyCountText, ...rest] = command;
      if (name.toUpperCase() !== 'EVAL' || !script) throw new Error('unexpected Redis command');
      const keyCount = Number(keyCountText);
      const keys = rest.slice(0, keyCount).map(String);
      const args = rest.slice(keyCount).map(String);
      const key = keys[0]!;
      const [member, ttlText] = args;
      const entry = getOrCreate(key);
      entry.members.add(member);
      const ttl = Number(ttlText);
      if (entry.expiresAt === null || entry.expiresAt - now < ttl * 1000) {
        entry.expiresAt = now + ttl * 1000;
      }
      return 1;
    }),
    smembers: vi.fn(async (key: string) => [...(live(key)?.members ?? [])]),
  };

  return {
    api,
    advance(ms: number) {
      now += ms;
    },
    reset() {
      now = 0;
      entries.clear();
    },
  };
});

vi.mock('@/lib/redis', () => ({ getRedis: () => redis.api }));

import { getPcpGrantStore } from '@/lib/pcp/grants';

describe('PCP user-index TTL', () => {
  beforeEach(() => {
    redis.reset();
    vi.clearAllMocks();
  });

  it('keeps the longest active grant TTL when a shorter grant joins the index', async () => {
    const store = getPcpGrantStore();
    expect(store).not.toBeNull();
    const key = 'celasay:pcp:useridx:user-1';

    await store!.addToUserIndex('user-1', 'long-hash', 3600);
    await expect(redis.api.ttl(key)).resolves.toBe(3600);

    await store!.addToUserIndex('user-1', 'short-hash', 300);
    await expect(redis.api.ttl(key)).resolves.toBeGreaterThan(300);

    redis.advance(301_000);
    await expect(store!.listUserTokenHashes('user-1')).resolves.toContain('long-hash');
    // The read/modify/TTL update must be atomic, not a racy TTL check.
    expect(redis.api.exec).toHaveBeenCalled();
    expect(redis.api.exec.mock.calls[0]?.[0][0]).toBe('EVAL');
  });
});
