/**
 * Execution Proof — حزمة إثبات تنفيذي ملزمة لكل مهمة مكتملة (الميزة 46،
 * «Proof-Carrying Execution» — طبقة خاملة صرفة).
 *
 * المشكلة التي يسدّها: «الوكيل قال إنه نجح» ليس دليلًا. حزمة الإثبات تلزم كل
 * مهمة بالإفصاح عن: الهدف الأصلي، خطة التنفيذ، الأدوات المستخدمة ونتائجها،
 * ولكل شرط قبول أدلته المرتبطة — فيراجعها مستخدم آخر دون أن يثق بكلمة الوكيل.
 *
 * ما يفعله هذا الملف:
 * 1. `ExecutionProof`: سجل المهمة — الهدف + خطوات الخطة + مراجع نتائج الأدوات
 *    + ربط كل شرط قبول بأدلته + المخاطر المتبقية + علم «نتيجة غير معلومة».
 * 2. `validateExecutionProof`: حكم **PASS / REVIEW / FAIL**:
 *    - `unknownOutcome: true` ⇒ FAIL أبدي — «لا أعرف» لا تُعتبر نجاحًا أبدًا.
 *    - شرط قبول بلا أي دليل ⇒ FAIL (غياب الخريطة يرفض المهمة، لا يؤجلها).
 *    - أي دليل يحوي سرًا محتملًا ⇒ FAIL (لا تنقية بل رفض).
 *    - كل الشروط مثبتة بالأدلة ولا مخاطر متبقية ⇒ PASS.
 *    - غير ذلك ⇒ REVIEW — يُعرض للمالك، لا يُمنع ولا يُمرَّر صامتًا.
 * 3. `explainProofVerdict`: نص حكم حتمي للسجل — بلا نموذج لغوي.
 *
 * 4. `buildShadowProof`: تكامل «ظل» من أثر تشغيل حقيقي — يولّد PASS/REVIEW/FAIL
 *    ودرجات اليقين دون أن يمنع التنفيذ أو يغيّر الحالة أو يرمي. الهدف يُنقل
 *    كبصمة فقط — لا يعبر أي PII إلى حمولة الرد.
 *
 * الحدود: لا ينفّذ شيئًا، لا يقرأ العالم الخارجي، لا يخزّن، لا يرسل. صحة الحزمة
 * **تركيبي**: يربط الشروط بالأدلة المعلنة، لكنه لا يتأكد أن الأدلة المعلنة
 * صادقة — هذا اختصاص `verify_real` وCI وبوابة المالك. طبقة الظل تُستدعى من
 * حلقة الوكيل فقط (لا من أي مسار سابق)، وأي فشل فيها يُلتقط ولا يُسقط الدورة.
 */

import { SECRET_PATTERNS } from '@/lib/intentContract';
import {
  classifyClaim,
  mayAssertAsFact,
  worstOf,
  type UncertaintyTag,
} from '@/lib/uncertainty';

export type ProofCriterionStatus = 'pass' | 'fail' | 'not-verified';

export interface ProofAcceptanceLink {
  criterionId: string;
  /** مراجع ≤ 50 — ملف/أمر/نتيجة أداة/اختبار. */
  evidenceRefs: string[];
  status: ProofCriterionStatus;
}

export interface ExecutionProof {
  taskId: string;
  goal: string;
  planSteps: number;
  toolResultsRefs: string[];
  acceptanceLinks: ProofAcceptanceLink[];
  residualRisks: string[];
  /** «لا أعرف النتيجة» — علم الحياد الصريح. يُفشل المهمة أبديًا إن رُفع. */
  unknownOutcome: boolean;
}

export type ProofVerdict = 'PASS' | 'REVIEW' | 'FAIL';

export interface ExecutionProofValidation {
  ok: boolean;
  verdict: ProofVerdict;
  issues: string[];
}

const MAX_REFS = 50;
const TASK_ID_PATTERN = /^[A-Za-z0-9_.:-]{3,128}$/;

function hasSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text));
}

