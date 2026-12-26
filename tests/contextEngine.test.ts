import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONTEXT_MIN_FILE_TOKENS,
  DEFAULT_CONTEXT_BUDGET_TOKENS,
  applyContextEngine,
  buildContextV2,
  estimateTokens,
  isContextEngineV2Enabled,
  percentileTokens,
  recordContextSample,
  resetContextSamples,
  summarizeContextSamples,
  type ContextFileLike,
  type ContextTurnLike,
} from '@/lib/contextBuilder';

const turn = (role: string, chars: number): ContextTurnLike => ({ role, content: 'h'.repeat(chars) });
const file = (path: string, chars: number): ContextFileLike => ({
  path,
  content: 'f'.repeat(chars),
  originalContent: 'f'.repeat(chars),
});

describe('علم البيئة FF_CONTEXT_ENGINE_V2', () => {
  it('`on` وحده يفعّل — بلا حالة وبمسافات زائدة', () => {
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: 'on' })).toBe(true);
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: 'ON' })).toBe(true);
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: '  on ' })).toBe(true);
  });

  it('أي قيمة أخرى — بما فيها الغياب — إطفاء', () => {
    expect(isContextEngineV2Enabled({})).toBe(false);
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: '' })).toBe(false);
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: 'off' })).toBe(false);
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: 'true' })).toBe(false);
    expect(isContextEngineV2Enabled({ FF_CONTEXT_ENGINE_V2: '1' })).toBe(false);
  });
});

describe('estimateTokens — مسطرة حتمية واحدة للوضعين', () => {
  it('الفارغ صفر، وما عداه سقف len/4 بحد أدنى 1', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
    expect(estimateTokens('a')).toBe(1);
  });
});

describe('المسار القديم (العلم مطفأ) — حرفيًا بلا تغيير', () => {
  it('تُعاد المصفوفات بالمرجع نفسه ويُقاس خط الأساس فقط', () => {
    const history = [turn('user', 4000), turn('assistant', 4000)];
    const files = [file('a.ts', 40000)];
    const result = applyContextEngine({ enabled: false, prompt: 'سؤال', history, files });
    expect(result.history).toBe(history);
    expect(result.files).toBe(files);
    expect(result.stats.mode).toBe('v1');
    expect(result.stats.outputTokens).toBe(result.stats.inputTokens);
    expect(result.stats.droppedTurns).toBe(0);
    expect(result.stats.droppedFiles).toBe(0);
    expect(result.stats.truncatedFiles).toBe(0);
  });
});

describe('البناء ضمن الميزانية', () => {
  it('تحت السقف: كل شيء يُبقى بلا اقتطاع والمخرج يساوي المدخل', () => {
    const history = [turn('user', 40), turn('assistant', 80)];
    const files = [file('a.ts', 400)];
    const result = buildContextV2({ prompt: 'مرحبا', history, files });
    expect(result.history).toHaveLength(2);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toBe(files[0]);
    expect(result.stats.outputTokens).toBe(result.stats.inputTokens);
    expect(result.stats.truncatedFiles).toBe(0);
  });

  it('فوق السقف: المخرج ≤ الميزانية، والأدوار الأحدث تُبقى بالترتيب الزمني', () => {
    const history = Array.from({ length: 16 }, (_, i) => turn(i % 2 === 0 ? 'user' : 'assistant', 4000));
    const files = [file('a.ts', 40000), file('b.ts', 40000)];
    const result = buildContextV2({ prompt: 'p'.repeat(40), history, files });
    expect(result.stats.outputTokens).toBeLessThanOrEqual(DEFAULT_CONTEXT_BUDGET_TOKENS);
    expect(result.stats.promptTokens).toBe(10);
    expect(result.stats.keptTurns).toBe(6);
    expect(result.stats.droppedTurns).toBe(10);
    // الأحدث فقط، مرتبةً زمنيًا كما وصلت
    expect(result.history.map((t) => t.role)).toEqual(
      history.slice(10).map((t) => t.role)
    );
    expect(result.stats.truncatedFiles).toBe(1);
    expect(result.stats.droppedFiles).toBe(1);
    expect(result.files[0]!.content).toContain('[context-v2 truncated]');
    // المدخلات لا تُعدَّل: الأصل كما هو
    expect(files[0]!.content).toHaveLength(40000);
  });

  it('أول دور مستخدم يُستعاد إن بقي له متسع بعد الأدوار الأحدث', () => {
    const history: ContextTurnLike[] = [
      turn('user', 40), // 10 توكنز
      ...Array.from({ length: 5 }, () => turn('assistant', 4000)), // 1000 توكن لكلٍّ — لا تسع الميزانية
    ];
    const result = buildContextV2({
      prompt: 'p'.repeat(40),
      history,
      files: [],
      budgetTokens: 1000,
    });
    expect(result.history).toHaveLength(1);
    expect(result.history[0]!.role).toBe('user');
    expect(result.history[0]!.content).toHaveLength(40);
  });

  it('الموجه وحده فوق الميزانية: لا يُقتطع أبدًا ويُحسب كاملًا', () => {
    const result = buildContextV2({
      prompt: 'p'.repeat(60000), // 15000 توكن > الميزانية
      history: [turn('user', 4000)],
      files: [file('a.ts', 40000)],
    });
    expect(result.stats.promptTokens).toBe(15000);
    expect(result.stats.outputTokens).toBe(15000);
    expect(result.history).toHaveLength(0);
    expect(result.files).toHaveLength(0);
  });

  it('بقايا ميزانية دون حدّ الاقتطاع الأدنى: لا ملفَ مقتطعًا وهميًا', () => {
    const result = buildContextV2({
      prompt: 'p'.repeat(40),
      history: [],
      files: [file('big.ts', 400000)],
      budgetTokens: 60, // بعد الموجه: 50 توكن متبقٍ < CONTEXT_MIN_FILE_TOKENS
    });
    expect(CONTEXT_MIN_FILE_TOKENS).toBeGreaterThan(50);
    expect(result.files).toHaveLength(0);
    expect(result.stats.truncatedFiles).toBe(0);
    expect(result.stats.droppedFiles).toBe(1);
  });

  it('ميزانية صفرية تعود للافتراضي المعلن', () => {
    const result = buildContextV2({ prompt: 'x', history: [], files: [], budgetTokens: 0 });
    expect(result.stats.budgetTokens).toBe(DEFAULT_CONTEXT_BUDGET_TOKENS);
  });

  it('حتمي: نفس المدخل يعطي نفس المخرج والإحصاء', () => {
    const input = {
      prompt: 'سؤال طويل '.repeat(50),
      history: Array.from({ length: 8 }, () => turn('user', 4000)),
      files: [file('a.ts', 80000), file('b.ts', 80000)],
    };
    const a = buildContextV2(input);
    const b = buildContextV2(input);
    expect(b.stats).toEqual(a.stats);
    expect(b.history).toEqual(a.history);
    expect(b.files.map((f) => f.content)).toEqual(a.files.map((f) => f.content));
  });
});

