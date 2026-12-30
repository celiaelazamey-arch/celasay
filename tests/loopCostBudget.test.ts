import { afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
import {
  addLoopCallCostMicroUsd,
  buildLoopCostReport,
  estimateLoopCallCostMicroUsd,
  normalizeLoopCostCapMicroUsd,
  resolveLoopCostCapMicroUsd,
} from '@/lib/loopCostBudget';
import { REFERENCE_RATE_CARD_METADATA } from '@/lib/models';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * الموجة 1 — تكلفة الحلقة: حساب من بطاقة الأسعار القائمة + سقف اختياري.
 * الرياضيات مقاسة هنا بوحدة، وسلوك الإيقاف مقاس بتكامل عبر الحلقة الحقيقية.
 */

describe('resolveLoopCostCapMicroUsd — قراءة البيئة بلا مفاجآت', () => {
  it('الغياب والقيم الفاسدة = بلا سقف', () => {
    expect(resolveLoopCostCapMicroUsd({})).toBeNull();
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: '' })).toBeNull();
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: '0' })).toBeNull();
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: '-5' })).toBeNull();
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: '12.5' })).toBeNull();
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: 'abc' })).toBeNull();
  });

  it('عدد صحيح موجب فقط يُقبل (مع تقليم المسافات)', () => {
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: '5000' })).toBe(5000);
    expect(resolveLoopCostCapMicroUsd({ LOOP_COST_CAP_MICROUSD: ' 42 ' })).toBe(42);
  });

  it('normalize يوحّد مصدري البيئة والحقن', () => {
    expect(normalizeLoopCostCapMicroUsd(5000)).toBe(5000);
    expect(normalizeLoopCostCapMicroUsd('700')).toBe(700);
    expect(normalizeLoopCostCapMicroUsd(0)).toBeNull();
    expect(normalizeLoopCostCapMicroUsd(3.5)).toBeNull();
    expect(normalizeLoopCostCapMicroUsd(null)).toBeNull();
    expect(normalizeLoopCostCapMicroUsd(undefined)).toBeNull();
  });
});

describe('حساب التكلفة من بطاقة الأسعار القائمة', () => {
  it('gpt-6-luna: 1000 مدخل + 1000 مخرج = 7500 microUSD بالبطاقة المرجعية', () => {
    expect(estimateLoopCallCostMicroUsd('gpt-6-luna', 1000, 1000)).toBe(7500);
  });

  it('نموذج غير مُسعّر أو بلا نموذج = null صراحةً لا صفر', () => {
    expect(estimateLoopCallCostMicroUsd('no-such-model', 1000, 1000)).toBeNull();
    expect(estimateLoopCallCostMicroUsd(null, 1000, 1000)).toBeNull();
  });

  it('التجميع الجاري يصبح مجهولًا عند أول نداء مجهول التكلفة', () => {
    expect(addLoopCallCostMicroUsd(0, 100)).toBe(100);
    expect(addLoopCallCostMicroUsd(100, 50)).toBe(150);
    expect(addLoopCallCostMicroUsd(null, 100)).toBeNull();
    expect(addLoopCallCostMicroUsd(100, null)).toBeNull();
  });

  it('التقرير: قياس موجود + سعر موجود ⟵ معروف، وتجاوز السقف يُعلَن', () => {
    const at = Date.parse(REFERENCE_RATE_CARD_METADATA.effectiveFrom);
    const report = buildLoopCostReport({
      modelId: 'gpt-6-luna',
      inputTokens: 1000,
      outputTokens: 1000,
      measuredTokens: true,
      capMicroUsd: 7500,
      evaluatedAtMs: at,
    });
    expect(report.estimatedCostMicroUsd).toBe(7500);
    expect(report.costKnown).toBe(true);
    expect(report.capExceeded).toBe(true);
    expect(report.rateCardStatus).toBe('fresh');
    expect(report.rateCardVersion).toBe('ref-tier-v1');
  });

  it('بلا قياس: التكلفة null والسقف لا يُعلَن متجاوزًا بلا دليل', () => {
    const report = buildLoopCostReport({
      modelId: 'gpt-6-luna',
      inputTokens: 0,
      outputTokens: 0,
      measuredTokens: false,
      capMicroUsd: 1,
    });
    expect(report.estimatedCostMicroUsd).toBeNull();
    expect(report.costKnown).toBe(false);
    expect(report.capExceeded).toBe(false);
  });

  it('بطاقة قديمة تُوسم stale لا تُخفى', () => {
    const effective = Date.parse(REFERENCE_RATE_CARD_METADATA.effectiveFrom);
    const later = effective + (REFERENCE_RATE_CARD_METADATA.maxAgeDays + 1) * 86_400_000;
    const report = buildLoopCostReport({
      modelId: 'gpt-6-luna',
      inputTokens: 10,
      outputTokens: 10,
      measuredTokens: true,
      evaluatedAtMs: later,
    });
    expect(report.rateCardStatus).toBe('stale');
  });
});

