/**
 * محرك السياق v2 (P1-B) — حزمة سياق محدودة الميزانية قبل أي نداء نموذج.
 *
 * المشكلة التي يقيسها ولا يدّعي أكثر منها: مسار الوكيل الحالي يمرّر
 * السجل (حتى 16 دورًا × 4000 حرف) والملفات (حتى 50 ملفًا × 300,000 حرف)
 * كما هي إلى كل مزوّد، فتتضخم تكلفة الطلب مع طول الجلسات وحجم المشروع
 * بلا سقفٍ معلن. هذه الوحدة تضع سقفًا حتميًا قابلًا للقياس:
 *
 *   - `estimateTokens` تقديرٌ خشن موثّق (سقف len/4) — نفس المسطرة في
 *     الوضعين، فالمقارنة قبل/بعد مقارنةُ حدودٍ لا ادّعاء توكنز حقيقية.
 *     أعداد المزوّد الفعلية (`usage`) تصل لاحقًا عبر `onUsage` القائم
 *     وليست بديلًا عن حجز الميزانية قبل الإرسال.
 *   - البناء: الموجه (prompt) يُحجز كاملًا أولًا ولا يُقتطع أبدًا؛
 *     الأدوار تُبقى من الأحدث مع إبقاء أول دور مستخدم؛ الملفات بالترتيب
 *     مع اقتطاعٍ معلَّم (`…[context-v2 truncated]…`) بدل حذفٍ صامت.
 *   - العلم `FF_CONTEXT_ENGINE_V2=on` وحده يفعّل (نفس نمط
 *     `CELASAY_PLAN_CARD`)؛ مطفأً تعود المصفوفات الخارجية **بالمرجع
 *     نفسه** — المسار القديم حرفيًا، بلا أي تغيير سلوك.
 *
 * القياس خفيف وبلا SQL: حدث سجلّي مهيكل لكل طلب (أرقام فقط) + عيّنة
 * ذاكرة دائرية داخل المثيل (`summarizeContextSamples`) + تقرير مجسّ
 * حتمي (`tests/contextEngine.test.ts` بوضع الكتابة). الوحدة نقية:
 * بلا شبكة وبلا تخزين وبلا عشوائية — نفس المدخل يعطي نفس المخرج.
 */

export const CONTEXT_ENGINE_FLAG_ENV = 'FF_CONTEXT_ENGINE_V2';
export const DEFAULT_CONTEXT_BUDGET_TOKENS = 12_000;
/** أصغر بقايا ميزانية تستحق اقتطاع ملفٍ بدل حذفه. */
export const CONTEXT_MIN_FILE_TOKENS = 64;
const TRUNCATION_MARKER = '\n…[context-v2 truncated]…\n';
const SAMPLE_CAPACITY = 512;

/** مفعّل فقط بالقيمة الحرفية `on` (بعد trim/خفض الحالة) — مطفأ افتراضيًا. */
export function isContextEngineV2Enabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.FF_CONTEXT_ENGINE_V2 || '').trim().toLowerCase() === 'on';
}

/**
 * تقدير توكنز حتمي: `ceil(chars/4)` لكل نص، و0 للفارغ.
 * تقريبٌ معلن — النص العربي كثيفٌ أكثر من هذا، لكن المسطرة واحدة
 * للوضعين وللميزانية الاحترازية، والغرض ترتيبُ الأولوية لا محاسبة.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export interface ContextTurnLike {
  role: string;
  content: string;
}

export interface ContextFileLike {
  path: string;
  content: string;
  originalContent?: string;
}

export interface ContextEngineStats {
  mode: 'v1' | 'v2';
  budgetTokens: number;
  promptTokens: number;
  /** تقدير ما كان سيُرسل دون المحرك (cv2) أو ما أُرسل فعلًا (v1). */
  inputTokens: number;
  /** تقدير ما يُرسل بعد المحرك؛ في v1 يساوي inputTokens حرفيًا. */
  outputTokens: number;
  keptTurns: number;
  droppedTurns: number;
  keptFiles: number;
  truncatedFiles: number;
  droppedFiles: number;
}

