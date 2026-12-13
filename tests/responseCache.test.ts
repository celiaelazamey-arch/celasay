import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildPromptHash,
  isCacheEligible,
  lookupCachedResponse,
  normalizePromptForHash,
  resolveResponseCacheEnv,
  storeCachedResponse,
  type CacheEligibilityInput,
  type ResponseCacheEnv,
} from '@/lib/responseCache';
import { CACHE_SIMILARITY_THRESHOLD, EMBEDDING_DIMENSIONS } from '@/lib/semanticMemory';

const ENV: ResponseCacheEnv = { url: 'https://demo.supabase.co', serviceKey: 'sb_secret_test' };

const eligible: CacheEligibilityInput = {
  mode: 'agent',
  piiRedactions: 0,
  historyTurns: 0,
  fileCount: 0,
  connectorCount: 0,
  prompt: 'كيف أبني موقع الكتروني احترافي بلا خادم؟',
  provider: 'openai',
  streaming: false,
  usesStatefulTools: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('resolveResponseCacheEnv — الكاش معطّل بهدوء بلا إعداد', () => {
  it('يرفض الغياب ويطبّع الشرطة الأخيرة', () => {
    expect(resolveResponseCacheEnv({})).toBeNull();
    expect(resolveResponseCacheEnv({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' })).toBeNull(); // بلا مفتاح
    expect(
      resolveResponseCacheEnv({
        NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co///',
        SUPABASE_SERVICE_ROLE_KEY: ' sb_secret_k ',
      })
    ).toEqual({ url: 'https://x.supabase.co', serviceKey: 'sb_secret_k' });
  });
});

describe('isCacheEligible — الكاش لطلب بسيط خالٍ من البيانات الشخصية فقط', () => {
  it('الطلب البسيط مؤهّل', () => {
    expect(isCacheEligible(eligible)).toBe(true);
  });

  it.each([
    ['بيانات شخصية محجوبة', { piiRedactions: 1 }],
    ['مرجع آية', { prompt: 'اشرح الآية ٥٨ من سورة النساء' }],
    ['مرجع إنجليزي', { prompt: 'Explain Qur’an 4:58' }],
    ['عملية ربط', { prompt: 'اشرح خطوات ربط حساب دروبوكس' }],
    ['عملية فصل', { prompt: 'اشرح خطوات فصل حساب دروبوكس' }],
    ['بيئة النشر', { prompt: 'كيف أنشر التطبيق في بيئة الإنتاج؟' }],
    ['سياق محادثة', { historyTurns: 2 }],
    ['ملفات مساحة عمل', { fileCount: 1 }],
    ['موصّلات', { connectorCount: 1 }],
    ['أدوات متغيّرة الحالة', { usesStatefulTools: true }],
    ['بثّ SSE', { streaming: true }],
    ['وضع المواجهة', { mode: 'battle' as const }],
    ['مزوّد مدمج', { provider: 'builtin' }],
    ['نص قصير جداً', { prompt: 'هاي' }],
    ['نص أطول من السقف', { prompt: 'ا'.repeat(2001) }],
  ])('يُستبعد: %s', (_label, patch) => {
    expect(isCacheEligible({ ...eligible, ...patch })).toBe(false);
  });
});

describe('بصمة الموجّه (prompt_hash)', () => {
  it('sha256 سداسي بطول 64 وحتمي', async () => {
    const a = await buildPromptHash('كيف أبني موقع', 'auto', 'ar');
    const b = await buildPromptHash('كيف أبني موقع', 'auto', 'ar');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });

  it('لا يتأثر بالمسافات وحالة الأحرف، ويتأثر بالنموذج واللغة', async () => {
    const base = await buildPromptHash('How do I build', 'auto', 'en');
    expect(await buildPromptHash('  how DO i  build ', 'auto', 'en')).toBe(base);
    expect(await buildPromptHash('How do I build', 'other', 'en')).not.toBe(base);
    expect(await buildPromptHash('How do I build', 'auto', 'ar')).not.toBe(base);
  });

  it('لا يحتوي نص الموجّه نفسه (فهرس لا يكشف الأسئلة)', () => {
    expect(normalizePromptForHash('  سرّي   جداً ')).toBe('سرّي جداً');
  });
});

describe('lookupCachedResponse — تطابق دقيق ثم بحث متجهي', () => {
  it('التطابق الدقيق يعيد الإجابة بلا استدعاء RPC', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        calls.push(url);
        return Promise.resolve(
          Response.json([{ response_text: 'إجابة دقيقة مخزنة', model: 'gpt-x' }])
        );
      })
    );

    const hit = await lookupCachedResponse(ENV, {
      userId: 'u1',
      promptHash: 'a'.repeat(64),
      prompt: 'كيف أبني موقع',
    });

    expect(hit).toEqual({ responseText: 'إجابة دقيقة مخزنة', model: 'gpt-x', similarity: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/rest/v1/response_cache?');
    expect(calls[0]).toContain('prompt_hash=eq.');
  });

  it('البحث المتجهي يرسل 128 بُعداً وعتبة 0.92 ويقبل المطابقة', async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes('/rpc/match_response_cache')) {
          bodies.push(String(init?.body));
          return Promise.resolve(
            Response.json([{ response_text: 'إجابة دلالية', model: 'm', similarity: 0.95 }])
          );
        }
        return Promise.resolve(Response.json([])); // لا تطابق دقيق
      })
    );

    const hit = await lookupCachedResponse(ENV, {
      userId: 'u1',
      promptHash: 'b'.repeat(64),
      prompt: 'كيف أبني موقع الكتروني',
    });

    expect(hit?.responseText).toBe('إجابة دلالية');
    expect(hit?.similarity).toBeCloseTo(0.95, 5);
    const payload = JSON.parse(bodies[0]) as {
      p_query_embedding: string;
      p_threshold: number;
      p_user_id: string;
    };
    expect(JSON.parse(payload.p_query_embedding)).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(payload.p_threshold).toBe(CACHE_SIMILARITY_THRESHOLD);
    expect(payload.p_user_id).toBe('u1');
  });

  it('مطابقة دون العتبة تُرفض في العميل أيضاً (دفاع في العمق)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url.includes('/rpc/')
            ? Response.json([{ response_text: 'إجابة مشكوك فيها', model: 'm', similarity: 0.71 }])
            : Response.json([])
        )
      )
    );

    const hit = await lookupCachedResponse(ENV, {
      userId: 'u1',
      promptHash: 'c'.repeat(64),
      prompt: 'كيف أبني موقع',
    });
    expect(hit).toBeNull();
  });

  it('أي فشل شبكة أو إعداد ناقص يعيد null بلا رمي', async () => {
    expect(await lookupCachedResponse(null, { userId: 'u', promptHash: 'x', prompt: 'نص كافٍ هنا' })).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network-down')));
    expect(
      await lookupCachedResponse(ENV, { userId: 'u', promptHash: 'd'.repeat(64), prompt: 'كيف أبني موقع' })
    ).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message: 'boom' }, { status: 500 })));
    expect(
      await lookupCachedResponse(ENV, { userId: 'u', promptHash: 'e'.repeat(64), prompt: 'كيف أبني موقع' })
    ).toBeNull();
  });

  it('موجّه بلا ميزات (رموز فقط) لا يُرسل بحثاً متجهياً', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        calls.push(url);
        return Promise.resolve(Response.json([]));
      })
    );
    const hit = await lookupCachedResponse(ENV, { userId: 'u', promptHash: 'f'.repeat(64), prompt: '!!! ???' });
    expect(hit).toBeNull();
    expect(calls.some((u) => u.includes('/rpc/'))).toBe(false);
  });
});

