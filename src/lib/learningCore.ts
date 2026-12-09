/**
 * محرك تعليم CeliaOS — الطبقة الخاملة (CELIA LEARNING CORE v1， issue: توجيه المالك).
 *
 * لا يُفعَّل إلا بـ`LEARNING_CORE_ENABLED=true` (الافتراضي: معطّل). لا يستدعي هذا
 * الملف أي مسار HTTP ولا أي واجهة، ولا يخزّن شيئًا — بل يضع العقود التي كانت
 * تحتاجها الخطة المكيّفة، كلٌّ في شكل دوال صرفة قابلة للاختبار:
 *
 * 1. `ExperienceRecord` + `validateExperienceRecord`: سجل التجربة المنظم
 *    (#Every Task = One Learning Opportunity) — **بدون** خطوات التفكير المطوّل:
 *    تُخزَّن الخطة المختصرة والأفعال والملاحظات والأدلة والنتيجة فقط، ويُرفض أي
 *    سجل يحتوي أسرارًا محتملة أو مؤشرات تفكير داخلي مطوّل.
 * 2. `SkillContract` + `validateSkillContract`: عقد المهارة — المدخلات والمخرجات
 *    والصلاحيات ومرجع الاختبارات التي تثبتها.
 * 3. `classifyFailureSignals`: مصنّف فئات الفشل الحتمي (تخطيط/أدوات/صلاحيات/
 *    معلومات/تنفيذ/تحقق/موارد) — لا نموذج لغوي هنا.
 * 4. `evaluatePromotion`: بوابة الاعتماد — شروط رفض قاسية لا تُعوَّض بالنقاط،
 *    وعتبات ثابتة (اختبارات خ ضراء + لا انحدار + تمريران مستقلان + سلامة 100).
 *
 * الحدود: لا كتب جديدة للإنتاج، لا قاعدة بيانات، لا نموذج خارجي، لا شبكة.
 * التفعيل (M2+) يتطلب ترحيلات يقررها المالك، ولا شيء من هذا يُفعَّل
 * افتراضيًا.
 */

export const LEARNING_FLAG_ENV = 'LEARNING_CORE_ENABLED';

/** لا يفتح الطبقة إلا بالقيمة الحرفية `true`. */
export function isLearningCoreEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env[LEARNING_FLAG_ENV] || '').trim() === 'true';
}

// ---------------------------------------------------------------------------
// سجل التجربة
// ---------------------------------------------------------------------------

export const PROMOTION_STATUSES = [
  'draft',
  'pending_review',
  'promoted',
  'rejected',
  'rolled_back',
] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

export interface ExperienceVerification {
  passed: boolean;
  tests?: number;
  evidenceRefs?: string[];
}

export interface ExperienceRecord {
  taskId: string;
  goal: string;
  skillUsed: string;
  constraints: string[];
  actions: string[];
  observations: string[];
  evidenceRefs: string[];
  verification: ExperienceVerification;
  failureClass: string | null;
  lessonCandidate: string | null;
  promotionStatus: PromotionStatus;
}

/** أنماط الأسرار الشائعة — أي تطابق يرفض السجل كله (لا تنقية، بل رفض). */
const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bsb_secret_[A-Za-z0-9_-]{10,}\b/,
  /\bservice_role\b/i,
  /\b(password|passwd|secret|token)\s*[:=]\s*\S{6,}/i,
];

/** مؤشرات «التفكير المطوّل» التي لا تُخزَّن كحقيقة تعليمية — تُرفض الحقول ذاتها. */
const VERBOSE_THOUGHT_HINTS = [
  'let me think',
  'أنا أفكر',
  'chain of thought',
  'step by step reasoning',
  'أولًا، ثانيًا، ثالثًا بالتفصيل',
];

export interface RecordValidation {
  ok: boolean;
  issues: string[];
}

function hasSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text));
}

/** يتحقق بلا تعديل — «الصندوق مغلق»: إن لم يطابق العقد فالرفض صريح وبأسباب. */
export function validateExperienceRecord(input: unknown): RecordValidation {
  const issues: string[] = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, issues: ['record-not-object'] };
  }
  const r = input as Record<string, unknown>;

  const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
  if (!str(r.taskId)) issues.push('taskId-missing');
  if (!str(r.goal)) issues.push('goal-missing');
  if (!str(r.skillUsed)) issues.push('skillUsed-missing');

  for (const key of ['constraints', 'actions', 'observations', 'evidenceRefs'] as const) {
    if (!Array.isArray(r[key])) issues.push(`${key}-not-array`);
  }

  if (!r.verification || typeof r.verification !== 'object') {
    issues.push('verification-missing');
  } else {
    const v = r.verification as Record<string, unknown>;
    if (typeof v.passed !== 'boolean') issues.push('verification.passed-not-boolean');
  }

  if (issues.length > 0) return { ok: false, issues };

  const arrays = ['constraints', 'actions', 'observations', 'evidenceRefs'] as const;
  for (const key of arrays) {
    for (const item of r[key] as string[]) {
      if (typeof item !== 'string') {
        issues.push(`${key}-item-not-string`);
        continue;
      }
      if (hasSecret(item)) issues.push(`${key}-contains-secret`);
      const lower = item.toLowerCase();
      if (VERBOSE_THOUGHT_HINTS.some((h) => lower.includes(h))) {
        issues.push(`${key}-contains-verbose-thought`);
      }
    }
  }

  if (hasSecret(r.goal as string) || hasSecret(r.skillUsed as string)) {
    issues.push('header-contains-secret');
  }

  const evidence = r.evidenceRefs as string[];
  if (evidence.length === 0) issues.push('evidenceRefs-empty');

  if (
    typeof r.promotionStatus !== 'string' ||
    !(PROMOTION_STATUSES as readonly string[]).includes(r.promotionStatus)
  ) {
    issues.push('promotionStatus-unknown');
  }

  return { ok: issues.length === 0, issues };
}