describe('القياس قبل/بعد — مجسّ ثقيل بأرقام دقيقة', () => {
  const heavy = () => ({
    prompt: 'x'.repeat(200), // 50 توكن
    history: Array.from({ length: 16 }, (_, i) => turn(i % 2 === 0 ? 'user' : 'assistant', 4000)), // 16 × 1000
    files: Array.from({ length: 5 }, (_, i) => file(`f${i}.ts`, 60000)), // 5 × 15000
  });

  it('v1 (المسار القديم) يرسل التقدير كاملًا: 91050 توكنًا للطلب', () => {
    const { prompt, history, files } = heavy();
    const result = applyContextEngine({ enabled: false, prompt, history, files });
    expect(result.stats.inputTokens).toBe(91050);
    expect(result.stats.outputTokens).toBe(91050);
  });

  it('v2 على المجسّ نفسه: 11427 توكنًا — أي −87.4% ضمن الميزانية المعلنة', () => {
    const { prompt, history, files } = heavy();
    const result = applyContextEngine({ enabled: true, prompt, history, files });
    expect(result.stats.inputTokens).toBe(91050);
    expect(result.stats.outputTokens).toBe(11427);
    expect(result.stats.outputTokens).toBeLessThanOrEqual(DEFAULT_CONTEXT_BUDGET_TOKENS);
    expect(result.stats.keptTurns).toBe(6);
    expect(result.stats.keptFiles).toBe(1);
    expect(result.stats.truncatedFiles).toBe(1);
    expect(result.stats.droppedFiles).toBe(4);
  });
});

describe('عيّنات القياس داخل المثيل (بلا SQL)', () => {
  beforeEach(() => resetContextSamples());

  it('percentileTokens: أقرب رتبة حتمية، والفارغ صفر', () => {
    expect(percentileTokens([], 95)).toBe(0);
    expect(percentileTokens([7], 95)).toBe(7);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentileTokens(hundred, 50)).toBe(50);
    expect(percentileTokens(hundred, 95)).toBe(95);
    expect(percentileTokens(hundred, 100)).toBe(100);
  });

  it('summarizeContextSamples يفصل الوضعين ويتجاهل القيم الفاسدة', () => {
    recordContextSample('v1', 100);
    recordContextSample('v1', 200);
    recordContextSample('v1', 300);
    recordContextSample('v2', 50);
    recordContextSample('v1', -5);
    recordContextSample('v1', 1.5);
    const summary = summarizeContextSamples();
    expect(summary.v1).toEqual({ count: 3, meanTokens: 200, p50Tokens: 200, p95Tokens: 300 });
    expect(summary.v2).toEqual({ count: 1, meanTokens: 50, p50Tokens: 50, p95Tokens: 50 });
  });
});