function scanRefs(refs: unknown, where: string): string[] {
  const issues: string[] = [];
  if (refs === undefined || refs === null) return issues;
  if (!Array.isArray(refs)) {
    issues.push(`${where}-refs-not-array`);
    return issues;
  }
  refs.forEach((ref, index) => {
    if (typeof ref !== 'string' || !ref.trim()) {
      issues.push(`${where}-ref-${index + 1}-empty`);
    } else if (hasSecret(ref)) {
      issues.push(`${where}-ref-${index + 1}-contains-secret`);
    }
  });
  return issues;
}

export function validateExecutionProof(proof: unknown): ExecutionProofValidation {
  const issues: string[] = [];

  if (typeof proof !== 'object' || proof === null) {
    return { ok: false, verdict: 'FAIL', issues: ['proof-not-an-object'] };
  }
  const source = proof as Partial<ExecutionProof>;

  const taskId = typeof source.taskId === 'string' ? source.taskId.trim() : '';
  if (!TASK_ID_PATTERN.test(taskId)) issues.push('task-id-malformed');

  const goal = typeof source.goal === 'string' ? source.goal.trim() : '';
  if (goal.length < 8) issues.push('goal-too-short');
  if (hasSecret(goal)) issues.push('goal-contains-secret');

  const planSteps = source.planSteps;
  if (typeof planSteps !== 'number' || !Number.isInteger(planSteps) || planSteps < 1) {
    issues.push('plan-steps-must-be-positive-integer');
  }

  // «لا أعرف» علم صريح: يرفض الحزمة مهما كانت بقية الحقول جيدة.
  if (source.unknownOutcome === true) {
    issues.push('unknown-outcome');
  }

  const toolRefIssues = scanRefs(source.toolResultsRefs, 'tool-results');
  issues.push(...toolRefIssues);
  if (Array.isArray(source.toolResultsRefs) && source.toolResultsRefs.length > MAX_REFS) {
    issues.push('tool-results-too-many');
  }

  const links = Array.isArray(source.acceptanceLinks) ? source.acceptanceLinks : null;
  if (links === null) {
    issues.push('acceptance-links-required');
  } else if (links.length === 0) {
    issues.push('acceptance-links-empty');
  } else {
    links.forEach((link, index) => {
      const criterionId =
        typeof (link as ProofAcceptanceLink)?.criterionId === 'string'
          ? (link as ProofAcceptanceLink).criterionId.trim()
          : '';
      if (!criterionId) issues.push(`criterion-${index + 1}-id-missing`);
      if (hasSecret(criterionId)) issues.push(`criterion-${index + 1}-id-contains-secret`);
      const refs = (link as ProofAcceptanceLink)?.evidenceRefs;
      if (!Array.isArray(refs) || refs.length === 0) {
        issues.push(`criterion-${index + 1}-evidence-missing`);
      } else {
        issues.push(...scanRefs(refs, `criterion-${index + 1}`));
        if (refs.length > MAX_REFS) issues.push(`criterion-${index + 1}-too-many-refs`);
      }
      const status = (link as ProofAcceptanceLink)?.status;
      if (status !== 'pass' && status !== 'fail' && status !== 'not-verified') {
        issues.push(`criterion-${index + 1}-status-invalid`);
      }
    });
  }

  const risks = source.residualRisks;
  if (risks !== undefined) {
    if (!Array.isArray(risks)) {
      issues.push('residual-risks-not-array');
    } else {
      risks.forEach((risk, index) => {
        if (typeof risk !== 'string' || !risk.trim()) {
          issues.push(`residual-risk-${index + 1}-empty`);
        } else if (hasSecret(risk)) issues.push(`residual-risk-${index + 1}-contains-secret`);
      });
    }
  }

  // الحكم: ليس aggregation متساهل — الرفض القاسي أولًا.
  if (
    issues.includes('unknown-outcome') ||
    issues.includes('task-id-malformed') ||
    issues.some((issue) => issue.includes('contains-secret') || issue.includes('evidence-missing'))
  ) {
    return { ok: false, verdict: 'FAIL', issues };
  }
  if (issues.length > 0) {
    return { ok: false, verdict: 'REVIEW', issues };
  }

  const allPass = (links ?? []).every((link) => (link as ProofAcceptanceLink).status === 'pass');
  const hasResidualRisks = (source.residualRisks?.length ?? 0) > 0;

  if (allPass && !hasResidualRisks) {
    return { ok: true, verdict: 'PASS', issues: [] };
  }
  return { ok: true, verdict: 'REVIEW', issues: [] };
}