export interface BuildContextResult<T extends ContextTurnLike, F extends ContextFileLike> {
  history: T[];
  files: F[];
  stats: ContextEngineStats;
}

function truncateWithMarker(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= TRUNCATION_MARKER.length) return text.slice(0, Math.max(0, maxChars));
  const bodyBudget = maxChars - TRUNCATION_MARKER.length;
  const headLen = Math.ceil(bodyBudget * 0.7);
  const tailLen = bodyBudget - headLen;
  return `${text.slice(0, headLen)}${TRUNCATION_MARKER}${tailLen > 0 ? text.slice(-tailLen) : ''}`;
}

function sumTurnTokens(turns: readonly ContextTurnLike[]): number {
  return turns.reduce((acc, t) => acc + estimateTokens(t.content), 0);
}

function sumFileTokens(files: readonly ContextFileLike[]): number {
  return files.reduce((acc, f) => acc + estimateTokens(f.content), 0);
}

/**
 * بناء حزمة السياق ضمن الميزانية. حتميٌّ وبلا آثار جانبية:
 * المدخلات لا تُعدَّل (تُبنى كائنات جديدة عند الاقتطاع فقط).
 */
export function buildContextV2<T extends ContextTurnLike, F extends ContextFileLike>(input: {
  prompt: string;
  history: readonly T[];
  files: readonly F[];
  budgetTokens?: number;
}): BuildContextResult<T, F> {
  const budgetTokens = Math.max(
    1,
    Math.floor(input.budgetTokens ?? DEFAULT_CONTEXT_BUDGET_TOKENS) ||
      DEFAULT_CONTEXT_BUDGET_TOKENS
  );
  const promptTokens = estimateTokens(input.prompt);
  const inputTokens = promptTokens + sumTurnTokens(input.history) + sumFileTokens(input.files);

  const remaining = Math.max(0, budgetTokens - promptTokens);
  const historyBudget = input.files.length > 0 ? Math.ceil(remaining * 0.55) : remaining;
  const fileBudget = remaining - historyBudget;

  // الأدوار: من الأحدث إلى الأقدم ضمن ميزانية السجل، ثم أول دور مستخدم
  // إن بقي متسع — بلا قلبٍ للترتيب الزمني في المخرج.
  const keptIndexes = new Set<number>();
  let usedHistory = 0;
  for (let i = input.history.length - 1; i >= 0; i -= 1) {
    const cost = estimateTokens(input.history[i]!.content);
    if (usedHistory + cost > historyBudget) continue;
    keptIndexes.add(i);
    usedHistory += cost;
  }
  const firstUserIndex = input.history.findIndex((t) => t.role === 'user');
  if (firstUserIndex >= 0 && !keptIndexes.has(firstUserIndex)) {
    const cost = estimateTokens(input.history[firstUserIndex]!.content);
    if (usedHistory + cost <= historyBudget) {
      keptIndexes.add(firstUserIndex);
      usedHistory += cost;
    }
  }
  const history = input.history.filter((_, i) => keptIndexes.has(i));

  // الملفات: بالترتيب الأصلي؛ اقتطاعٌ معلَّم عند نفاد الميزانية لا حذف صامت.
  const files: F[] = [];
  let fileRemaining = fileBudget;
  let truncatedFiles = 0;
  for (const file of input.files) {
    const cost = estimateTokens(file.content);
    if (cost <= fileRemaining) {
      files.push(file);
      fileRemaining -= cost;
      continue;
    }
    if (fileRemaining < CONTEXT_MIN_FILE_TOKENS) break;
    const maxChars = fileRemaining * 4;
    const ratio = file.content.length > 0 ? maxChars / file.content.length : 0;
    const truncated: F = {
      ...file,
      content: truncateWithMarker(file.content, maxChars),
      ...(typeof file.originalContent === 'string' && file.originalContent.length > maxChars
        ? { originalContent: truncateWithMarker(file.originalContent, Math.floor(file.originalContent.length * ratio)) }
        : {}),
    };
    files.push(truncated);
    truncatedFiles += 1;
    fileRemaining = 0;
    break;
  }

  const outputTokens = promptTokens + sumTurnTokens(history) + sumFileTokens(files);
  return {
    history,
    files,
    stats: {
      mode: 'v2',
      budgetTokens,
      promptTokens,
      inputTokens,
      outputTokens,
      keptTurns: history.length,
      droppedTurns: input.history.length - history.length,
      keptFiles: files.length,
      truncatedFiles,
      droppedFiles: input.files.length - files.length,
    },
  };
}

