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
 * 2. `validateExecutionProof`: حكم **PASS / REVIEW / INCOMPLETE / FAIL**:
 *    - `unknownOutcome: true` ⇒ INCOMPLETE — «لا أعرف» لا تُعتبر نجاحًا أبدًا.
 *    - شرط قبول بلا أي دليل ⇒ INCOMPLETE؛ لا يُعامل كحكم سلبي أو نجاح.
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

export type ExecutionStatus = 'completed' | 'failed' | 'interrupted' | 'blocked' | 'unknown';
export type ProofVerdict = 'PASS' | 'REVIEW' | 'INCOMPLETE' | 'FAIL';
export const EXECUTION_REASON_CODES = [
  'budget-approval-required',
  'wall-clock-timeout',
  'user-cancelled',
  'loop-detected',
  'step-cap-reached',
  'policy-scope-denied',
  'approval-required',
  'provider-timeout',
  'retry-exhausted',
  'evidence-missing',
  'evidence-stale',
  'evidence-tampered',
  'claimed-test-without-record',
  'outcome-unobservable',
] as const;
export type ExecutionReasonCode = (typeof EXECUTION_REASON_CODES)[number];

export interface ExecutionContract {
  schemaVersion: 1;
  executionStatus: ExecutionStatus;
  proofVerdict: ProofVerdict;
  reasonCode?: ExecutionReasonCode;
}

export interface ExecutionContractValidation {
  valid: boolean;
  issues: string[];
  value?: ExecutionContract;
}

const EXECUTION_STATUSES: readonly ExecutionStatus[] = [
  'completed', 'failed', 'interrupted', 'blocked', 'unknown',
];
const PROOF_VERDICTS: readonly ProofVerdict[] = ['PASS', 'REVIEW', 'INCOMPLETE', 'FAIL'];
const REASON_STATUS: Partial<Record<ExecutionReasonCode, ExecutionStatus>> = {
  'budget-approval-required': 'interrupted',
  'wall-clock-timeout': 'interrupted',
  'user-cancelled': 'interrupted',
  'loop-detected': 'interrupted',
  'step-cap-reached': 'interrupted',
  'provider-timeout': 'interrupted',
  'policy-scope-denied': 'blocked',
  'approval-required': 'blocked',
  'retry-exhausted': 'failed',
  'outcome-unobservable': 'unknown',
};

export function isExecutionStatus(value: unknown): value is ExecutionStatus {
  return typeof value === 'string' && EXECUTION_STATUSES.includes(value as ExecutionStatus);
}

export function isProofVerdict(value: unknown): value is ProofVerdict {
  return typeof value === 'string' && PROOF_VERDICTS.includes(value as ProofVerdict);
}

export function isExecutionReasonCode(value: unknown): value is ExecutionReasonCode {
  return typeof value === 'string' && (EXECUTION_REASON_CODES as readonly string[]).includes(value);
}

/** Strict, no-coercion validation at the Core Contract boundary. */
export function validateExecutionContract(input: unknown): ExecutionContractValidation {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { valid: false, issues: ['contract-not-an-object'] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];
  const allowedKeys = new Set(['schemaVersion', 'executionStatus', 'proofVerdict', 'reasonCode']);
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) issues.push(`contract-field-unknown:${key}`);
  }
  if (record.schemaVersion !== 1) issues.push('schema-version-invalid');
  if (!isExecutionStatus(record.executionStatus)) issues.push('execution-status-invalid');
  if (!isProofVerdict(record.proofVerdict)) issues.push('proof-verdict-invalid');
  if (record.reasonCode !== undefined && !isExecutionReasonCode(record.reasonCode)) {
    issues.push('reason-code-invalid');
  }

  if (isExecutionStatus(record.executionStatus) && isProofVerdict(record.proofVerdict)) {
    if (record.proofVerdict === 'PASS' && record.executionStatus !== 'completed') {
      issues.push('pass-requires-completed-execution');
    }
    if (record.proofVerdict === 'REVIEW' && record.executionStatus !== 'completed') {
      issues.push('review-requires-completed-execution');
    }
    if (isExecutionReasonCode(record.reasonCode)) {
      const requiredStatus = REASON_STATUS[record.reasonCode];
      if (requiredStatus && record.executionStatus !== requiredStatus) {
        issues.push(`reason-status-mismatch:${record.reasonCode}`);
      }
    }
  }

  if (issues.length) return { valid: false, issues };
  const value: ExecutionContract = {
    schemaVersion: 1,
    executionStatus: record.executionStatus as ExecutionStatus,
    proofVerdict: record.proofVerdict as ProofVerdict,
    ...(record.reasonCode === undefined ? {} : { reasonCode: record.reasonCode as ExecutionReasonCode }),
  };
  return { valid: true, issues: [], value };
}

