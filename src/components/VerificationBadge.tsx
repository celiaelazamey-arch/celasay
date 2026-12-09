'use client';

import React from 'react';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import type { Language, OutputVerificationSummary } from '@/types/arena';

/**
 * شارة فحص مخرجات النموذج.
 *
 * **المشكلة التي تحلّها:** `OutputVerification` كان يُحسب في المحرك ثم يُهمَل —
 * لا يصل للواجهة ولا يُحفظ. أي أن المستخدم كان يرى «تم» بلا دليل، وهو بالضبط
 * ما يرفضه مبدأ «التحقق أهم من الثقة».
 *
 * **قاعدتان:**
 * 1. **لا شارة بلا فحص.** إن غاب `verification` لا يُعرض شيء — لا «نجح» مختلقة.
 * 2. **الفشل يُعدّد، لا يُلوّن فقط.** الرقم والقائمة يُقرآن، والأيقونة وحدها لا
 *    تخبر أحدًا ما الذي رُفض ولماذا.
 */
export default function VerificationBadge({
  verification,
  planShadowChecks,
  lang,
}: {
  verification: OutputVerificationSummary;
  /** ملاحظات فحص الخطة في وضع الظل — 0 أو غير موجود = لا شيء يُعرض. */
  planShadowChecks?: number;
  lang: Language;
}) {
  const ar = lang === 'ar';
  const passed = verification.passed;

  const problems: string[] = [];
  if (!verification.jsonValid) problems.push(ar ? 'غلاف JSON غير صالح' : 'invalid JSON envelope');
  if (verification.rejectedPaths.length > 0)
    problems.push(
      ar
        ? `${verification.rejectedPaths.length} مسار مرفوض`
        : `${verification.rejectedPaths.length} rejected path(s)`
    );
  if (verification.duplicatePaths.length > 0)
    problems.push(
      ar
        ? `${verification.duplicatePaths.length} مسار مكرّر`
        : `${verification.duplicatePaths.length} duplicate path(s)`
    );
  if (verification.truncatedFileCount > 0)
    problems.push(
      ar
        ? `${verification.truncatedFileCount} ملف مقصوص`
        : `${verification.truncatedFileCount} truncated file(s)`
    );
  if (verification.totalBytesCapped) problems.push(ar ? 'تجاوز حدّ البايتات' : 'byte budget capped');
  if (verification.invalidJsonFiles.length > 0)
    problems.push(
      ar
        ? `${verification.invalidJsonFiles.length} ملف JSON تالف`
        : `${verification.invalidJsonFiles.length} invalid JSON file(s)`
    );
  if (verification.externalAssetWarnings.length > 0)
    problems.push(
      ar
        ? `${verification.externalAssetWarnings.length} ملف يستدعي أصلًا خارجيًا (يحجبه العزل)`
        : `${verification.externalAssetWarnings.length} file(s) calling an external asset (blocked by sandbox)`
    );

  // ملاحظات الظل تُعرض كسطر مستقل لا تُدمج في عدّاد الفحص: خلطهما يجعل
  // فشلًا حقيقيًا يبدو مثل ملاحظة استشارية.
  const shadow =
    typeof planShadowChecks === 'number' && planShadowChecks > 0 ? (
      <span
        data-testid="plan-shadow-badge"
        title={
          ar
            ? 'ملاحظات من فحص الخطة؛ الحظر غير مفعّل (وضع ظل)'
            : 'Notes from the plan check; blocking is not enabled (shadow mode)'
        }
        className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap bg-amber-500/15 text-amber-700 dark:text-amber-400"
      >
        {ar ? `${planShadowChecks} ملاحظة خطة` : `${planShadowChecks} plan note(s)`}
      </span>
    ) : null;

  return (
    <span className="inline-flex items-center gap-1">
      {shadow}
    <span
      data-testid="verification-badge"
      data-passed={passed ? 'true' : 'false'}
      title={problems.join(' · ') || (ar ? 'كل الفحوص اجتازت' : 'All checks passed')}
      className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap ${
        passed
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
          : 'bg-red-500/15 text-red-700 dark:text-red-400'
      }`}
    >
      {passed ? <BadgeCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
      <span>
        {passed
          ? ar
            ? 'مخرجات محقَّقة'
            : 'Output verified'
          : ar
          ? `${problems.length} ملاحظة فحص`
          : `${problems.length} check issue(s)`}
      </span>
    </span>
    </span>
  );
}
