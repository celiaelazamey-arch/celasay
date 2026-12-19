// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as agentPost } from '@/app/api/agent/route';
import * as requireAuth from '@/lib/requireAuth';
import { drainProbeTasks } from '@/lib/semanticProbeHook';

/**
 * تكامل `semanticProbeHook` عبر `/api/agent` الحقيقي — لا وحدة معزولة.
 *
 * ما يُثبت:
 *  1. عند التعطيل (أي قيمة غير '1'): صفر نداءات إضافية على القاعدة،
 *     و`p_match_count` يبقى 1 حرفياً.
 *  2. عند التفعيل: `p_match_count: 2`، والحمولة أرقام وبصمة فقط — لا نص.
 *  3. فشل الإدراج لا يغيّر استجابة المستخدم (fail-open)، ولا يُسجّل 500.
 *  4. المسار لا يعتمد على الحظ: `Math.random` مُثبَّت.
 */

const SUPABASE = 'https://cache.supabase.co';
const USER_ID = '00000000-0000-4000-8000-00000000ca02';
const PROMPT = 'كيف أبني صفحة هبوط عربية بمكونات واضحة واختبارات حقيقية';
/** الموجّه المخزّن الذي تُخدم إجابته — يختلف في كلمة محتوى واحدة. */
const CACHED_PROMPT = 'كيف أبني صفحة هبوط عربية بمكونات واضحة واختبارات مزيفة';
const CACHED_ANSWER = 'إجابة مخزّنة من الأمس';

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

interface Captured {
  url: string;
  init?: RequestInit;
}

/** يثبّت العشوائية كي لا يعتمد الاختبار على احتمال 25%. */
function fixRandom(value: number) {
  return vi.spyOn(Math, 'random').mockReturnValue(value);
}

function stubFetch(options: {
  /** يفشل إدراج العينة بالشبكة إن true. */
  failInsert?: boolean;
  /** عدد الصفوف المسجّلة اليوم. */
  rowsToday?: number;
  /** يفشل إدراج العينة بخطأ HTTP إن true. */
  insertHttpError?: boolean;
} = {}) {
  const calls: Captured[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const method = init?.method ?? 'GET';

      if (url.includes('/rpc/match_response_cache')) {
        // صف واحد أو صفان حسب p_match_count — والقاعدة الحقيقية تحدّ بـ 5.
        const body = JSON.parse(String(init?.body)) as { p_match_count: number };
        const rows = [{ response_text: CACHED_ANSWER, model: 'gpt-x', similarity: 0.9612 }];
        if (body.p_match_count > 1) {
          rows.push({ response_text: 'الثاني', model: 'gpt-x', similarity: 0.9588 });
        }
        return Promise.resolve(json(rows));
      }

      if (url.includes('/rest/v1/response_cache?') && method === 'GET') {
        // قراءتان مختلفتان على الجدول نفسه: المطابقة الدقيقة (بلا صف) وقراءة
        // الموجّه المطابق (صفّ واحد). الخلط بينهما كان يجعل القياس صامتاً.
        if (url.includes('select=prompt_text')) {
          // مولّد الردود يرمي استثناءً: الاختبار يفشل بصوت عالٍ لا بصمت.
          return Promise.resolve(json([{ prompt_text: CACHED_PROMPT }]));
        }
        return Promise.resolve(json([]));
      }

      if (url.includes('/rest/v1/rpc/semantic_probe_rows_today')) {
        return Promise.resolve(json(options.rowsToday ?? 0));
      }

      if (url.includes('/rest/v1/semantic_probe_samples') && method === 'POST') {
        if (options.failInsert) return Promise.reject(new Error('insert-network-down'));
        return Promise.resolve(json(null, options.insertHttpError ? 400 : 201));
      }

      if (hostOf(url) === 'api.openai.com') {
        throw new Error('unexpected-model-call: the cache hit must answer');
      }
      throw new Error(`unexpected-fetch: ${method} ${url}`);
    })
  );
  return calls;
}

const request = (prompt = PROMPT) =>
  new NextRequest('https://celasay.vercel.app/api/agent', {
    method: 'POST',
    headers: { 'x-forwarded-for': '10.99.4.8' },
    body: JSON.stringify({
      lang: 'ar',
      mode: 'direct',
      apiSettings: { provider: 'openai', apiKey: 'user-test-key-probe-fixture' },
      prompt,
    }),
  });

const probeInserts = (calls: Captured[]) =>
  calls.filter((c) => c.url.includes('/rest/v1/semantic_probe_samples'));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: USER_ID },
    applyCookies: <T extends Response>(res: T): T => res,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('التعطيل — صفر أثر على المسار', () => {
  it.each([
    ['غير مضبوط', undefined],
    ['صفر', '0'],
    ['true', 'true'],
    ['نعم', 'yes'],
  ])('ENABLE_SEMANTIC_PROBE=%s: لا قراءة سقف، لا إدراج، وp_match_count=1', async (_label, value) => {
    if (value === undefined) delete process.env.ENABLE_SEMANTIC_PROBE;
    else vi.stubEnv('ENABLE_SEMANTIC_PROBE', value);
    const random = fixRandom(0); // أدنى قيمة: لو سُجّل شيء لسُجّل الآن.
    const calls = stubFetch();

    const res = await agentPost(request());
    await drainProbeTasks();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { content: string }).content).toBe(CACHED_ANSWER);

    const match = calls.find((c) => c.url.includes('/rpc/match_response_cache'));
    expect(match, 'the cache lookup must still happen').toBeTruthy();
    expect(JSON.parse(String(match!.init!.body)).p_match_count).toBe(1);

    expect(calls.some((c) => c.url.includes('semantic_probe_rows_today'))).toBe(false);
    expect(probeInserts(calls)).toHaveLength(0);
    expect(random).toHaveBeenCalledTimes(0);
  });

  it('even with the flag on, a non-cache-eligible request (PII) records nothing', async () => {
    vi.stubEnv('ENABLE_SEMANTIC_PROBE', '1');
    fixRandom(0);
    const calls = stubFetch({
      failInsert: false,
    });
    // طلب فيه بريد ⇒ isCacheEligible=false ⇒ لا كاش ولا قياس.
    const res = await agentPost(request('راسلني على probe.user@example.com بخصوص الفاتورة'));
    await drainProbeTasks();
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('semantic_probe_rows_today'))).toBe(false);
    expect(probeInserts(calls)).toHaveLength(0);
  });
});

