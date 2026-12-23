import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import {
  canonicalJson,
  LOOP_BUDGET_MS,
  LOOP_MAX_STEPS,
  MAX_RETRIES_PER_STEP,
  loopPromptBudget,
  runAgentLoop,
  validateToolArgs,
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

  it('سقف الخطوات: 5 استدعاءات ناجحة كحد أقصى ثم إجابة قسرية', async () => {
    // خطوات ناجحة (أداة محلية حتمية) — كي يقيس الاختبار السقف لا مسار التصحيح.
    let n = 0;
    const { mock } = queueFetch(
      Array.from({ length: LOOP_MAX_STEPS + 1 }, () => () => {
        n += 1;
        return n <= LOOP_MAX_STEPS
          ? envelope({ action: 'tool_call', tool: 'arabic_intent', args: { text: `طلب ${n}` } })
          : envelope(finalEnv('إجابة نهائية بعد السقف'));
      })
    );

    const result = await runAgentLoop('اختبار السقف', 'ar', SETTINGS, []);

    expect(mock).toHaveBeenCalledTimes(LOOP_MAX_STEPS + 1);
    expect(result!.toolCalls).toHaveLength(LOOP_MAX_STEPS);
    expect(result!.toolCalls.every((step) => step.state === 'ok')).toBe(true);
    expect(result!.terminalOutput!.join('\n')).toContain('loop-step-cap');
    expect(result!.content).toBe('إجابة نهائية بعد السقف');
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

/** يفك جسم الطلب ويعيد نص رسالة النظام كما يراها النموذج (بلا تهريب JSON). */
function systemPrompt(body: string): string {
  const parsed = JSON.parse(body) as { messages: { role: string; content: string }[] };
  return parsed.messages.find((m) => m.role === 'system')?.content ?? '';
}

/** آخر تغذية راجعة منظمة (tool_feedback) في الطلب، مفكوكة ككائن. */
function lastFeedback(body: string): Record<string, unknown> {
  const parsed = JSON.parse(body) as { messages: { role: string; content: string }[] };
  const raw = parsed.messages
    .filter((m) => m.role === 'user' && m.content.includes('tool_feedback'))
    .pop()?.content;
  return (JSON.parse(raw ?? '{}') as { tool_feedback?: Record<string, unknown> }).tool_feedback ?? {};
}

/** كل ما يراه النموذج في الطلب: رسالة النظام + الرسائل + نتائج الأدوات. */
function modelContext(body: string): string {
  const parsed = JSON.parse(body) as { messages: { content: string }[] };
  return parsed.messages.map((m) => m.content).join('\n');
}

describe('runAgentLoop — المرحلة 2: التحميل الكسول للأدوات (Lazy Tool Loading)', () => {
  it('الطلب الأولي يحمل فهرساً خفيفاً (اسم + وصف) بلا أي مخطط JSON', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }),
      () => envelope(finalEnv('تم')),
    ]);

    await runAgentLoop('راجع app.js', 'ar', SETTINGS, [makeFile('app.js', 'x')]);

    const first = systemPrompt(bodies[0]);
    // الفهرس موجود بصيغة «اسم — وصف» فقط:
    expect(first).toContain('- read_file —');
    expect(first).toContain('- inspect_tool —');
    expect(first).toContain('- arabic_rank —');
    // ولا مخطط واحد فيه (لا معاملات ولا required/additionalProperties):
    expect(first).not.toContain('additionalProperties');
    expect(first).not.toContain('"parameters"');
    expect(first).not.toContain('"required"');
    expect(first).not.toContain('Tool schemas loaded');
  });

  it('توفير التوكنز قابل للقياس: الفهرس أصغر من حمل كل المخططات', () => {
    const budget = loopPromptBudget('ar');
    expect(budget.fullSchemaChars).toBeGreaterThan(budget.catalogChars);
    expect(budget.savedPct).toBeGreaterThan(20);
  });

  it('inspect_tool يجلب المخطط الصحيح ثم يسمح بتنفيذ الأداة فعلياً', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'inspect_tool', args: { name: 'read_file' } }),
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }),
      () => envelope(finalEnv('قرأت الملف بعد استكشاف مخططه')),
    ]);

    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [
      makeFile('app.js', 'console.log(42)'),
    ]);

    // الخطوة التالية ترى مخطط المعاملات الكامل (من نتيجة inspect_tool):
    expect(modelContext(bodies[1])).toContain('"tool":"read_file"');
    expect(modelContext(bodies[1])).toContain('"required":["path"]');
    // وتنفّذت الأداة فعلياً بمخططها الصحيح:
    expect(modelContext(bodies[2])).toContain('"ok":true');
    expect(modelContext(bodies[2])).toContain('console.log(42)');
    expect(result!.toolCalls.map((s) => s.tool)).toEqual(['inspect_tool', 'read_file']);
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.toolCalls[1].status).toBe('completed');
    expect(result!.content).toContain('قرأت الملف');
  });

  it('الكاش داخل الدورة: إعادة الاستكشاف تعيد already-loaded بلا مخطط مكرر', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'inspect_tool', args: { name: 'read_file' } }),
      () => envelope({ action: 'tool_call', tool: 'arabic_intent', args: { text: 'ابني موقع' } }),
      () => envelope({ action: 'tool_call', tool: 'inspect_tool', args: { name: 'read_file' } }),
      () => envelope(finalEnv('انتهيت')),
    ]);

    const result = await runAgentLoop('اختبر الكاش', 'ar', SETTINGS, [makeFile('a.js', 'x')]);

    // الخطوة الثالثة لم تُكرر المخطط بل أبلغت أنه محمّل، والمخطط باقٍ في النظام:
    expect(modelContext(bodies[3])).toContain('already-loaded');
    expect(systemPrompt(bodies[3])).toContain('"required":["path"]');
    // المخطط المحقون مرة واحدة فقط (لا تكرار داخل رسالة النظام):
    expect(systemPrompt(bodies[3]).split('"tool":"read_file"').length - 1).toBe(1);
    expect(result!.toolCalls).toHaveLength(3);
    expect(result!.toolCalls[2].output).toContain('already-loaded');
  });

  it('الكاش محصور بالدورة: طلب جديد يبدأ بفهرس بلا مخططات', async () => {
    const first = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'inspect_tool', args: { name: 'read_file' } }),
      () => envelope(finalEnv('أ')),
    ]);
    await runAgentLoop('أ', 'ar', SETTINGS, [makeFile('a.js', 'x')]);
    expect(systemPrompt(first.bodies[1])).toContain('Tool schemas loaded');

    const second = queueFetch([() => envelope(finalEnv('ب'))]);
    await runAgentLoop('ب', 'ar', SETTINGS, [makeFile('a.js', 'x')]);
    expect(systemPrompt(second.bodies[0])).not.toContain('"parameters"');
    expect(systemPrompt(second.bodies[0])).not.toContain('additionalProperties');
    expect(systemPrompt(second.bodies[0])).not.toContain('Tool schemas loaded');
  });

  it('تنفيذ أداة بلا استكشاف يحقن مخططها للخطوات التالية (تصحيح ذاتي)', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'a.js' } }),
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'b.js' } }),
      () => envelope(finalEnv('تم')),
    ]);

    await runAgentLoop('اقرأ ملفين', 'ar', SETTINGS, [makeFile('a.js', '1'), makeFile('b.js', '2')]);

    // الطلب الأول بلا مخطط، والثالث بعده صار يحمل مخطط read_file:
    expect(systemPrompt(bodies[0])).not.toContain('"required"');
    expect(systemPrompt(bodies[2])).toContain('"required":["path"]');
  });
});

