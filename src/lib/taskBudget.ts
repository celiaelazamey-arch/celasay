import type { AgentMode } from '@/types/arena';

/**
 * ميزانية المهمة وسجل الإنفاق — تقدير كلفة قبل التشغيل + سقف لكل مهمة.
 *
 * لماذا؟ المنافس (مانوس) يحرق نقاطًا بلا تقدير مسبق ولا سقف: المستخدم
 * يكتشف الكلفة بعد الدفع. هنا العكس بالتصميم: قبل أي اتصال بمزوّد،
 * نقدّر كلفة المهمة بوحدات داخلية ونقارنها بسقف يضعه المستخدم أو الافتراضي،
 * فإن تجاوزته رفضنا بسعر معروض (422) بدل أن نحرق ثم نعتذر.
 *
 * الصدق في الحدود (معلن في كل مخرج):
 * - الوحدة «وحدة تخطيط داخلية» لا عملة مزوّد ولا دولار: 1 = ‏1,000 رمز
 *   مقدّر × معامل الوضع. أسعار المزوّدين الحقيقية تختلف بالنموذج ولا
 *   تُنمذج هنا — السقف حارس انحراف لا فاتورة.
 * - تقدير الرموز = المحارف ÷ 4 تقريبًا؛ العربية أثقل من ذلك فالتقدير
 *   متحفظ الاتجاهَين وموسوم «تقدير» دائمًا.
 * - التسوية عند النجاح تُسجّل بالتقدير نفسه لأن محرك الوكيل لا يعيد
 *   عدّاد الرموز الفعلي إلى المسار (يُحتفظ به لداخل الحلقة فقط).
 */

/** أساس التقدير المعلن — يظهر في الاستجابات والأدلة كما هو. */
export const TASK_BUDGET_BASIS =
  'تقدير داخلي قبل التشغيل: المحارف÷4 رموزًا × معامل الوضع، بوحدة تخطيط لا بسعر مزوّد.';

export const DEFAULT_TASK_BUDGET_UNITS = 200;
export const MAX_TASK_BUDGET_UNITS = 1_000;
export const MIN_TASK_BUDGET_UNITS = 1;

/** معامل الوضع: الحلقة والمجلس يستهلكان دورات/مقاعد متعددة لكل طلب. */
export const MODE_COST_FACTOR: Record<AgentMode, number> = {
  direct: 1,
  agent: 3,
  battle: 2,
  council: 6,
};

export interface TaskCostEstimate {
  estimatedUnits: number;
  promptTokensEst: number;
  filesTokensEst: number;
  modeFactor: number;
  basis: typeof TASK_BUDGET_BASIS;
}

export interface TaskBudgetInfo {
  estimatedUnits: number;
  capUnits: number;
}

function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / 4);
}

/** تقدير كلفة مهمة من نصها وملفاتها ووضعها — دالة نقية حتمية. */
export function estimateTaskCost(input: {
  prompt: string;
  files?: { content: string }[];
  mode: AgentMode;
}): TaskCostEstimate {
  const promptTokensEst = estimateTokens(input.prompt.length);
  const filesTokensEst = (input.files ?? []).reduce(
    (sum, f) => sum + estimateTokens(f.content.length),
    0,
  );
  const modeFactor = MODE_COST_FACTOR[input.mode] ?? 1;
  const estimatedUnits = Math.max(
    1,
    Math.ceil(((promptTokensEst + filesTokensEst) / 1_000) * modeFactor),
  );
  return {
    estimatedUnits,
    promptTokensEst,
    filesTokensEst,
    modeFactor,
    basis: TASK_BUDGET_BASIS,
  };
}

export type BudgetCapResolution =
  | { ok: true; capUnits: number; clamped: boolean; requested: number | null }
  | { ok: false };

/**
 * حلّ سقف الميزانية من مدخل غير موثوق (جسد الطلب):
 * غياب ⟵ الافتراضي؛ رقم موجب ⟵ يُقصّ على [1, 1000] مع إعلان القصّ؛
 * أي شيء آخر (نص، سالب، NaN) ⟵ مرفوض صراحة لا افتراضي صامت —
 * فالسقف طلب مالٍ صريح، والخطأ فيه يجب أن يُرى.
 */
export function resolveBudgetCap(raw: unknown): BudgetCapResolution {
  if (raw === undefined || raw === null) {
    return { ok: true, capUnits: DEFAULT_TASK_BUDGET_UNITS, clamped: false, requested: null };
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) return { ok: false };
  const requested = Math.floor(raw);
  const capUnits = Math.min(MAX_TASK_BUDGET_UNITS, Math.max(MIN_TASK_BUDGET_UNITS, requested));
  return { ok: true, capUnits, clamped: capUnits !== requested, requested };
}

export interface BudgetVerdict {
  within: boolean;
  estimatedUnits: number;
  capUnits: number;
  overBy: number;
}

/** حكم الميزانية: داخل السقف أم فوقه — بلا أي أثر جانبي. */
export function evaluateTaskBudget(
  estimate: Pick<TaskCostEstimate, 'estimatedUnits'>,
  capUnits: number,
): BudgetVerdict {
  const overBy = Math.max(0, estimate.estimatedUnits - capUnits);
  return {
    within: overBy === 0,
    estimatedUnits: estimate.estimatedUnits,
    capUnits,
    overBy,
  };
}

/** صف سجل إنفاق — ما يُكتب ويُقرأ ويُلخَّص. */
export interface SpendEntry {
  kind: 'reserved' | 'settled' | 'failed';
  units: number;
  estimatedUnits?: number;
  capUnits?: number;
  mode?: string;
  day?: string;
}

export interface SpendSummary {
  settledUnits: number;
  reservedUnits: number;
  failedCount: number;
  settledCount: number;
}

/** تلخيص نقي لسجل الإنفاق: المنفَّذ فعليًا (settled) منفصل عن المحجوز. */
export function summarizeSpend(entries: SpendEntry[]): SpendSummary {
  const summary: SpendSummary = {
    settledUnits: 0,
    reservedUnits: 0,
    failedCount: 0,
    settledCount: 0,
  };
  for (const e of entries) {
    if (e.kind === 'settled') {
      summary.settledUnits += Math.max(0, e.units);
      summary.settledCount += 1;
    } else if (e.kind === 'reserved') {
      summary.reservedUnits += Math.max(0, e.units);
    } else {
      summary.failedCount += 1;
    }
  }
  return summary;
}
