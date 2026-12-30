import {
  estimateTokensCostMicroUsd,
  evaluateRateCardFreshness,
  REFERENCE_RATE_CARD_VERSION,
  type RateCardStatus,
} from '@/lib/models';

/**
 * ميزانية تكلفة حلقة الوكيل (الموجة 1 — طبقة LLM).
 *
 * الفجوة التي يسدّها: بطاقة الأسعار المرجعية (`ref-tier-v1`) و`onUsage` موجودان
 * أصلًا، لكن لا شيء يجمع تكلفة التشغيل الواحد أو يوقف خطوات الأدوات عند سقف.
 * هذه الوحدة تربط الحساب القائم بالتشغيل نفسه — بلا تغيير في عقد النموذج ولا
 * في `llmTransport`:
 *
 * - التكلفة تُحسب من توكنز المزوّد الفعلية (`usage`) بأسعار `models.ts`،
 *   وتُوسم دائمًا بحالة البطاقة (`fresh`/`stale`) ونسختها — رقمٌ بلا وسم
 *   صلاحية كاذب.
 * - بلا قياس فعلي (`measuredTokens=false`) أو لنموذج غير مُسعّر في البطاقة:
 *   التكلفة `null` صراحةً (`costKnown=false`) — لا صفرٌ مزيّف.
 * - السقف اختياري تمامًا: غيابه = لا إيقاف (سلوك الحلقة السابق حرفيًا).
 *   عند ضبطه يتوقف تنفيذ خطوات الأدوات برمز صادق `loop-cost-cap`؛
 *   الإجابة النهائية القسرية القائمة تبقى هي المخرج (لا ردّ مزيّف).
 *
 * العلم: `LOOP_COST_CAP_MICROUSD` (عدد صحيح موجب بوحدة micro-USD) — غيابه
 * أو أي قيمة غير صالحة = بلا سقف. حقن المتصل (`options.costCapMicroUsd`)
 * يعلو على البيئة، والقيمة `null` الصريحة من المتصل تُطفئ السقف حتى لو
 * ضُبط في البيئة (اختبارات ومستدعون موثوقون فقط؛ الـAPI لا يمرّرها).
 */

export const LOOP_COST_CAP_ENV = 'LOOP_COST_CAP_MICROUSD';

/** يقرأ سقف التكلفة من البيئة؛ أي قيمة غير موجبة/غير عددية = `null` (بلا سقف). */
export function resolveLoopCostCapMicroUsd(
  env: Record<string, string | undefined> = process.env
): number | null {
  return normalizeLoopCostCapMicroUsd(env.LOOP_COST_CAP_MICROUSD);
}

/** تطبيع سقف من أي مصدر (نص بيئة أو رقم متصل): موجب صحيح فقط، وإلا `null`. */
export function normalizeLoopCostCapMicroUsd(value: unknown): number | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  return null;
}

/** تكلفة نداء واحد بأسعار البطاقة؛ `null` لنموذج غير مُسعّر أو توكنز فاسدة. */
export function estimateLoopCallCostMicroUsd(
  modelId: string | null,
  inputTokens: number,
  outputTokens: number
): number | null {
  if (!modelId) return null;
  return estimateTokensCostMicroUsd(modelId, inputTokens, outputTokens);
}

/**
 * يجمع تكلفة نداء واحد على المجموع الجاري. `null` الجاري يعني «سبق أن
 * وُجد نداء مجهول التكلفة» فيبقى مجهولًا — لا يُستأنف الجمع الصامت.
 */
export function addLoopCallCostMicroUsd(
  spentMicroUsd: number | null,
  callCostMicroUsd: number | null
): number | null {
  if (spentMicroUsd === null || callCostMicroUsd === null) return null;
  return spentMicroUsd + callCostMicroUsd;
}

/** تقرير تكلفة تشغيل واحد — يُرفق بنتيجة الحلقة (`AgentTurnResult.cost`). */
export interface LoopCostReport {
  /** `null` صراحةً عند غياب القياس أو غياب سعر النموذج في البطاقة. */
  estimatedCostMicroUsd: number | null;
  /** هل عُرفت التكلفة فعلًا (قياس موجود + سعر موجود)؟ */
  costKnown: boolean;
  rateCardStatus: RateCardStatus;
  rateCardVersion: string;
  measuredTokens: boolean;
  inputTokens: number;
  outputTokens: number;
  /** السقف الفعّال عند الإيقاف (`null` = بلا سقف). */
  capMicroUsd: number | null;
  /** تجاوز مجموع التكلفة المعروف السقفَ المعلن. */
  capExceeded: boolean;
}

export function buildLoopCostReport(input: {
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  measuredTokens: boolean;
  capMicroUsd?: number | null;
  evaluatedAtMs?: number;
}): LoopCostReport {
  const { rateCardStatus } = evaluateRateCardFreshness(input.evaluatedAtMs);
  const estimate = input.measuredTokens
    ? estimateLoopCallCostMicroUsd(input.modelId, input.inputTokens, input.outputTokens)
    : null;
  const capMicroUsd = normalizeLoopCostCapMicroUsd(input.capMicroUsd ?? null);
  return {
    estimatedCostMicroUsd: estimate,
    costKnown: estimate !== null,
    rateCardStatus,
    rateCardVersion: REFERENCE_RATE_CARD_VERSION,
    measuredTokens: input.measuredTokens,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    capMicroUsd,
    capExceeded: capMicroUsd !== null && estimate !== null && estimate >= capMicroUsd,
  };
}