/** نص حكم حتمي — للسجل والتدقيق، لا نموذجًا لغويًا. */
export function explainProofVerdict(validation: ExecutionProofValidation): string {
  const { verdict, issues } = validation;
  if (verdict === 'PASS') {
    return 'PASS — كل شرط قبول مرتبط بأدلة ولا مخاطر متبقية؛ تُعتمد المهمة.';
  }
  if (verdict === 'FAIL') {
    return `FAIL — شروط رفض قاسية: ${issues.join('، ')}`;
  }
  return `REVIEW — لا PASS ولا FAIL: ${issues.length ? issues.join('، ') : 'تحتاج مراجعة مالك (مخاطر متبقية أو حالة غير مثبتة)'}`;
}

// ---------------------------------------------------------------------------
// التكامل في وضع الظل — بناء حزمة إثبات من أثر تشغيل حقيقي (لا تنفذ شيئًا)
// ---------------------------------------------------------------------------

export interface ShadowProofStep {
  /** اسم الأداة كما سُجّل — مرجع، ليس مخرَجًا. */
  tool: string;
  state?: 'ok' | 'repaired' | 'failed';
  durationMs?: number;
}

export interface ShadowProofFlag {
  tool: string;
  risk: string;
}

export interface ShadowProofInput {
  /** معرف التتبع — يصبح taskId في الحزمة. */
  taskId: string;
  /** بصمة الهدف (لا النص الخام أبدًا) — كي لا يعبر أي PII إلى حمولة الرد. */
  goalFingerprint: string;
  /** سجل المحاولات كما سُجّلت، بلا مخرجات. */
  steps: ShadowProofStep[];
  /** سبب التوقف القسری — `null` حين أنهى النموذج بإرادته «final». */
  stopReason: string | null;
  injectedFlags?: ShadowProofFlag[];
  staleRisks?: { path: string }[];
  planShadowChecks?: number;
  planDriftObserved?: boolean;
}

export type ShadowExecutionStatus =
  /** أنهى النموذج بـ«final» طوعيًا — المهمة مكتملة تنفيذيًا. */
  | 'completed'
  /** استُنفد سقف الخطوات/الزمن والإجابة أُجبرت. */
  | 'truncated'
  /** أُوقف مبكرًا وبشكل مقصود بفعل كاشف الحلقات (تكرار/تذبذب). */
  | 'stopped-early'
  /** تعذر التصنيف (بيانات ناقصة أو مسار بناء فشل). */
  | 'unknown';

export interface ShadowProofReport {
  /** صريح دائمًا في المرحلة الأولى — لا إنفاذ، لا تغيير حالة. */
  shadow: true;
  traceId: string;
  /**
   * «هل اكتملت المهمة؟» من أثر التشغيل وحده — مستقل تمامًا عن `verdict`.
   * مهمة قد تكون `completed` بينما `verdict = REVIEW` (لا أدلة كافية للاعتماد)؛
   * الفصل بينهما هو قرار المالك 2026-12-09: لا خلط بين نجاح التنفيذ ونجاح الإثبات.
   */
  executionStatus: ShadowExecutionStatus;
  verdict: ProofVerdict;
  issues: string[];
  /** «لا نعرف النتيجة» — `true` عند أي توقف قسري. */
  unknownOutcome: boolean;
  /** مراجع فقط — الأدلة لا تُنسخ هنا. */
  evidenceRefs: string[];
  residualRisks: string[];
  uncertainty: { worst: UncertaintyTag; mayAssertAsFact: boolean };
  goalFingerprint: string;
}