describe('runAgentLoop — المرحلة 3: Verify ← Fix (التصحيح الذاتي)', () => {
  it('معامل باسم خاطئ: فشل تحقق قبل التنفيذ ثم تصحيح ناجح في المحاولة الثانية', async () => {
    const { bodies } = queueFetch([
      // معامل خاطئ (paths بدل path) — يُرفض قبل أي تنفيذ:
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { paths: 'app.js' } }),
      // المحاولة التصحيحية بالمخطط الصحيح:
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }),
      () => envelope(finalEnv('قرأت الملف بعد التصحيح')),
    ]);

    const files = [makeFile('app.js', 'console.log(7)')];
    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, files);

    // التغذية الراجعة منظمة وتحمل سبب الفشل + المخطط الصحيح:
    const feedback = lastFeedback(bodies[1]);
    expect(feedback.problem).toContain('unknown-arg');
    expect(feedback.retry_allowed).toBe(true);
    expect(feedback.phase).toBe('args');
    expect((feedback.parameters as { required: string[] }).required).toEqual(['path']);

    // التنفيذ لم يحدث في المحاولة الفاشلة، وحدث فعلاً بعد التصحيح:
    expect(result!.toolCalls).toHaveLength(2);
    expect(result!.toolCalls.map((s) => s.state)).toEqual(['failed', 'repaired']);
    expect(result!.toolCalls[0].status).toBe('error');
    expect(result!.toolCalls[1].status).toBe('completed');
    expect(bodies[2]).toContain('console.log(7)');
    // الخطوة المنطقية واحدة (المحاولة التصحيحية لا تستهلك خطوة):
    expect(result!.terminalOutput![0]).toContain('agent loop · 1 step(s)');
    expect(result!.terminalOutput![0]).toContain('0 ok · 1 repaired · 1 failed');
    expect(result!.content).toContain('بعد التصحيح');
  });

  it('معامل ناقص: missing-arg مع اسم الحقل المطلوب', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'arabic_intent', args: {} }),
      () => envelope(finalEnv('فهمت المطلوب')),
    ]);

    await runAgentLoop('صنّف', 'ar', SETTINGS, []);
    const feedback = lastFeedback(bodies[1]);
    expect(feedback.problem).toContain('missing-arg');
    expect(feedback.problem).toContain('"text"');
    expect((feedback.parameters as { required: string[] }).required).not.toContain('items');
  });

  it('خطأ تنفيذ (مسار غير موجود) يُعاد للمخطط ثم ينجح بعد التصحيح', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'ghost.js' } }),
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'real.js' } }),
      () => envelope(finalEnv('قرأت real.js')),
    ]);

    const result = await runAgentLoop('اقرأ', 'ar', SETTINGS, [makeFile('real.js', 'ok-content')]);

    const feedback = lastFeedback(bodies[1]);
    expect(feedback.phase).toBe('exec');
    expect(feedback.problem).toBe('file-not-found');
    expect(feedback.tool_output).toContain('real.js'); // قائمة المتاح داخل التغذية الراجعة
    expect(result!.toolCalls.map((s) => s.state)).toEqual(['failed', 'repaired']);
    expect(bodies[2]).toContain('ok-content');
  });

  it('سقف المحاولة الواحدة: محاولتان فاشلتان ثم منع صريح لأي ثالثة', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { paths: 'a.js' } }),
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { pat: 'a.js' } }),
      () => envelope(finalEnv('توقفت بعد محاولتين')),
    ]);

    const result = await runAgentLoop('اقرأ', 'ar', SETTINGS, [makeFile('a.js', 'x')]);

    expect(MAX_RETRIES_PER_STEP).toBe(1);
    // محاولتان فقط نفّذتا (كلاهما فشل تحقق)، والثالثة مُنعت صراحةً:
    expect(result!.toolCalls).toHaveLength(2);
    expect(result!.toolCalls.every((s) => s.state === 'failed')).toBe(true);
    const lastFeedbackMsg = lastFeedback(bodies[2]);
    expect(lastFeedbackMsg.retry_allowed).toBe(false);
    expect(lastFeedbackMsg.instruction).toContain('Repair budget for this step is exhausted');
    expect(result!.terminalOutput![0]).toContain('2 failed');
    expect(result!.content).toContain('توقفت');
  });

  it('التعافي ذاتي التصحيح: محاكاة 503 على أداة رئيسية، تبديل للأداة البديلة، وبصمة HEALED_WITH_FALLBACK', async () => {
    const { bodies } = queueFetch([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'github_connector',
          args: { repo: 'celiaelazamey-arch/celasay' },
        }),
      () =>
        envelope({
          action: 'tool_call',
          tool: 'read_file',
          args: { path: 'fallback.txt' },
        }),
      () => envelope(finalEnv('تم استرجاع البيانات عبر المسار البديل')),
    ]);

    const result = await runAgentLoop('استرجع التحديثات', 'ar', SETTINGS, [
      makeFile('fallback.txt', 'محتوى بديل محلي'),
    ], {
      simulatedToolFailures: {
        github_connector: 'HTTP 503 Service Unavailable: upstream git gateway timeout after 5000ms',
      },
    });

    expect(result).not.toBeNull();
    expect(result!.toolCalls).toHaveLength(2);
    expect(result!.toolCalls[0].title).toContain('github_connector');
    expect(result!.toolCalls[0].state).toBe('failed');
    expect(result!.toolCalls[1].title).toContain('read_file');
    expect(result!.toolCalls[1].state).toBe('repaired');

    // فحص رسالة التغذية الراجعة بعد عطل 503
    const feedbackMsg = lastFeedback(bodies[1]);
    expect(feedbackMsg.tool).toBe('github_connector');
    expect(feedbackMsg.phase).toBe('exec');
    expect(feedbackMsg.instruction).toContain('upstream failure');

    // إثبات التعافي في حزمة الإثبات
    const proof = result!.executionProof;
    expect(proof).toBeDefined();
    expect(proof?.selfHealing?.healed).toBe(true);
    expect(proof?.selfHealing?.marker).toBe('HEALED_WITH_FALLBACK');
    expect(proof?.selfHealing?.failedToolId).toBeDefined();
    expect(proof?.selfHealing?.fallbackToolId).toBeDefined();
    expect(proof?.selfHealing?.failedToolId).not.toBe(proof?.selfHealing?.fallbackToolId);
    expect(proof?.evidenceRefs.some((r) => r.includes('self-healing:HEALED_WITH_FALLBACK'))).toBe(true);
    expect(result!.terminalOutput?.some((line) => line.includes('HEALED_WITH_FALLBACK'))).toBe(true);
  });

  it('تحقق المعاملات حتمي: unknown-arg / missing-arg / bad-type / maxItems', () => {
    const readFile = {
      type: 'object' as const,
      properties: { path: { type: 'string' as const, description: 'p' } },
      required: ['path'],
      additionalProperties: false as const,
    };
    expect(validateToolArgs(readFile, { path: 'a.js' })).toBeNull();
    expect(validateToolArgs(readFile, {})).toContain('missing-arg');
    expect(validateToolArgs(readFile, { paths: 'a.js' })).toContain('unknown-arg');
    expect(validateToolArgs(readFile, { path: 42 })).toContain('bad-type');

    const rank = {
      type: 'object' as const,
      properties: {
        items: { type: 'array' as const, items: { type: 'string' as const }, maxItems: 2, description: 'i' },
        query: { type: 'string' as const, description: 'q' },
      },
      required: ['items', 'query'],
      additionalProperties: false as const,
    };
    expect(validateToolArgs(rank, { items: ['a'], query: 'q' })).toBeNull();
    expect(validateToolArgs(rank, { items: ['a', 'b', 'c'], query: 'q' })).toContain('too-many-items');
    expect(validateToolArgs(rank, { items: ['a', 1], query: 'q' })).toContain('bad-type');
  });
});

