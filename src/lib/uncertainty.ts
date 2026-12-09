/**
 * Uncertainty — تصنيف عدم اليقين الحتمي للادعاءات (الميزة 14 «Uncertainty Engine»).
 *
 * المشكلة التي يسدّها: نموذج لغوي يدّعي «النشر تم» و«الاختبارات خضراء» بثقة
 * واحدة مهما كان مصدره. هذا الملف لا يقرأ المستقبل — بل يصنّف **وضع كل ادعاء
 * بحسب الدليل المتاح عنه**: اختبار/فحص حتمي/مستند حديث/مراجعة بشرية = مؤكد؛
 * مخرج نموذج أو ملاحظة أداة وحدها = مستنتج؛ معلومة قديمة = قديمة؛ لا دليل = غير متاح؛ وحالة
 * تحتاج قرار إنسان = تحتاج إنسانًا.
 *
 * القواعد معلنة وقابلة للتدقيق — لا انطباع:
 * 1. `confirmed`: مصدر حتمي (اختبار/مستند موقّع) حديث، أو مراجعة بشرية صريحة.
 * 2. `inferred`: مخرج نموذج/استنتاج — لم يُثبت بقياس حتمي.
 * 3. `stale`: أي دليل تجاوز `STALE_AFTER_DAYS` — يُخفَّض تصنيفًا بغض النظر عن مصدره.
 * 4. `unavailable`: لا مصدر أصلًا.
 * 5. `needs_human`: حالة تستلزم بوابة مالك — لا تُحسم آليًا مهما بلغت الثقة.
 * 6. `worstOf`: أي تجميع للادعاءات يأخذ **الأسوأ** — لا متوسط التفاؤل.
 * 7. `mayAssertAsFact`: لا يجوز إثبات النجاح إلا إذا كانت كل الأدلة `confirmed`.
 *
 * الحدود: لا يتحقق من الحقيقة بنفسه — «المستند حديث» لا يعني أنه صادق.
 * الطبقة خاملة: لا يستدعيها أي مسار إنتاج اليوم؛ تستهلكها حلقة الوكيل وطبقة
 * الأدلة خلف قرار تفعيل صريح من المالك.
 */

export const STALE_AFTER_DAYS = 180;
export const AGING_AFTER_DAYS = 90;

export type UncertaintyTag =
  | 'confirmed'
  | 'inferred'
  | 'stale'
  | 'unavailable'
  | 'needs_human';

export type ClaimSourceType =
  | 'test-result'
  | 'deterministic-check'
  | 'signed-doc'
  | 'human-review'
  | 'tool-observation'
  | 'model-output'
  | 'user-asserted'
  | 'none';

export interface ClaimEvidence {
  sourceType: ClaimSourceType;
  /** عمر الدليل بالأيام (undefined = غير معروف العمر). */
  ageDays?: number;
  /** مراجعة بشرية صريحة حاسمة. */
  verifiedByHuman?: boolean;
}

/** ترتيب التصعيد — الأكبر = الأخطر. */
export const UNCERTAINTY_RANK: Record<UncertaintyTag, number> = {
  confirmed: 0,
  inferred: 1,
  stale: 2,
  unavailable: 3,
  needs_human: 4,
};

function worst(a: UncertaintyTag, b: UncertaintyTag): UncertaintyTag {
  return UNCERTAINTY_RANK[a] >= UNCERTAINTY_RANK[b] ? a : b;
}

/**
 * يصنّف ادعاءً واحدًا بحسب دليله. القواعد بالترتيب:
 * - `verifiedByHuman` وإلا مصدر حتمي وحديث ⇒ `confirmed`.
 * - مصدر حتمي لكنه هرم ⇒ `stale`.
 * - مخرج نموذج أو قول مستخدم بلا قياس ⇒ `inferred`.
 * - لا مصدر ⇒ `unavailable`.
 */
export function classifyClaim(evidence: ClaimEvidence | null | undefined): UncertaintyTag {
  if (!evidence) return 'unavailable';
  const { sourceType, ageDays } = evidence;

  if (sourceType === 'none') return 'unavailable';

  const hardSource =
    sourceType === 'test-result' ||
    sourceType === 'deterministic-check' ||
    sourceType === 'signed-doc' ||
    sourceType === 'human-review';

  // مراجعة بشرية صريحة تثبت الادعاء — لكنها لا تكذب العمر الهرم بلا حدود.
  if (evidence.verifiedByHuman) {
    if (typeof ageDays === 'number' && ageDays > STALE_AFTER_DAYS) return 'stale';
    return 'confirmed';
  }

  if (hardSource) {
    if (typeof ageDays !== 'number') return 'stale'; // مصدر حتمي مجهول العمر لا يُؤتمن عليه صامتًا
    if (ageDays > STALE_AFTER_DAYS) return 'stale';
    return 'confirmed';
  }

  if (typeof ageDays === 'number' && ageDays > STALE_AFTER_DAYS) return 'stale';
  return 'inferred';
}

/** الأسوأ عبر مجموعة ادعاءات — لا متوسط. المجموعة الفارغة = `unavailable`. */
export function worstOf(tags: UncertaintyTag[]): UncertaintyTag {
  if (tags.length === 0) return 'unavailable';
  return tags.reduce((acc, tag) => worst(acc, tag));
}

/** هل يجوز عرض النتيجة كحقيقة مثبتة؟ لا إلا إذا كانت كل الأدلة `confirmed`. */
export function mayAssertAsFact(tags: UncertaintyTag[]): boolean {
  return tags.length > 0 && tags.every((tag) => tag === 'confirmed');
}

/** هل يلزم توقف ورفع القرار للمالك؟ يتحقق فقط من وسم `needs_human`. */
export function requiresHumanGate(tags: UncertaintyTag[]): boolean {
  return tags.includes('needs_human');
}

/** وسم ادعاء بالحاجة إلى إنسان — لا صامتًا: يُسجَّل في تقرير الجهاز. */
export function escalateToHuman(reason: string): { tag: UncertaintyTag; reason: string } {
  return { tag: 'needs_human', reason: reason.trim() || 'سبب غير محدد' };
}
