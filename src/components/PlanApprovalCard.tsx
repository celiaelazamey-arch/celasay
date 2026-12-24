'use client';

import type { PlanStep } from '@/lib/planVerifier';
import type { Language } from '@/types/arena';

/**
 * بطاقة خطة المرحلة 2 (§10) — مكوّن عرض بحت: يعرض خطوات الخطة **قبل** التنفيذ
 * وحالة الاعتماد المرتبط بنسختها. لا يقرر شيئًا بنفسه: الأزرار تصعد أحداثًا،
 * ومنطق الارتباط بالنسخة (`planFingerprint`/`approvalMatchesPlan`) يعيش في
 * `planVerifier`. التعديل من هذه البطاقة يعني عند المتصل إلغاء الاعتماد
 * الحالي وطلب اعتماد جديد على النسخة المعدّلة — البطاقة تعرض الحالة ولا
 * تخترع موافقة.
 */
export interface PlanApprovalCardProps {
  lang: Language;
  steps: PlanStep[];
  /** `pending` بلا اعتماد بعد · `approved` اعتماد مطابق · `stale` تغيّرت الخطة بعد اعتمادها. */
  state: 'pending' | 'approved' | 'stale';
  /** بصمة نسخة الخطة المعتمدة/المعروضة (تُعرض مختصرة). */
  fingerprint?: string;
  onApprove?: () => void;
  onCancel?: () => void;
  onEdit?: () => void;
  /** حذف خطوة من الخطة المعروضة (تعديل) — وجوده يُظهر زر حذف لكل خطوة. */
  onRemoveStep?: (stepId: string) => void;
}

export default function PlanApprovalCard({
  lang,
  steps,
  state,
  fingerprint,
  onApprove,
  onCancel,
  onEdit,
  onRemoveStep,
}: PlanApprovalCardProps) {
  const ar = lang === 'ar';
  // G3 — عرض دفاعي: أي مُدخل مشوه وقت-التشغيل (من شبكة/حالة) يُصفَّى هنا
  // فلا تنهار البطاقة أبدًا؛ القائمة الفارغة بعدها حالة مصرّح بها لا خطأ.
  const safeSteps = (Array.isArray(steps) ? steps : []).filter(
    (s): s is PlanStep =>
      !!s &&
      typeof s === 'object' &&
      typeof s.stepId === 'string' &&
      s.stepId.length > 0 &&
      typeof s.toolName === 'string' &&
      s.toolName.length > 0
  );
  const stateLabel =
    state === 'approved'
      ? ar
        ? 'معتمدة'
        : 'Approved'
      : state === 'stale'
        ? ar
          ? 'تغيّرت — يلزم اعتماد جديد'
          : 'Changed — re-approval needed'
        : ar
          ? 'بانتظار الاعتماد'
          : 'Awaiting approval';

  return (
    <section
      data-testid="plan-approval-card"
      aria-label={ar ? 'بطاقة خطة التنفيذ' : 'Execution plan card'}
      className="space-y-2 rounded-xl border border-zinc-200 bg-white/80 p-3 text-xs shadow-sm dark:border-brand-silver-800 dark:bg-[#12151c]/90"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">
          {ar ? 'خطة التنفيذ' : 'Execution plan'}
        </h3>
        <span
          data-testid="plan-state"
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
            state === 'approved'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : state === 'stale'
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
          }`}
        >
          {stateLabel}
        </span>
      </div>

      {safeSteps.length === 0 && (
        <p data-testid="plan-empty-steps" className="text-zinc-500 dark:text-zinc-400">
          {ar ? 'لا خطوات معروضة في هذه الخطة.' : 'No steps in this plan.'}
        </p>
      )}

      <ol className="space-y-1">
        {safeSteps.map((step) => (
          <li key={step.stepId} className="flex items-center gap-2">
            <span className="font-mono text-zinc-800 dark:text-zinc-200">{step.toolName}</span>
            <span className="font-mono text-[10px] text-zinc-400">{step.stepId}</span>
            {onRemoveStep && (
              <button
                type="button"
                data-testid="plan-remove-step"
                aria-label={`${step.stepId} · ${step.toolName}`}
                title={ar ? 'حذف الخطوة من الخطة' : 'Remove step from plan'}
                onClick={() => onRemoveStep(step.stepId)}
                className="rounded px-1 text-zinc-400 transition hover:text-brand-red-500"
              >
                ✕
              </button>
            )}
          </li>
        ))}
      </ol>

      {fingerprint && (
        <p className="font-mono text-[10px] text-zinc-400" dir="ltr">
          plan · {fingerprint.slice(0, 8)}
        </p>
      )}

      {state === 'stale' && (
        <p className="text-amber-700 dark:text-amber-300">
          {ar
            ? 'تغيّرت الخطة بعد اعتمادها — الاعتماد السابق باطل، ولا تُنفَّذ أي خطوة قبل اعتماد النسخة الجديدة.'
            : 'The plan changed after approval — the previous approval is void and no step runs before the new version is approved.'}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {state !== 'approved' && onApprove && (
          <button
            type="button"
            data-testid="plan-approve"
            onClick={onApprove}
            className="rounded-md bg-brand-red-500 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-brand-red-400"
          >
            {ar ? 'اعتماد الخطة' : 'Approve plan'}
          </button>
        )}
        {state === 'approved' && onEdit && (
          <button
            type="button"
            data-testid="plan-edit"
            onClick={onEdit}
            className="rounded-md border border-zinc-200 px-3 py-1.5 text-[11px] font-medium text-zinc-600 transition hover:border-brand-red-500/50 hover:text-zinc-900 dark:border-brand-silver-800 dark:text-zinc-300 dark:hover:text-white"
          >
            {ar ? 'تعديل الخطة' : 'Edit plan'}
          </button>
        )}
        {onCancel && (
          <button
            type="button"
            data-testid="plan-cancel"
            onClick={onCancel}
            className="rounded-md border border-zinc-200 px-3 py-1.5 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 dark:border-brand-silver-800 dark:text-zinc-300 dark:hover:text-white"
          >
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
        )}
      </div>
    </section>
  );
}