export interface ExecutionProofValidation {
  ok: boolean;
  proofVerdict: ProofVerdict;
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
    return { ok: false, proofVerdict: 'FAIL', issues: ['proof-not-an-object'] };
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
      } else if (status === 'fail') {
        issues.push(`criterion-${index + 1}-status-fail`);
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
    issues.includes('task-id-malformed') ||
    issues.some((issue) => issue.includes('contains-secret')) ||
    issues.some((issue) => issue.includes('criterion-') && issue.includes('-status-fail'))
  ) {
    return { ok: false, proofVerdict: 'FAIL', issues };
  }
  if (
    issues.includes('unknown-outcome') ||
    issues.includes('acceptance-links-required') ||
    issues.includes('acceptance-links-empty') ||
    issues.some((issue) => issue.includes('evidence-missing'))
  ) {
    return { ok: false, proofVerdict: 'INCOMPLETE', issues };
  }
  if (issues.length > 0) {
    return { ok: false, proofVerdict: 'FAIL', issues };
  }

  const allPass = (links ?? []).every((link) => (link as ProofAcceptanceLink).status === 'pass');
  const hasResidualRisks = (source.residualRisks?.length ?? 0) > 0;

  if (allPass && !hasResidualRisks) {
    return { ok: true, proofVerdict: 'PASS', issues: [] };
  }
  return { ok: true, proofVerdict: 'REVIEW', issues: [] };
}

/** نص حكم حتمي — للسجل والتدقيق، لا نموذجًا لغويًا. */
export function explainProofVerdict(validation: ExecutionProofValidation): string {
  const { proofVerdict, issues } = validation;
  if (proofVerdict === 'PASS') {
    return 'PASS — كل شرط قبول مرتبط بأدلة ولا مخاطر متبقية؛ تُعتمد المهمة.';
  }
  if (proofVerdict === 'FAIL') {
    return `FAIL — شروط رفض قاسية: ${issues.join('، ')}`;
  }
  if (proofVerdict === 'INCOMPLETE') return `INCOMPLETE — الأدلة أو التنفيذ غير مكتملين: ${issues.join('، ')}`;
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

export type ShadowExecutionStatus = ExecutionStatus;

export interface ShadowProofReport extends ExecutionContract {
  /** صريح دائمًا في المرحلة الأولى — لا إنفاذ، لا تغيير حالة. */
  shadow: true;
  traceId: string;
  /**
   * «هل اكتملت المهمة؟» من أثر التشغيل وحده — مستقل تمامًا عن الحكم.
   * قد تكون completed مع REVIEW؛ لا خلط بين نجاح التنفيذ ونجاح الإثبات.
   */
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
 * - `unknownOutcome = stopReason !== null` (توقف قسري): الحكم INCOMPLETE، لا FAIL تلقائيًا.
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
    : input.stopReason === 'loop-detected' || input.stopReason === 'loop-oscillation' ||
        input.stopReason === 'loop-step-cap' || input.stopReason === 'loop-budget-exceeded'
      ? 'interrupted'
      : 'unknown';
  const reasonCode: ExecutionReasonCode | undefined = !input.stopReason
    ? undefined
    : input.stopReason === 'loop-detected' || input.stopReason === 'loop-oscillation'
      ? 'loop-detected'
      : input.stopReason === 'loop-step-cap' || input.stopReason === 'loop-budget-exceeded'
        ? 'step-cap-reached'
        : 'outcome-unobservable';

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
    schemaVersion: 1,
    shadow: true,
    traceId: taskId,
    executionStatus,
    proofVerdict: validation.proofVerdict,
    ...(reasonCode ? { reasonCode } : {}),
    issues: validation.issues,
    unknownOutcome,
    evidenceRefs,
    residualRisks,
    uncertainty: { worst: worstOf(tags), mayAssertAsFact: mayAssertAsFact(tags) },
    goalFingerprint,
  };
}
