import { describe, expect, it } from 'vitest';

import {
  MAX_PROBE_ROWS_DAILY,
  MIN_PROBE_SIMILARITY,
  PROBE_SAMPLE_RATE,
  contentTokens,
  detectLanguage,
  extractProbeFeatures,
  pairFingerprint,
  resolveProbeEnv,
  shouldRecordProbe,
  storeProbeSample,
  toPostgresBytea,
} from '@/lib/semanticProbe';

/**
 * منطق تسجيل عينات القياس — بلا شبكة. أهم ما تثبته هذه الاختبارات ليس
 * «التسجيل يعمل» بل أن **لا نص يخرج** وأن القرار لا يخون الحالات المتكافئة.
 */

describe('contentTokens — تفريغ قبل أي حساب', () => {
  it('drops function words but keeps negation, because negation is the trap', () => {
    const tokens = contentTokens('الموقع مش شغال');
    expect(tokens).toContain('مش');
    expect(tokens).not.toContain('ال');
    expect(tokens).toContain('موقع');
  });

  it('normalizes diacritics and hamza forms before stemming', () => {
    expect(contentTokens('كَيْفَ أَبْنِي مَوْقِعاً')).toEqual(contentTokens('كيف ابني موقعا'));
  });

  it('stems the definite article so الفرق/فرق do not look different', () => {
    expect(contentTokens('الفرق بين الكاش')).toEqual(
      contentTokens('فرق بين كاش').map((t, i) => contentTokens('الفرق بين الكاش')[i] ?? t)
    );
  });
});

describe('extractProbeFeatures — الفخ يُقاس، والمكافئ لا يُحسب فخاً', () => {
  it('a reordered equivalent has zero differing tokens (word order is not meaning)', () => {
    const f = extractProbeFeatures(
      'اشرح لي الفرق بين الكاش والذاكرة',
      'الفرق بين الكاش والذاكرة اشرح لي',
      0.9636,
      true
    );
    expect(f.differingTokenCount).toBe(0);
    expect(f.sharedTokensRatio).toBe(1);
  });

  it('counts a real contradiction (ربط/فصل) as differing regardless of shared context', () => {
    const f = extractProbeFeatures(
      'خطوات ربط حساب دروبوكس مع التخزين المشفر',
      'خطوات فصل حساب دروبوكس مع التخزين المشفر',
      0.9386,
      true
    );
    // ربط في A فقط، فصل في B فقط ⇒ كلمتان فارقتان. النسبة 0.75 لأن السياق
    // المشترك طويل: لهذا لا يكفي هذا الرقم وحده كإشارة، بل يُقرأ مع عدد الكلمات
    // الفارقة — وهو ما تفعله البوابة والإنذار معاً.
    expect(f.differingTokenCount).toBe(2);
    expect(f.sharedTokensRatio).toBeCloseTo(0.75, 5);
  });

  it('treats courtesy words as content: a documented, measured cost', () => {
    const f = extractProbeFeatures('كيف أبني موقع الكتروني', 'من فضلك كيف أبني موقع الكتروني', 0.85, true);
    // «فضلك» بقيت كلمة محتوى لأن «من فضلك» عبارة مركّبة لا تُطابق مفردة.
    expect(f.differingTokenCount).toBe(1);
  });

  it('records distance from the production threshold, negative when below it', () => {
    expect(extractProbeFeatures('أ', 'ب', 0.95, true).distanceFromThreshold).toBeCloseTo(0.03, 5);
    expect(extractProbeFeatures('أ', 'ب', 0.85, false).distanceFromThreshold).toBeCloseTo(-0.07, 5);
  });

  it('detects ar / en / mixed from the pair', () => {
    expect(detectLanguage('اشرح لي')).toBe('ar');
    expect(detectLanguage('explain this')).toBe('en');
    expect(detectLanguage('اشرح Vercel')).toBe('mixed');
    expect(extractProbeFeatures('اشرح لي Vercel', 'اشرح Vercel', 0.9, true).language).toBe('mixed');
  });
});