// ---- تكامل: الحلقة الحقيقية بنفس نمط agentLoop.test.ts ----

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

function envelopeUsage(payload: unknown, promptTokens?: number, completionTokens?: number): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
    ...(promptTokens !== undefined
      ? { usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens ?? 0 } }
      : {}),
  });
}

const finalEnv = (content: string) => ({ action: 'final', thinking: 'done', content, files: [], suggestions: [] });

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

describe('runAgentLoop — سقف التكلفة وتقريرها (تكامل)', () => {
  it('بتجاوز السقف: تتوقف خطوات الأدوات برمز loop-cost-cap ثم إجابة قسرية', async () => {
    const { mock } = queueFetch([
      () => envelopeUsage({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }, 100_000, 100_000),
      () => envelopeUsage(finalEnv('أجبت بما جُمع'), 100_000, 100_000),
    ]);

    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [makeFile('app.js', 'console.log(1)')], {
      modelId: 'gpt-6-luna',
      costCapMicroUsd: 1,
    });

    expect(result).not.toBeNull();
    // خطوة أداة واحدة نُفّذت، ثم أوقف السقف، ثم الإجابة القسرية:
    expect(mock).toHaveBeenCalledTimes(2);
    expect(result!.toolCalls).toHaveLength(1);
    expect(result!.terminalOutput!.join('\n')).toContain('loop-cost-cap');
    expect(result!.cost).toBeDefined();
    expect(result!.cost!.capMicroUsd).toBe(1);
    expect(result!.cost!.capExceeded).toBe(true);
    expect(result!.cost!.estimatedCostMicroUsd).toBeGreaterThan(0);
    expect(result!.terminalOutput!.join('\n')).toContain('· cost:');
  });

  it('بلا سقف: لا إيقاف، والتكلفة مُبلَّغ عنها في النتيجة والسجل', async () => {
    const { mock } = queueFetch([
      () => envelopeUsage({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }, 1000, 500),
      () => envelopeUsage(finalEnv('تمت المراجعة'), 2000, 500),
    ]);

    const result = await runAgentLoop('راجع app.js', 'ar', SETTINGS, [makeFile('app.js', 'console.log(1)')], {
      modelId: 'gpt-6-luna',
    });

    expect(mock).toHaveBeenCalledTimes(2);
    expect(result!.terminalOutput!.join('\n')).not.toContain('loop-cost-cap');
    expect(result!.cost!.capMicroUsd).toBeNull();
    expect(result!.cost!.measuredTokens).toBe(true);
    // (1000+2000)*1500/1000 + (500+500)*6000/1000 = 4500 + 6000
    expect(result!.cost!.estimatedCostMicroUsd).toBe(10_500);
  });

  it('بلا usage من المزوّد: التكلفة null صراحةً والوسم unmeasured', async () => {
    queueFetch([
      () => envelopeUsage(finalEnv('إجابة مباشرة')),
    ]);

    const result = await runAgentLoop('سؤال مباشر', 'ar', SETTINGS, [], {
      modelId: 'gpt-6-luna',
    });

    expect(result).not.toBeNull();
    expect(result!.cost!.estimatedCostMicroUsd).toBeNull();
    expect(result!.cost!.costKnown).toBe(false);
    expect(result!.cost!.measuredTokens).toBe(false);
    expect(result!.terminalOutput!.join('\n')).toContain('unmeasured');
  });
});
