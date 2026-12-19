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
import { EMBEDDING_DIMENSIONS } from '@/lib/semanticMemory';

/**
 * التكامل الحقيقي مع /api/agent: الكاش الدلالي قبل النموذج، والحفظ بعده.
 * كل fetch موجّه بالمضيف: Supabase REST مقابل مزوّد النماذج — فنثبت أن أي
 * مسار لم يُستدعَ فعلاً (لا simply "لم يظهر في السجل").
 */

const SUPABASE = 'https://cache.supabase.co';
/** مطابقة المضيف بالمطابقة التامة بعد فكّ URL — لا بادئة نصية يمكن التلاعب بها. */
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

function stubFetch(handler: (url: string) => Response | null) {
  const calls: Captured[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const res = handler(url);
      if (!res) throw new Error(`unexpected-fetch: ${url}`);
      return Promise.resolve(res);
    })
  );
  return calls;
}

const llmEnvelope = (content: string) =>
  Response.json({ choices: [{ message: { content: JSON.stringify({
    thinking: 'ok',
    content,
    files: [],
    suggestions: [],
  }) } }] });

const request = (body: Record<string, unknown>) =>
  new NextRequest('https://celasay.vercel.app/api/agent', {
    method: 'POST',
    headers: { 'x-forwarded-for': '10.99.4.7' },
    body: JSON.stringify({
      lang: 'ar',
      mode: 'agent',
      apiSettings: { provider: 'openai', apiKey: 'user-test-key-cache-fixture' },
      ...body,
    }),
  });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: '00000000-0000-4000-8000-00000000ca01' },
    applyCookies: <T extends Response>(res: T): T => res,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('/api/agent — الذاكرة الدلالية', () => {
  it('مطابقة دلالية: تُخدم من الكاش بلا أي استدعاء للنموذج', async () => {
    const calls = stubFetch((url) => {
      if (url.includes('/rest/v1/rpc/match_response_cache'))
        return Response.json([{ response_text: 'إجابة مسترجعة من الذاكرة', model: 'gpt-x', similarity: 0.97 }]);
      if (url.includes('/rest/v1/response_cache?')) return Response.json([]);
      return null; // أي استدعاء للنموذج يفشل الاختبار
    });

    const res = await agentPost(request({ prompt: 'كيف أبني موقع الكتروني احترافي بلا خادم؟' }));

    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; terminalOutput?: string[]; simulated: boolean };
    expect(data.content).toBe('إجابة مسترجعة من الذاكرة');
    expect(data.simulated).toBe(false);
    expect(data.terminalOutput?.join('\n')).toContain('semantic-memory hit');
    expect(data.terminalOutput?.join('\n')).toContain('0.970');
    expect(calls.some((c) => hostOf(c.url) === 'api.openai.com')).toBe(false);
  });

  it('لا مطابقة: يستدعي النموذج ثم يحفظ الاستجابة بمتجه 128 بُعداً', async () => {
    const calls = stubFetch((url) => {
      if (url.includes('/rest/v1/rpc/match_response_cache')) return Response.json([]);
      if (url.includes('/rest/v1/response_cache?')) return Response.json([]);
      if (hostOf(url) === 'api.openai.com') return llmEnvelope('إجابة جديدة من النموذج');
      return null;
    });

    const res = await agentPost(request({ prompt: 'اشرح لي الفرق بين الكاش والذاكرة الدلالية' }));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string };
    expect(data.content).toContain('إجابة جديدة');

    const store = calls.find(
      (c) => c.url.includes('/rest/v1/response_cache?on_conflict=') && c.init?.method === 'POST'
    );
    expect(store).toBeTruthy();
    const body = JSON.parse(String(store!.init!.body)) as { embedding: string; user_id: string };
    expect(JSON.parse(body.embedding)).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(body.user_id).toBe('00000000-0000-4000-8000-00000000ca01');
  });

  it('طلب فيه بيانات شخصية: لا قراءة ولا كتابة في الكاش إطلاقاً', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'api.openai.com') return llmEnvelope('إجابة آمنة');
      return null; // أي وصول لـ Supabase يفشل الاختبار
    });

    const res = await agentPost(request({ prompt: 'راسلني على test.user@example.com بخصوص الفاتورة' }));
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('/rest/v1/response_cache'))).toBe(false);
    expect(calls.some((c) => c.url.includes('/rpc/match_response_cache'))).toBe(false);
  });

  it('طلب بملفات مساحة عمل (سياق معقّد): يُستبعد من الكاش', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'api.openai.com') return llmEnvelope('لخّصت الملف');
      return null;
    });

    const res = await agentPost(
      request({
        prompt: 'لخّص index.html من فضلك',
        files: [
          {
            path: 'index.html',
            content: '<html><body>مرحبا</body></html>',
            originalContent: '',
            language: 'html',
            updatedAt: '2026-12-07T00:00:00.000Z',
          },
        ],
      })
    );
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });

  it('بلا إعداد Supabase: المسار يعمل كالمعتاد والنموذج يُستدعى', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'api.openai.com') return llmEnvelope('إجابة بلا كاش');
      return null;
    });

    const res = await agentPost(request({ prompt: 'اكتب لي ملخصاً قصيراً عن الفرق بين الكاش والذاكرة' }));
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });
});
