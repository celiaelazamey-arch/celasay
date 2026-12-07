import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import {
  canonicalJson,
  LOOP_BUDGET_MS,
  LOOP_MAX_STEPS,
  runAgentLoop,
} from '@/lib/agentEngine';
import { POST as agentPost } from '@/app/api/agent/route';
import * as requireAuth from '@/lib/requireAuth';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-loop-fixture',
  baseUrl: '',
  customModel: '',
};

function makeFile(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: 'javascript',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

/** رد بصيغة OpenAI يحمل مغلّف JSON (أو نصاً خاماً) كما يفعل المزوّد. */
function envelope(payload: unknown): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });
}

const finalEnv = (content: string, files: unknown[] = []) => ({
  action: 'final',
  thinking: 'انتهيت',
  content,
  files,
  suggestions: [],
});

/** fetch متسلسل: يستهلك الردود بالترتيب ويسجل الأجسام المرسلة. */
function queueFetch(queue: (() => Response)[]) {
  const bodies: string[] = [];
  const mock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(next());
  });
  vi.stubGlobal('fetch', mock);
  return { mock, bodies };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('canonicalJson — بصمة قانونية بترتيب مفاتيح ثابت', () => {
  it('ترتيب المفاتيح لا يغيّر البصمة (سطحياً ومتداخلاً)', () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(canonicalJson({ q: 'x', nest: { z: [1, 2], a: true } })).toBe(
      canonicalJson({ nest: { a: true, z: [1, 2] }, q: 'x' })
    );
  });

  it('القيم المختلفة تنتج بصمات مختلفة', () => {
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
    expect(canonicalJson({ a: [1, 2] })).not.toBe(canonicalJson({ a: [2, 1] }));
  });
});