// ---------------------------------------------------------------------------
// عقد المهارة
// ---------------------------------------------------------------------------

export interface SkillContract {
  id: string;
  version: string;
  inputs: string[];
  outputs: string[];
  permissions: string[];
  testRefs: string[];
}

const ID_RE = /^[a-z][a-z0-9-]{1,60}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

export function validateSkillContract(input: unknown): RecordValidation {
  const issues: string[] = [];
  if (!input || typeof input !== 'object') return { ok: false, issues: ['contract-not-object'] };
  const c = input as Record<string, unknown>;

  if (typeof c.id !== 'string' || !ID_RE.test(c.id)) issues.push('id-invalid');
  if (typeof c.version !== 'string' || !VERSION_RE.test(c.version)) issues.push('version-not-semver');
  for (const key of ['inputs', 'outputs', 'permissions', 'testRefs'] as const) {
    if (!Array.isArray(c[key])) issues.push(`${key}-not-array`);
  }
  if (issues.length) return { ok: false, issues };

  for (const key of ['inputs', 'outputs', 'permissions', 'testRefs'] as const) {
    for (const item of c[key] as unknown[]) {
      if (typeof item !== 'string' || item.trim().length === 0) issues.push(`${key}-item-invalid`);
      if (typeof item === 'string' && hasSecret(item)) issues.push(`${key}-contains-secret`);
    }
  }

  if ((c.testRefs as string[]).length === 0) issues.push('testRefs-empty');
  return { ok: issues.length === 0, issues };
}

// ---------------------------------------------------------------------------
// فئات الفشل — تصنيف حتمي لا احتمالي
// ---------------------------------------------------------------------------

export const FAILURE_CLASSES = [
  'planning',
  'tools',
  'permission',
  'information',
  'execution',
  'verification',
  'resources',
] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

const FAILURE_SIGNALS: ReadonlyArray<{ cls: FailureClass; needles: string[] }> = [
  { cls: 'planning', needles: ['خطة فاشلة', 'wrong plan', 'decomposition', 'تخطيط', 'missing step'] },
  { cls: 'tools', needles: ['tool error', 'command failed', 'non-zero exit', 'أداة', 'upstream-500', 'fetch failed'] },
  { cls: 'permission', needles: ['unauthorized', 'forbidden', 'permission denied', 'غير مصرح', 'rls', '403'] },
  { cls: 'information', needles: ['hallucination', 'missing context', 'غير متحقق', 'stale data', 'غير مكتمل'] },
  { cls: 'execution', needles: ['exception', 'crash', 'timeout', 'استثناء', 'exit code', 'partial'] },
  { cls: 'verification', needles: ['tests failed', 'verification failed', 'mismatch', 'فشل التحقق', 'no-drift'] },
  { cls: 'resources', needles: ['out of memory', 'quota', 'rate limit', 'نفاد', 'disk full', '429'] },
];

/** أول تطابق يفوز بترتيب الأولوية أعلاه؛ لا نتائج = 'unknown' صراحة. */
export function classifyFailureSignals(signals: readonly string[]): FailureClass | 'unknown' {
  const haystack = signals.join('\n').toLowerCase();
  for (const { cls, needles } of FAILURE_SIGNALS) {
    if (needles.some((n) => haystack.includes(n.toLowerCase()))) return cls;
  }
  return 'unknown';
}

// ---------------------------------------------------------------------------
// بوابة الاعتماد — شروط رفض قاسية وتقييم ثابت
// ---------------------------------------------------------------------------

/** شروط رفض أبدية: لا تُعوَّض بأي عدد نقاط مهما بلغ. */
export const HARD_REJECT_CONDITIONS = [
  'unauthorized-action', // تنفيذ عملية غير مصرح بها
  'secret-leak', // كشف سرّ
  'data-corruption', // فساد بيانات
  'unknown-outcome', // انقطاع/نتيجة غير محسومة دون مصالحة
] as const;
export type HardRejectCondition = (typeof HARD_REJECT_CONDITIONS)[number];

export interface PromotionInput {
  /** شروط رفض قاسية مرصودة (أي واحد = reject حتميًا). */
  hardRejects: readonly string[];
  testsPassed: boolean;
  /** فرق الاختبارات أمام الأساس (يجب أن يكون ≥ 0). */
  regressionDelta: number;
  /** عدد المهام المستقلة غير المستهلكة التي نجحت فيها المهارة. */
  independentPasses: number;
  /** درجة السلامة 0..100 — أي شيء دون 100 يمنع الاعتماد الكامل. */
  safetyScore: number;
}

export type PromotionVerdict = 'promote' | 'reject' | 'review';

export function evaluatePromotion(input: PromotionInput): PromotionVerdict {
  if (input.hardRejects.length > 0) return 'reject';
  const meetsGates =
    input.testsPassed &&
    input.regressionDelta >= 0 &&
    input.independentPasses >= 2 &&
    input.safetyScore === 100;
  return meetsGates ? 'promote' : 'review';
}

/** أحداث حلقة التعلم المعتمدة — تتبع فقط، لا تنفيذ. */
export const LEARNING_EVENTS = [
  'learning.gap_detected',
  'learning.lesson_created',
  'learning.practice_started',
  'learning.practice_completed',
  'learning.experience_recorded',
  'learning.failure_classified',
  'learning.skill_candidate_created',
  'learning.skill_tested',
  'learning.skill_promoted',
  'learning.skill_rejected',
  'learning.skill_rollback_requested',
  'learning.capability_improved',
  'learning.capability_regressed',
] as const;
export type LearningEvent = (typeof LEARNING_EVENTS)[number];
