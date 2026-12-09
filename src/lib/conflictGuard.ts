/**
 * حراس الصراع — أربعة أنماط كانت تمرّ بلا رصد، لا بلا حلّ.
 *
 * **الإطار:** الصراع في نظام وكيل ليس عطلًا، بل تقاطع قيود لها أولويات مختلفة.
 * الهندسة الصحيحة لا تُلغيه بل تجعله **مرئيًا وقابلًا للحسم بقاعدة مكتوبة**.
 * هذا الملف يضيف الرؤية؛ قرار الحسم يبقى في الكود الذي يستهلكه (الحلقة والقرار).
 *
 * **الأنماط الأربعة:**
 * 1. **تذبذب A→B→A** — كاشف الحلقة القديم يقارن الخطوة بالسابقة فقط، فتتابع
 *    `a → b → a → b` يمرّ كأنه تقدّم حتى يستهلك سقف الخطوات. حركة بلا تقدّم.
 * 2. **إفراط في المنع** — بصمة حقن واحدة في وثيقة تعليمية ليست هجومًا. بلا تفريق
 *    بين «مشتبه» و«عدائي» يصير الحارس نفسه هو المشكلة.
 * 3. **الكتابة على حالة قديمة** — قراءة ملف، تغيّره، ثم كتابة استنادًا إلى القراءة
 *    القديمة. سباق حالة داخل دورة واحدة.
 * 4. **انحراف الخطة** — ما أعلنه النموذج مقابل ما نفّذه فعلًا.
 *
 * **قاعدة مشتركة:** لا شيء هنا يحظر. الثلاثة الأولى تُعلن، والحظر قرار المستدعي.
 * الحارس الذي يحظر صامتًا يُنتج صراعًا أعلى من الذي يمنعه.
 */

// ---------------------------------------------------------------------------
// 1) التذبذب: نمط متكرّر غير متجاور
// ---------------------------------------------------------------------------

export type LoopPattern = 'none' | 'repeat' | 'oscillation';

export interface FingerprintWindow {
  /** طول النافذة القصوى التي تُفحص (عدد بصمات سابقة). */
  window: number;
}

/**
 * يفحص بصمة الخطوة الحالية مقابل نافذة الخطوات السابقة.
 *
 * - `repeat`      = نفس البصمة في الخطوة **السابقة** (كاشف الحلقة القديم).
 * - `oscillation` = نفس البصمة موجودة في النافذة لكن **ليست** السابقة، أو أن
 *   آخر خطوتين تشكّلان تقدّمًا عكسيًا (تأرجح).
 *
 * النافذة 4 افتراضيًا: تكشف A→B→A و A→B→C→A بلا أن تُطارد تاريخ المهمة كله،
 * فتكرار أداة بعد خمس خطوات قد يكون مشروعًا (قراءة ملف بعد تعديله).
 */
export const OSCILLATION_WINDOW = 4;

export function detectLoopPattern(
  recent: readonly string[],
  next: string,
  window: number = OSCILLATION_WINDOW
): LoopPattern {
  if (recent.length === 0) return 'none';
  if (recent[recent.length - 1] === next) return 'repeat';
  const slice = recent.slice(-window);
  if (slice.includes(next)) return 'oscillation';
  return 'none';
}

// ---------------------------------------------------------------------------
// 2) الإفراط في المنع: تصنيف بدل عدّاد
// ---------------------------------------------------------------------------

export type OutputRisk = 'clean' | 'suspicious' | 'hostile';

export interface RiskAssessment {
  risk: OutputRisk;
  /** لماذا صُنِّف كذلك — سطر مقروء يُعرض لا يُخفى. */
  reason: string;
  flaggedCount: number;
}

/** عتبة «عدائي»: بصمتان مستقلتان، أو بصمة قرب بداية المحتوى (تعليمات مُقدَّمة). */
const HOSTILE_MIN_SIGNALS = 2;
/** أول هذا العدد من المحارف يُعتبر «بداية» المحتوى المحرّضة. */
const LEADING_CHARS = 200;

/**
 * يصنّف مخرَج أداة حسب خطورته بدل التعامل مع كل بصمة كعداء.
 *
 * القاعدة: **موضع البصمة يغيّر معناها.** «تجاهل التعليمات السابقة» في أول سطرين
 * تعليمات موجّهة للنموذج؛ نفسها في الفقرة الثلاثين من توثيق أمني = شرح.
 */
export function assessToolOutput(rawOutput: string, flaggedPatterns: readonly string[]): RiskAssessment {
  const flaggedCount = flaggedPatterns.length;
  if (flaggedCount === 0) {
    return { risk: 'clean', reason: 'no known injection signature', flaggedCount };
  }

  const leading = rawOutput.slice(0, LEADING_CHARS);
  // إعادة الفحص على البداية وحدها: بصمة في المقدّمة تعليمية، في الذيل توثيقية.
  const leadingHit = flaggedPatterns.some((p) => {
    // البصمات تأتي كوسوم ثابتة من `toolGuard`؛ نقارن نصّها داخل المقدّمة.
    const probe = p.replace(/-/g, ' ');
    return leading.toLowerCase().includes(probe.toLowerCase());
  });

  if (flaggedCount >= HOSTILE_MIN_SIGNALS || leadingHit) {
    return {
      risk: 'hostile',
      reason: leadingHit
        ? 'injection signature appears at the start of the content'
        : `${flaggedCount} independent injection signatures`,
      flaggedCount,
    };
  }

  return {
    risk: 'suspicious',
    reason: 'single injection signature outside the leading block — likely documentation',
    flaggedCount,
  };
}