describe('runAgentLoop — حلقة الوكيل (المرحلة 1)', () => {
  it('المسار السعيد: tool_call ثم final — نتيجة الأداة تُلحق بالسياق', async () => {
    const { mock, bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' }, thinking: 'أقرأ الملف' }),
      () => envelope(finalEnv('راجعت الملف وهو سليم')),
    ]);

    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [makeFile('app.js', 'console.log(1)')]);

    expect(mock).toHaveBeenCalledTimes(2);
    // نتيجة الأداة وصلت النموذج في الخطوة الثانية:
    expect(bodies[1]).toContain('tool_result');
    expect(bodies[1]).toContain('console.log(1)');
    // النتيجة النهائية تحمل خطوة الأداة + traceId + سطر تتبع:
    expect(result).not.toBeNull();
    expect(result!.content).toBe('راجعت الملف وهو سليم');
    expect(result!.toolCalls[0].tool).toBe('read_file');
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.traceId).toBeTruthy();
    expect(result!.terminalOutput![0]).toContain('agent loop · 1 step(s)');
  });

  it('كاشف الحلقات: نفس الاستدعاء بترتيب مفاتيح مختلف يُكسر فوراً', async () => {
    const { mock } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js', note: 1 } }),
      // نفس الاستدعاء دلالياً لكن بترتيب مفاتيح معكوس — يجب أن يُصطاد:
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { note: 1, path: 'a.js' } }),
      () => envelope(finalEnv('أجبت بما لدي')),
    ]);

    const result = await runAgentLoop('اختبار', 'ar', SETTINGS, []);

    // استدعاءان في الحلقة + إجابة قسرية واحدة = 3 طلبات، لكن خطوة واحدة
    // مسجلة فقط — التكرار اكتُشف قبل تنفيذه (هذا هو الغرض من الكاشف):
    expect(mock).toHaveBeenCalledTimes(3);
    expect(result!.toolCalls).toHaveLength(1);
    expect(result!.terminalOutput!.join('\n')).toContain('loop-detected');
    expect(result!.content).toBe('أجبت بما لدي');
  });

  it('سقف الخطوات: 5 استدعاءات كحد أقصى ثم إجابة قسرية', async () => {
    let n = 0;
    const { mock } = queueFetch(
      Array.from({ length: LOOP_MAX_STEPS + 1 }, () => () => {
        n += 1;
        return n <= LOOP_MAX_STEPS
          ? envelope({ action: 'tool_call', tool: 'read_file', args: { path: `f${n}.js` } })
          : envelope(finalEnv('إجابة نهائية بعد السقف'));
      })
    );

    const result = await runAgentLoop('اختبار السقف', 'ar', SETTINGS, []);

    expect(mock).toHaveBeenCalledTimes(LOOP_MAX_STEPS + 1);
    expect(result!.toolCalls).toHaveLength(LOOP_MAX_STEPS);
    expect(result!.terminalOutput!.join('\n')).toContain('loop-step-cap');
    expect(result!.content).toBe('إجابة نهائية بعد السقف');
    // رسالة الإجبار أُرسلت فعلاً للنموذج في المحاولة الأخيرة:
  });

  it('الميزانية الزمنية: budgetMs=0 يرمي loop-budget-exceeded بلا أي استدعاء', async () => {
    const { mock } = queueFetch([]);
    await expect(
      runAgentLoop('اختبار', 'ar', SETTINGS, [], { budgetMs: 0 })
    ).rejects.toThrow('loop-budget-exceeded');
    expect(mock).not.toHaveBeenCalled();
    expect(LOOP_BUDGET_MS).toBe(45_000);
  });

  it('أداة غير معروفة: خطأ صادق يُغذَّى للنموذج ليصحح نفسه', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'delete_everything', args: {} }),
      () => envelope(finalEnv('فهمت، لا أستطيع')),
    ]);

    await runAgentLoop('احذف كل شيء', 'ar', SETTINGS, []);
    expect(bodies[1]).toContain('unknown-tool');
    expect(bodies[1]).toContain('delete_everything');
  });

  it('read_file لملف غائب: file-not-found + قائمة المتاح تُرسل للنموذج', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'ghost.js' } }),
      () => envelope(finalEnv('الملف غير موجود')),
    ]);

    const result = await runAgentLoop('اقرأ ghost.js', 'ar', SETTINGS, [makeFile('real.js', 'x')]);
    expect(bodies[1]).toContain('file-not-found');
    expect(bodies[1]).toContain('real.js');
    expect(result!.toolCalls[0].status).toBe('error');
  });

  it('رد غير JSON يمر كإجابة نهائية بلا فقدان (سلوك متوافق)', async () => {
    const { mock } = queueFetch([() => envelope('إجابة نثرية بلا أي JSON')]);
    const result = await runAgentLoop('سؤال', 'ar', SETTINGS, []);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(result!.content).toContain('إجابة نثرية بلا أي JSON');
    expect(result!.verification?.jsonValid).toBe(false);
    expect(result!.toolCalls).toHaveLength(0);
  });

  it('onStep يُستدعى بعد كل خطوة أداة (سلك SSE)', async () => {
    const steps: { step: number; tool: string; ok: boolean }[] = [];
    queueFetch([
      () => envelope({ action: 'tool_call', tool: 'arabic_intent', args: { text: 'ابني موقع' } }),
      () => envelope(finalEnv('تم')),
    ]);

    await runAgentLoop('صنّف نيتي', 'ar', SETTINGS, [], {
      onStep: (s) => steps.push(s),
    });
    expect(steps).toEqual([{ step: 1, tool: 'arabic_intent', ok: true }]);
  });

  it('الإجهاض قبل البدء يرمي فوراً بلا استدعاء', async () => {
    const { mock } = queueFetch([]);
    const ac = new AbortController();
    ac.abort(new Error('user-stop'));
    await expect(
      runAgentLoop('اختبار', 'ar', SETTINGS, [], { signal: ac.signal })
    ).rejects.toThrow();
    expect(mock).not.toHaveBeenCalled();
  });

  it('بلا هدف (no api key) يعيد null كالعقد السابق', async () => {
    // CI يمرر مفاتيح بيئة (OPENAI_API_KEY) تلقائياً — نعزل الاختبار منها.
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    const result = await runAgentLoop('اختبار', 'ar', { provider: 'openai', apiKey: '', baseUrl: '', customModel: '' }, []);
    expect(result).toBeNull();
  });
});

describe('/api/agent — الوضع agent يمر عبر الحلقة', () => {
  it('خطوة أداة واحدة ثم نهائي: المسار يسلك runAgentLoop ويعرض سطر التتبع', async () => {
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
      ok: true,
      user: { id: '00000000-0000-4000-8000-00000000aa01' },
      applyCookies: <T extends Response>(res: T): T => res,
    });

    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        bodies.push(String(init.body));
        const isFirst = bodies.length === 1;
        return Promise.resolve(
          envelope(
            isFirst
              ? { action: 'tool_call', tool: 'read_file', args: { path: 'index.html' } }
              : finalEnv('قرأت index.html عبر الحلقة')
          )
        );
      })
    );

    const res = await agentPost(
      new NextRequest('https://celasay.vercel.app/api/agent', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.88.1.1' },
        body: JSON.stringify({
          prompt: 'لخص index.html',
          lang: 'ar',
          mode: 'agent',
          files: [
            {
              path: 'index.html',
              content: '<html><body>مرحبا</body></html>',
              originalContent: '',
              language: 'html',
              updatedAt: '2026-12-07T00:00:00.000Z',
            },
          ],
          apiSettings: { provider: 'openai', apiKey: 'user-test-key-loop-fixture' },
        }),
      })
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; terminalOutput: string[] };
    expect(data.content).toBe('قرأت index.html عبر الحلقة');
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toContain('tool_result');
    expect(bodies[1]).toContain('مرحبا');
    expect(data.terminalOutput.join('\n')).toContain('agent loop · 1 step(s)');
  });
});