describe('storeCachedResponse — upsert على (user_id, prompt_hash)', () => {
  it('يكتب المتجه والتطابق مع Prefer الصحيح', async () => {
    let captured: { url: string; init?: RequestInit } | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        captured = { url, init };
        return Promise.resolve(new Response(null, { status: 201 }));
      })
    );

    const ok = await storeCachedResponse(ENV, {
      userId: 'u1',
      promptHash: 'g'.repeat(64),
      prompt: 'كيف أبني موقع الكتروني',
      responseText: 'إجابة كاملة',
      model: 'gpt-x',
    });

    expect(ok).toBe(true);
    expect(captured!.url).toContain('on_conflict=user_id,prompt_hash');
    const headers = captured!.init!.headers as Record<string, string>;
    expect(headers.Prefer).toContain('resolution=merge-duplicates');
    const body = JSON.parse(String(captured!.init!.body)) as Record<string, unknown>;
    expect(JSON.parse(String(body.embedding))).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(body.user_id).toBe('u1');
    expect(body.response_text).toBe('إجابة كاملة');
  });

  it('فشل الحفظ أو غياب الإعداد لا يرمي', async () => {
    expect(
      await storeCachedResponse(null, { userId: 'u', promptHash: 'h', prompt: 'نص', responseText: 'r', model: 'm' })
    ).toBe(false);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 400 })));
    expect(
      await storeCachedResponse(ENV, {
        userId: 'u',
        promptHash: 'i'.repeat(64),
        prompt: 'كيف أبني موقع',
        responseText: 'r',
        model: 'm',
      })
    ).toBe(false);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(
      await storeCachedResponse(ENV, {
        userId: 'u',
        promptHash: 'j'.repeat(64),
        prompt: 'كيف أبني موقع',
        responseText: 'r',
        model: 'm',
      })
    ).toBe(false);
  });
});