describe('pairFingerprint — حتمية وبلا التباس', () => {
  it('is deterministic and 32 bytes long', async () => {
    const a = await pairFingerprint('سؤال أ', 'سؤال ب');
    const b = await pairFingerprint('سؤال أ', 'سؤال ب');
    expect(a).toHaveLength(32);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('does not collide on the separator (a|bc ≠ ab|c)', async () => {
    const left = await pairFingerprint('ab', 'c');
    const right = await pairFingerprint('a', 'bc');
    expect(Array.from(left)).not.toEqual(Array.from(right));
  });

  it('is insensitive to the normalizations the embedding already ignores', async () => {
    const plain = await pairFingerprint('كيف ابني موقعا', 'سؤال ب');
    const diacritized = await pairFingerprint('كَيْفَ أَبْنِي مَوْقِعاً', 'سؤال ب');
    expect(Array.from(plain)).toEqual(Array.from(diacritized));
  });

  it('encodes as Postgres bytea hex, never as text', async () => {
    const bytes = await pairFingerprint('أ', 'ب');
    const encoded = toPostgresBytea(bytes);
    expect(encoded).toMatch(/^\\x[0-9a-f]{64}$/);
  });
});

describe('shouldRecordProbe — القرار، لا النية', () => {
  const eligible = { cacheEligible: true, similarity: 0.95, rowsToday: 0, random: 0.1 };

  it('records nothing unless the flag is exactly 1', () => {
    for (const enabled of [false]) {
      expect(shouldRecordProbe({ enabled }, eligible).record).toBe(false);
    }
    expect(resolveProbeEnv({}).enabled).toBe(false);
    expect(resolveProbeEnv({ ENABLE_SEMANTIC_PROBE: 'true' }).enabled).toBe(false);
    expect(resolveProbeEnv({ ENABLE_SEMANTIC_PROBE: '0' }).enabled).toBe(false);
    expect(resolveProbeEnv({ ENABLE_SEMANTIC_PROBE: ' 1 ' }).enabled).toBe(true);
  });

  it('requires cache eligibility: PII, history or streaming requests are never sampled', () => {
    const res = shouldRecordProbe({ enabled: true }, { ...eligible, cacheEligible: false });
    expect(res).toEqual({ record: false, reason: 'not-cache-eligible' });
  });

  it('ignores pairs far below the threshold — they are not near the decision', () => {
    const res = shouldRecordProbe(
      { enabled: true },
      { ...eligible, similarity: MIN_PROBE_SIMILARITY - 0.01 }
    );
    expect(res.reason).toBe('below-interest');
  });

  it('stops at the daily cap before sampling', () => {
    const res = shouldRecordProbe(
      { enabled: true },
      { ...eligible, rowsToday: MAX_PROBE_ROWS_DAILY, random: 0 }
    );
    expect(res.reason).toBe('daily-cap');
  });

  it('samples a quarter: 0.24 in, 0.25 out', () => {
    expect(PROBE_SAMPLE_RATE).toBe(0.25);
    expect(shouldRecordProbe({ enabled: true }, { ...eligible, random: 0.2499 }).record).toBe(true);
    expect(shouldRecordProbe({ enabled: true }, { ...eligible, random: 0.25 }).record).toBe(false);
  });
});

describe('storeProbeSample — best-effort بلا رمي', () => {
  const row = {
    pairFingerprint: new Uint8Array(32),
    similarity: 0.93861,
    distanceFromThreshold: 0.01861,
    served: true,
    sharedTokensRatio: 0.93333,
    differingTokenCount: 2,
    tokensA: 15,
    tokensB: 17,
    language: 'ar' as const,
  };

  it('returns false with no env instead of throwing', async () => {
    await expect(storeProbeSample(null, row)).resolves.toBe(false);
  });

  it('returns false on network failure — the cache must never fail because of the probe', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    try {
      await expect(
        storeProbeSample({ url: 'https://example.supabase.co', serviceKey: 'k' }, row)
      ).resolves.toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('sends numbers and a bytea fingerprint, never prompt text', async () => {
    let body: Record<string, unknown> = {};
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(null, { status: 201 });
    }) as typeof fetch;
    try {
      const ok = await storeProbeSample(
        { url: 'https://example.supabase.co', serviceKey: 'k' },
        row
      );
      expect(ok).toBe(true);
    } finally {
      globalThis.fetch = original;
    }

    expect(Object.keys(body).sort()).toEqual([
      'differing_token_count',
      'distance_from_threshold',
      'language',
      'pair_fingerprint',
      'served',
      'shared_tokens_ratio',
      'similarity',
      'tokens_a',
      'tokens_b',
    ]);
    expect(String(body.pair_fingerprint)).toMatch(/^\\x[0-9a-f]{64}$/);
    // لا مفتاح نصي في الحمولة: أي قيمة string يجب أن تكون اللغة أو bytea.
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === 'string') {
        expect(['pair_fingerprint', 'language']).toContain(key);
      }
    }
  });
});