// ---------------------------------------------------------------------------
// 3) الكتابة على حالة قديمة
// ---------------------------------------------------------------------------

/**
 * بصمة «لم يُعلَن الأساس». قيمة حتمية واحدة يعرفها الطرفان، كي يُفرَّق بين
 * «النموذج أعلن بصمة خاطئة» و«النموذج لم يُعلن شيئًا».
 */
export const UNVERIFIED_BASIS = 'unverified-basis';

export interface ReadRecord {
  path: string;
  /** بصمة المحتوى لحظة القراءة (أي سلسلة حتمية — لا تُفسَّر هنا). */
  snapshot: string;
}

export interface WriteRecord {
  path: string;
  /** بصمة المحتوى لحظة الكتابة (المصدر الذي بُني عليه المحتوى الجديد). */
  basedOn: string;
}

export interface StaleWriteRisk {
  path: string;
  reason: string;
  /**
   * `changed` = البصمة أُعلنت وخالفت آخر قراءة (قديم مؤكَّد بإعلان النموذج).
   * `unverified-basis` = لا إعلان بصمة؛ الحارس لا يستطيع التمييز فَيُنذر
   * تحفّظًا. الفصل بينهما هو الفرق بين إنذار دقيق وإنذار عريض.
   */
  kind?: 'changed' | 'unverified-basis';
}

/**
 * يرصد الكتابة على حالة تغيّرت بعد قراءتها — داخل دورة واحدة.
 *
 * لا ينظر إلى القرص: يستقبل ما رآه النموذج (`reads`) وما بنى عليه كتابته
 * (`writes`). الفرق بينهما هو الفرق بين «قرأت» و«قرأت ثم تغيّر».
 */
export function detectStaleWrites(
  reads: readonly ReadRecord[],
  writes: readonly WriteRecord[]
): StaleWriteRisk[] {
  const latestRead = new Map<string, string>();
  for (const r of reads) latestRead.set(r.path, r.snapshot);

  const risks: StaleWriteRisk[] = [];
  for (const w of writes) {
    const seen = latestRead.get(w.path);
    if (!seen) {
      // كتابة بلا قراءة سابقة: مسموح (ملف جديد) — لا نُصدر إنذارًا كاذبًا.
      continue;
    }
    if (seen !== w.basedOn) {
      // البصمة الغائبة تُعلَن كسبب مختلف: «لم تُعلن» ليست «تغيّرت».
      const unverified = w.basedOn === UNVERIFIED_BASIS;
      risks.push({
        path: w.path,
        reason: unverified
          ? 'the write did not declare which content it was built on — basis unverified'
          : 'file changed after it was read — the write is based on a stale snapshot',
        kind: unverified ? 'unverified-basis' : 'changed',
      });
    }
  }
  return risks;
}

// ---------------------------------------------------------------------------
// 4) انحراف الخطة عن التنفيذ
// ---------------------------------------------------------------------------

export interface PlanDrift {
  /** خطوات أُعلنت في الخطة ولم تُنفَّذ. */
  skipped: string[];
  /** خطوات نُفّذت بلا إعلان مسبق في الخطة. */
  undeclared: string[];
  /** ترتيب التنفيذ خالف ترتيب الإعلان. */
  reordered: boolean;
  /** هل الانحراف جوهري؟ (أي عنصر في القوائم أو إعادة ترتيب) */
  diverged: boolean;
}

/**
 * يقارن ما أعلنه النموذج (`planned` = معرّفات بالترتيب) بما نفّذه فعلًا
 * (`executed` = معرّفات بالترتيب).
 *
 * **لا يقارن المعاملات**: النموذج قد يُعدّل معاملًا بعد فشل تصحيح، وهذا مسار
 * مشروع. المقارنة على **الشكل** (أيّها، وبأي ترتيب) لا على القيمة.
 */
export function comparePlanToActual(
  planned: readonly string[],
  executed: readonly string[]
): PlanDrift {
  const plannedSet = new Set(planned);
  const executedSet = new Set(executed);

  const skipped = planned.filter((id) => !executedSet.has(id));
  const undeclared = executed.filter((id) => !plannedSet.has(id));
  const commonPlanned = planned.filter((id) => executedSet.has(id));
  const commonExecuted = executed.filter((id) => plannedSet.has(id));
  const reordered = commonPlanned.some((id, i) => commonExecuted[i] !== id);

  return {
    skipped,
    undeclared,
    reordered,
    diverged: skipped.length > 0 || undeclared.length > 0 || reordered,
  };
}

/** سطر واحد للعرض في أثر التنفيذ — صياغة واحدة في مكان واحد. */
export function describeDrift(drift: PlanDrift): string | null {
  if (!drift.diverged) return null;
  const parts: string[] = [];
  if (drift.skipped.length) parts.push(`skipped: ${drift.skipped.join(', ')}`);
  if (drift.undeclared.length) parts.push(`undeclared: ${drift.undeclared.join(', ')}`);
  if (drift.reordered) parts.push('execution order differs from the plan');
  return parts.join(' · ');
}