/**
 * بوابة التطبيق الواحدة للمسار: مطفأً تُعاد المصفوفات **بالمرجع نفسه**
 * مع إحصاء خط الأساس (تقديرٌ فقط، بلا أي تغيير في الحمولة)؛ مفعّلًا
 * تُبنى الحزمة المحدودة. هكذا يبقى «القديم حرفيًا» خاصيةً قابلة للاختبار
 * لا وعدًا في تعليق.
 */
export function applyContextEngine<T extends ContextTurnLike, F extends ContextFileLike>(input: {
  enabled: boolean;
  prompt: string;
  history: readonly T[];
  files: readonly F[];
  budgetTokens?: number;
}): BuildContextResult<T, F> {
  if (!input.enabled) {
    const promptTokens = estimateTokens(input.prompt);
    const inputTokens = promptTokens + sumTurnTokens(input.history) + sumFileTokens(input.files);
    return {
      history: input.history as T[],
      files: input.files as F[],
      stats: {
        mode: 'v1',
        budgetTokens: input.budgetTokens ?? DEFAULT_CONTEXT_BUDGET_TOKENS,
        promptTokens,
        inputTokens,
        outputTokens: inputTokens,
        keptTurns: input.history.length,
        droppedTurns: 0,
        keptFiles: input.files.length,
        truncatedFiles: 0,
        droppedFiles: 0,
      },
    };
  }
  return buildContextV2(input);
}

// ── عيّنات داخل المثيل (قياس خفيف بلا SQL) ──────────────────────────────
// per-instance بطبيعة serverless: تُصفَّر عند البرودة ولا تُجمع عبر
// المثيلات؛ مصدر الدوام هو حدث `agent-context` السجلي لكل طلب، وهذا
// الملخص لقطة تشغيلية فورية داخل المثيل الواحد — معلنة كذلك.

export interface ContextSample {
  mode: 'v1' | 'v2';
  tokens: number;
}

const samples: ContextSample[] = [];

export function recordContextSample(mode: 'v1' | 'v2', tokens: number): void {
  if (!Number.isSafeInteger(tokens) || tokens < 0) return;
  samples.push({ mode, tokens });
  if (samples.length > SAMPLE_CAPACITY) samples.splice(0, samples.length - SAMPLE_CAPACITY);
}

export function resetContextSamples(): void {
  samples.length = 0;
}

/** مئويٌّ بأقرب رتبة (nearest-rank) على عيّنات مرتبة — حتميٌّ بلا مكتبة. */
export function percentileTokens(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1]!;
}

export interface ContextModeSummary {
  count: number;
  meanTokens: number;
  p50Tokens: number;
  p95Tokens: number;
}

export function summarizeContextSamples(): Record<'v1' | 'v2', ContextModeSummary> {
  const summarize = (mode: 'v1' | 'v2'): ContextModeSummary => {
    const values = samples.filter((s) => s.mode === mode).map((s) => s.tokens);
    if (values.length === 0) return { count: 0, meanTokens: 0, p50Tokens: 0, p95Tokens: 0 };
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return {
      count: values.length,
      meanTokens: Math.round(mean * 10) / 10,
      p50Tokens: percentileTokens(values, 50),
      p95Tokens: percentileTokens(values, 95),
    };
  };
  return { v1: summarize('v1'), v2: summarize('v2') };
}
