import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * عدّادات الكاش التشغيلية — تُقاس حتمياً بلا شبكة:
 * مسار الذاكرة (دائماً) ومسار Redis (مُستبدل) ومسار الارتداد الصامت عند الفشل.
 */

const redisState = vi.hoisted(() => ({
 EnhancingHolder: true,
  configured: false,
  client: null as null | {
    incr: (key: string) => Promise<number>;
    expire: (key: string, seconds: number) => Promise<number>;
    mget: (...keys: string[]) => Promise<(number | string | null)[]>;
  },
}));

vi.mock('@/lib/redis', () => ({
  isRedisConfigured: () => redisState.configured,
  getRedis: () => redisState.client,
}));

import {
  cacheMetricKey,
  getCacheStats,
  recordCacheLookup,
  resetCacheMetrics,
  utcDayKey,
} from '@/lib/agentMetrics';

/** يفرّغ المهام المعلّقة في «أطلق وانسَ» قبل الحكم على نداءات Redis. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetCacheMetrics();
  redisState.configured = false;
  redisState.client = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('recordCacheLookup/getCacheStats — عدّاد العملية', () => {
  it('يحسب نسبة الإصابة من الإصابات والتفويت فقط، ويستثني المستبعد', async () => {
    recordCacheLookup('hit-exact');
    recordCacheLookup('hit-exact');
    recordCacheLookup('hit-semantic');
    recordCacheLookup('miss');
    recordCacheLookup('skipped');

    const stats = await getCacheStats();
    expect(stats.source).toBe('memory');
    expect(stats.window).toBe('process');
    expect(stats.hits).toBe(3);
    expect(stats.exactHits).toBe(2);
    expect(stats.semanticHits).toBe(1);
    expect(stats.misses).toBe(1);
    expect(stats.lookups).toBe(4); // skipped خارج المقام
    expect(stats.skipped).toBe(1);
    expect(stats.hitRate).toBeCloseTo(0.75, 5);
  });

  it('لا يُلفّق صفراً: نسبة الإصابة null حين لا محاولة بحث', async () => {
    recordCacheLookup('skipped');
    const stats = await getCacheStats();
    expect(stats.lookups).toBe(0);
    expect(stats.hitRate).toBeNull();
  });

  it('لا يلمس الشبكة إطلاقاً حين لا Redis مهيّأ', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    recordCacheLookup('miss');
    await flush();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('getCacheStats — مسار Redis المشترك', () => {
  it('يجمع مفاتيح الأيام السبعة الأخيرة ويعيد المصدر redis', async () => {
    const mget = vi.fn(async (...keys: string[]) => keys.map((_, i) => (i % 2 === 0 ? 4 : 0)));
    redisState.configured = true;
    redisState.client = { incr: async () => 1, expire: async () => 1, mget };

    const now = Date.UTC(2026, 11, 7, 9, 0, 0);
    const stats = await getCacheStats(now);

    expect(mget).toHaveBeenCalledTimes(1);
    const keys = mget.mock.calls[0] as unknown as string[];
    expect(keys).toHaveLength(7 * 4);
    expect(keys[0]).toBe(cacheMetricKey(utcDayKey(now), 'hit-exact'));
    expect(keys).toContain(cacheMetricKey(utcDayKey(now - 6 * 86_400_000), 'skipped'));
    expect(keys).not.toContain(cacheMetricKey(utcDayKey(now - 7 * 86_400_000), 'hit-exact'));

    expect(stats.source).toBe('redis');
    expect(stats.window).toBe('rolling-7d');
    // 7 أيام × 4 تصنيفات، القيم 4 على الفهرس الزوجي: 14 مفتاحاً بقيمة 4.
    expect(stats.exactHits + stats.semanticHits + stats.misses + stats.skipped).toBe(14 * 4);
  });

  it('يتجاهل القيم التالفة (غير رقمية أو سالبة) بلا كسر', async () => {
    redisState.configured = true;
    redisState.client = {
      incr: async () => 1,
      expire: async () => 1,
      mget: async (...keys: string[]) => keys.map(() => 'not-a-number' as unknown as number),
    };
    const stats = await getCacheStats();
    expect(stats.source).toBe('redis');
    expect(stats.lookups).toBe(0);
    expect(stats.hitRate).toBeNull();
  });

  it('ارتداد صامت إلى الذاكرة عند فشل Redis (المراقبة لا تكسر الطلب)', async () => {
    redisState.configured = true;
    redisState.client = {
      incr: async () => 1,
      expire: async () => 1,
      mget: async () => {
        throw new Error('upstash down');
      },
    };
    recordCacheLookup('hit-exact');
    const stats = await getCacheStats();
    expect(stats.source).toBe('memory');
    expect(stats.hits).toBe(1);
  });
});

describe('recordCacheLookup — الكتابة إلى Redis', () => {
  it('يزيد مفتاح اليوم ويضع TTL عند أول زيادة فقط', async () => {
    const incr = vi.fn(async () => 1);
    const expire = vi.fn(async () => 1);
    redisState.configured = true;
    redisState.client = { incr, expire, mget: async () => [] };

    recordCacheLookup('hit-semantic');
    await flush();

    const expectedKey = cacheMetricKey(utcDayKey(), 'hit-semantic');
    expect(incr).toHaveBeenCalledWith(expectedKey);
    expect(expire).toHaveBeenCalledWith(expectedKey, 8 * 24 * 60 * 60);
  });

  it('لا يضع TTL حين يكون المفتاح موجوداً (زيادة > 1)', async () => {
    const incr = vi.fn(async () => 7);
    const expire = vi.fn(async () => 1);
    redisState.configured = true;
    redisState.client = { incr, expire, mget: async () => [] };

    recordCacheLookup('miss');
    await flush();
    expect(incr).toHaveBeenCalledTimes(1);
    expect(expire).not.toHaveBeenCalled();
  });

  it('ابتلاع خطأ Redis: لا رمي ولا أثر على العدّاد المحلي', async () => {
    redisState.configured = true;
    redisState.client = {
      incr: async () => {
        throw new Error('write failed');
      },
      expire: async () => 1,
      mget: async () => [],
    };

    expect(() => recordCacheLookup('miss')).not.toThrow();
    await flush();
    const stats = await getCacheStats();
    expect(stats.misses).toBe(1);
  });
});

describe('utcDayKey — تجزئة يومية UTC', () => {
  it('يعيد تاريخ ISO بلا وقت', () => {
    expect(utcDayKey(Date.UTC(2026, 11, 7, 23, 59, 59))).toBe('2026-12-07');
    expect(utcDayKey(Date.UTC(2026, 11, 8, 0, 0, 0))).toBe('2026-12-08');
  });

  it('المفاتيح ثابتة وخالية من أي معرّف', () => {
    expect(cacheMetricKey('2026-12-07', 'hit-exact')).toBe(
      'celasay:metrics:cache:2026-12-07:hit-exact'
    );
  });
});