/**
 * يبني حزمة إثبات «ظلًا» من أثر التشغيل:
 * - **لا يمنع، لا يغيّر الحالة، لا يرمي** — المستدعي يحيط بها بمحاولة/التقاط.
 * - الهدف يُنقل كبصمة فقط؛ حمولة الرد لا تحمل النص الخام أبدًا.
 * - `unknownOutcome = stopReason !== null` (توقف قسري): النتيجة غير معروفة ⇒ FAIL حتمي.
 * - بلا توقف قسري ⇒ REVIEW دائمًا في المرحلة الأولى — نجاح أداة ≠ نجاح مهمة،
 *   وPASS محجوز لمعايير قبول مثبتة بالأدلة (المرحلة الثانية بعد جمع القياس).
 */
export function buildShadowProof(input: ShadowProofInput): ShadowProofReport {
  const steps = Array.isArray(input.steps) ? input.steps.slice(0, MAX_REFS) : [];
  const taskId = (input.taskId || '').trim();
  const goalFingerprint = (input.goalFingerprint || '').trim();

  // مراجع خطوة — أدوات وحالات وزمن فقط؛ لا وسائط ولا مخرجات.
  const evidenceRefs =
    steps.length > 0
      ? steps.map(
          (step, index) =>
            `loop:${index + 1}/${String(step.tool || 'unknown').slice(0, 40)}/${step.state ?? 'unknown'}`
        )
      : [`trace:${taskId || 'unknown'}`];

  const residualRisks: string[] = [];
  if (input.stopReason) residualRisks.push(`truncated-execution:${input.stopReason}`);
  for (const flag of input.injectedFlags ?? []) {
    residualRisks.push(`injection-flag:${String(flag.tool).slice(0, 40)}/${flag.risk}`);
  }
  for (const stale of input.staleRisks ?? []) {
    residualRisks.push(`stale-state-write:${String(stale.path).slice(0, 120)}`);
  }
  if (input.planShadowChecks && input.planShadowChecks > 0) {
    residualRisks.push(`plan-shadow-observations:${input.planShadowChecks}`);
  }
  if (input.planDriftObserved) residualRisks.push('plan-drift-observed');

  const unknownOutcome = input.stopReason !== null;
  const executionStatus: ShadowExecutionStatus = !input.stopReason
    ? 'completed'
    : input.stopReason === 'loop-detected' || input.stopReason === 'loop-oscillation'
      ? 'stopped-early'
      : input.stopReason === 'loop-step-cap' || input.stopReason === 'loop-budget-exceeded'
        ? 'truncated'
        : 'unknown';

  // تُمرَّر الحزمة عبر نفس بوابات التحقق — لا مسار جانبي يهرب من الرفض.
  const draft: ExecutionProof = {
    taskId,
    goal: `shadow:${goalFingerprint || 'unfingerprinted'}`,
    planSteps: Math.max(1, steps.length),
    toolResultsRefs: evidenceRefs,
    acceptanceLinks: [
      {
        criterionId: 'run-completed-normally',
        evidenceRefs,
        // لا أداة واحدة تُرفع إلى «pass» — هذا بالضبط وهم النجاح المثبت.
        status: 'not-verified',
      },
    ],
    residualRisks,
    unknownOutcome,
  };
  const validation = validateExecutionProof(draft);

  // درجات اليقين: أثر التشغيل من نموذج ⇒ استنتاج لا قياس — إلا عند هدف لا يمكن
  // قياسه أصلًا (لا خطوات). أي بصمة حقن ⇒ يحتاج إنسان.
  const tags: UncertaintyTag[] =
    steps.length > 0
      ? steps.map(() => classifyClaim({ sourceType: 'model-output', ageDays: 0 }))
      : ['unavailable'];
  if ((input.injectedFlags ?? []).length > 0) tags.push('needs_human');

  return {
    shadow: true,
    traceId: taskId,
    executionStatus,
    verdict: validation.verdict,
    issues: validation.issues,
    unknownOutcome,
    evidenceRefs,
    residualRisks,
    uncertainty: { worst: worstOf(tags), mayAssertAsFact: mayAssertAsFact(tags) },
    goalFingerprint,
  };
}