describe('task dossier shadow experiment', () => {
  it('is opt-in and projects only existing observations, never test success or raw data', async () => {
    queueFetch([() => envelope(finalEnv('done'))]);
    const disabled = await runAgentLoop('private goal', 'en', SETTINGS, []);
    expect(disabled?.taskDossier).toBeUndefined();

    queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'private.js' } }),
      () => envelope(finalEnv('done')),
    ]);
    const enabled = await runAgentLoop('private goal', 'en', SETTINGS,
      [makeFile('private.js', 'private content')], { taskDossierShadow: true });
    const dossier = enabled?.taskDossier;
    expect(dossier).toMatchObject({
      advisory: true, executionAuthorized: false,
      budget: { toolStepsUsed: 1, toolStepsLimit: LOOP_MAX_STEPS, tokenUsage: null },
      verification: { tests: 'not-run', toolAttempts: { ok: 1, repaired: 0, failed: 0 } },
    });
    expect(dossier?.taskId).toBe(enabled?.traceId);
    expect(JSON.stringify(dossier)).not.toMatch(/private goal|private\.js|private content/);
  });
});

describe('search_drive_index — بحث فهرس Drive من داخل الحلقة', () => {
  const MATCHES = [
    {
      driveFileId: 'drive-1',
      name: 'ميزانية 2026.txt',
      mimeType: 'text/plain',
      webViewLink: 'https://drive.example/1',
      excerpt: 'مقتطف مموّه عن الميزانية',
      source: 'workspace-sync' as const,
      similarity: 0.87,
    },
  ];

  it('المسار السعيد: القدرة المحقونة من الخادم تُستدعى بالاستعلام المُصفّى وتعود المطابقات', async () => {
    const { mock, bodies } = queueFetch([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'search_drive_index',
          args: { query: '  الميزانية  ' },
          thinking: 'أبحث في فهرس Drive',
        }),
      () => envelope(finalEnv('وجدت ملف الميزانية')),
    ]);
    const search = vi.fn(async () => ({ available: true, matches: MATCHES }));

    const result = await runAgentLoop('ابحث عن الميزانية في ملفاتي', 'ar', SETTINGS, [], {
      driveSearch: { search },
    });

    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('الميزانية');
    expect(bodies[1]).toContain('ميزانية 2026.txt');
    expect(bodies[1]).toContain('مقتطف مموّه عن الميزانية');
    expect(bodies[1]).toContain('https://drive.example/1');
    expect(result).not.toBeNull();
    // المحرك يسجّل كل أدوات الحلقة عدا read_file/inspect_tool تحت 'cell_tool'
    // والاسم الحقيقي في العنوان — وهذا عقد التسجيل القائم لا استثناء.
    expect(result!.toolCalls[0].title).toContain('search_drive_index');
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.content).toBe('وجدت ملف الميزانية');
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('بلا قدرة محقونة: الأداة مخفية عن الفهرس واستدعاؤها unknown-tool', async () => {
    const { bodies } = queueFetch([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'search_drive_index',
          args: { query: 'الميزانية' },
        }),
      () => envelope(finalEnv('الفهرس غير مهيأ')),
    ]);

    const result = await runAgentLoop('ابحث', 'ar', SETTINGS, []);

    // مخفية من الطلب الأولي أصلًا — لا ضجيج ولا سجلات وهمية.
    expect(bodies[0]).not.toContain('search_drive_index');
    const feedback = lastFeedback(bodies[1]);
    expect(feedback.phase).toBe('exec');
    expect(feedback.problem).toContain('unknown-tool');
    expect(result!.toolCalls[0].state).toBe('failed');
  });

  it('مع قدرة محقونة: الأداة ظاهرة في الفهرس الأولي', async () => {
    const { bodies } = queueFetch([
      () => envelope(finalEnv('جاهز للبحث')),
    ]);
    const search = vi.fn(async () => ({ available: true, matches: [] }));

    await runAgentLoop('ابحث', 'ar', SETTINGS, [], { driveSearch: { search } });

    expect(bodies[0]).toContain('search_drive_index');
  });

  it('inspect_tool لا تكشف أداة مخفية', async () => {
    const { bodies } = queueFetch([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'inspect_tool',
          args: { name: 'search_drive_index' },
        }),
      () => envelope(finalEnv('لا توجد هذه الأداة')),
    ]);

    await runAgentLoop('افحص الأداة', 'ar', SETTINGS, []);

    const feedback = lastFeedback(bodies[1]);
    expect(feedback.problem).toContain('unknown-tool');
    // الاسم يظهر في رسالة الخطأ فقط؛ قائمة الأدوات المتاحة لا تتضمنه.
    const available = String(feedback.tool_output ?? '').split('available: ')[1] ?? '';
    expect(available).not.toContain('search_drive_index');
    expect(available).toContain('read_file');
  });

  it('متاح بلا مطابقة: نجاح صريح no-matches لا فشل', async () => {
    const { bodies } = queueFetch([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'search_drive_index',
          args: { query: 'موضوع غامض' },
        }),
      () => envelope(finalEnv('لا توجد ملفات مطابقة')),
    ]);
    const search = vi.fn(async () => ({ available: true, matches: [] }));

    const result = await runAgentLoop('ابحث', 'ar', SETTINGS, [], {
      driveSearch: { search },
    });

    expect(bodies[1]).toContain('no-matches');
    expect(result!.toolCalls[0].status).toBe('completed');
    expect(result!.content).toBe('لا توجد ملفات مطابقة');
  });

  it('القدرة ترمي: تُعزل كفشل مغلق لا استثناء للحلقة', async () => {
    const { bodies } = queueFetch([
      () =>
        envelope({
          action: 'tool_call',
          tool: 'search_drive_index',
          args: { query: 'الميزانية' },
        }),
      () => envelope(finalEnv('تعذّر البحث الآن')),
    ]);
    const search = vi.fn(async () => {
      throw new Error('rpc-down');
    });

    const result = await runAgentLoop('ابحث', 'ar', SETTINGS, [], {
      driveSearch: { search },
    });

    const feedback = lastFeedback(bodies[1]);
    expect(feedback.phase).toBe('exec');
    expect(feedback.problem).toContain('drive-index-unavailable');
    expect(result!.toolCalls[0].state).toBe('failed');
  });

  it('استعلام مفقود: missing-arg مع اسم الحقل المطلوب', async () => {
    const { bodies } = queueFetch([
      () =>
        envelope({ action: 'tool_call', tool: 'search_drive_index', args: {} }),
      () => envelope(finalEnv('أوضح لي الاستعلام')),
    ]);
    const search = vi.fn(async () => ({ available: true, matches: [] }));

    await runAgentLoop('ابحث', 'ar', SETTINGS, [], { driveSearch: { search } });

    const feedback = lastFeedback(bodies[1]);
    expect(feedback.problem).toContain('missing-arg');
    expect(feedback.problem).toContain('"query"');
    expect(search).not.toHaveBeenCalled();
  });
});