describe('التفعيل — التسجيل بلا نصوص', () => {
  it('requests the runner-up, then inserts numbers and a bytea fingerprint only', async () => {
    vi.stubEnv('ENABLE_SEMANTIC_PROBE', '1');
    fixRandom(0);
    const calls = stubFetch({ rowsToday: 12 });

    const res = await agentPost(request());
    await drainProbeTasks();
    expect(res.status).toBe(200);
    // الاستجابة نفسها لا تتغيّر: القياس لا يُلوّن رد الكاش.
    expect(((await res.json()) as { content: string }).content).toBe(CACHED_ANSWER);

    const match = calls.find((c) => c.url.includes('/rpc/match_response_cache'));
    expect(JSON.parse(String(match!.init!.body)).p_match_count).toBe(2);

    // السؤال البعيد يُقرأ من القاعدة (لا كتابة) — والقياس يحتاجه للمقارنة.
    const exactRead = calls.find(
      (c) =>
        c.url.includes('/rest/v1/response_cache?') &&
        c.url.includes('select=response_text') &&
        (c.init?.method ?? 'GET') === 'GET'
    );
    const promptRead = calls.find(
      (c) => c.url.includes('/rest/v1/response_cache?') && c.url.includes('select=prompt_text')
    );
    expect(exactRead, 'exact-hash lookup still happens').toBeTruthy();
    expect(promptRead, 'matched prompt is read, not guessed').toBeTruthy();

    const inserts = probeInserts(calls);
    expect(inserts).toHaveLength(1);
    const body = JSON.parse(String(inserts[0]!.init!.body)) as Record<string, unknown>;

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
    expect(body.served).toBe(true);
    expect(body.similarity).toBeCloseTo(0.9612, 4);
    expect(body.distance_from_threshold).toBeCloseTo(0.0412, 4);
    expect(body.language).toBe('ar');
    // الفخ المقصود: «حقيقية» مقابل «مزيفة» ⇒ كلمتان فارقتان على الأقل.
    expect(Number(body.differing_token_count)).toBeGreaterThanOrEqual(2);

    // لا نص خام في الحمولة: القيم النصية الوحيدة لغة وبصمة.
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === 'string') expect(['pair_fingerprint', 'language']).toContain(key);
    }
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(PROMPT);
    expect(serialized).not.toContain(CACHED_PROMPT);
    expect(serialized).not.toContain(CACHED_ANSWER);
    expect(serialized).not.toContain(USER_ID);
  });

  it('samples out deterministically at random ≥ 0.25 without touching the insert', async () => {
    vi.stubEnv('ENABLE_SEMANTIC_PROBE', '1');
    fixRandom(0.25);
    const calls = stubFetch();
    const res = await agentPost(request());
    await drainProbeTasks();
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('semantic_probe_rows_today'))).toBe(true);
    expect(probeInserts(calls)).toHaveLength(0);
  });

  it('stops at the daily cap before sampling', async () => {
    vi.stubEnv('ENABLE_SEMANTIC_PROBE', '1');
    fixRandom(0);
    const calls = stubFetch({ rowsToday: 5000 });
    const res = await agentPost(request());
    await drainProbeTasks();
    expect(res.status).toBe(200);
    expect(probeInserts(calls)).toHaveLength(0);
  });
});

describe('انحطاط صامت — فشل القياس لا يُفشل المستخدم', () => {
  it.each([
    ['شبكة مقطوعة', { failInsert: true }],
    ['القاعدة ترفض الصف', { insertHttpError: true }],
  ])('%s: الاستجابة 200 ونفس المحتوى', async (_label, opts) => {
    vi.stubEnv('ENABLE_SEMANTIC_PROBE', '1');
    fixRandom(0);
    const calls = stubFetch(opts);

    const res = await agentPost(request());
    await drainProbeTasks();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { content: string }).content).toBe(CACHED_ANSWER);
    // المحاولة حدثت فعلاً — أي أن الفشل مُختبَر لا مُتجنَّب.
    expect(probeInserts(calls)).toHaveLength(1);
    // ولا مسار بديل للنموذج: الكاش أجاب.
    expect(calls.some((c) => hostOf(c.url) === 'api.openai.com')).toBe(false);
  });

  it('a failing daily-cap read fails closed (no insert) instead of guessing', async () => {
    vi.stubEnv('ENABLE_SEMANTIC_PROBE', '1');
    fixRandom(0);
    const calls: Captured[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url.includes('/rpc/match_response_cache'))
          return Promise.resolve(Response.json([{ response_text: CACHED_ANSWER, model: 'gpt-x', similarity: 0.9612 }]));
        if (url.includes('/rest/v1/response_cache?')) return Promise.resolve(Response.json([]));
        if (url.includes('semantic_probe_rows_today')) return Promise.reject(new Error('cap-read-down'));
        throw new Error(`unexpected-fetch: ${url}`);
      })
    );

    const res = await agentPost(request());
    await drainProbeTasks();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { content: string }).content).toBe(CACHED_ANSWER);
    expect(probeInserts(calls)).toHaveLength(0);
  });
});
