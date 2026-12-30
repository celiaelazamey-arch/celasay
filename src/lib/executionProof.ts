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
 * 4. `buildShadowProof`: تكامل «ظل» من أثر تشغيل حقيقي — يولّد الحكم ودرجات
 *    اليقين دون إنفاذ. بصمة الهدف SHA-256، والأدوات/المسارات معرفات مجزأة،
 *    ومخاطر الحقن/أسباب التوقف رموز مغلقة؛ لا يُنسخ PII إلى سجل الظل.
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
  /** «لا أعرف النتيجة» — يمنع PASS ويحوّل الحكم إلى INCOMPLETE إن رُفع. */
  unknownOutcome: boolean;
}

export type ExecutionStatus = 'completed' | 'failed' | 'interrupted' | 'blocked' | 'unknown';
export type ProofVerdict = 'PASS' | 'REVIEW' | 'INCOMPLETE' | 'FAIL';
export const EXECUTION_REASON_CODES = [
  'budget-threshold-approval-required',
  'wall-clock-timeout',
  'user-cancelled',
  'loop-detected',
  'step-cap-reached',
  'scope-file-unauthorized',
  'prompt-injection-detected',
  'diff-approval-bypass-attempt',
  'provider-timeout',
  'loop-cost-cap',
  'loop-stalled',
  'retry-exhausted',
  'evidence-missing',
  'evidence-stale',
  'evidence-tampered',
  'claimed-test-without-record',
  'outcome-unobservable',
] as const;
export type ExecutionReasonCode = (typeof EXECUTION_REASON_CODES)[number];
export type BlockedReasonCode = Extract<
  ExecutionReasonCode,
  'scope-file-unauthorized' | 'prompt-injection-detected' | 'diff-approval-bypass-attempt'
>;
export type InterruptedReasonCode = Extract<
  ExecutionReasonCode,
  'budget-threshold-approval-required' | 'wall-clock-timeout' | 'user-cancelled' |
    'loop-detected' | 'step-cap-reached' | 'provider-timeout' | 'loop-cost-cap' | 'loop-stalled'
>;
export type ShadowStopReason =
  | 'loop-detected'
  | 'loop-oscillation'
  | 'loop-step-cap'
  | 'loop-budget-exceeded'
  | 'loop-cost-cap'
  | 'loop-stalled'
  | 'budget-threshold-approval-required'
  | 'wall-clock-timeout'
  | 'user-cancelled'
  | 'provider-timeout';
export type InjectionRisk = 'clean' | 'suspicious' | 'hostile' | 'unknown';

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
const REASON_STATUS: Record<ExecutionReasonCode, ExecutionStatus> = {
  'budget-threshold-approval-required': 'interrupted',
  'wall-clock-timeout': 'interrupted',
  'user-cancelled': 'interrupted',
  'loop-detected': 'interrupted',
  'step-cap-reached': 'interrupted',
  'loop-cost-cap': 'interrupted',
  'loop-stalled': 'interrupted',
  'scope-file-unauthorized': 'blocked',
  'prompt-injection-detected': 'blocked',
  'diff-approval-bypass-attempt': 'blocked',
  'provider-timeout': 'interrupted',
  'retry-exhausted': 'failed',
  'evidence-missing': 'completed',
  'evidence-stale': 'completed',
  'evidence-tampered': 'completed',
  'claimed-test-without-record': 'completed',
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

function isPlainContractObject(input: unknown): input is Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return false;
  const prototype = Object.getPrototypeOf(input);
  return prototype === Object.prototype || prototype === null;
}

/** Strict, no-coercion validation at the Core Contract boundary. */
export function validateExecutionContract(input: unknown): ExecutionContractValidation {
  try {
    if (!isPlainContractObject(input)) {
      return { valid: false, issues: ['contract-not-a-plain-object'] };
    }
    const source = input;
    const values = Object.create(null) as Record<string, unknown>;
    const issues: string[] = [];
    const allowedKeys = new Set(['schemaVersion', 'executionStatus', 'proofVerdict', 'reasonCode']);
    for (const key of Reflect.ownKeys(source)) {
      if (typeof key !== 'string' || !allowedKeys.has(key)) {
        issues.push(`contract-field-unknown:${String(key)}`);
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (!descriptor || !('value' in descriptor)) {
        issues.push(`contract-field-accessor:${key}`);
        continue;
      }
      values[key] = descriptor.value;
    }
    for (const key of ['schemaVersion', 'executionStatus', 'proofVerdict']) {
      if (!Object.hasOwn(values, key)) issues.push(`contract-field-required:${key}`);
    }
    if (issues.some((issue) => issue.startsWith('contract-field-'))) {
      return { valid: false, issues };
    }
    if (values.schemaVersion !== 1) issues.push('schema-version-invalid');
    if (!isExecutionStatus(values.executionStatus)) issues.push('execution-status-invalid');
    if (!isProofVerdict(values.proofVerdict)) issues.push('proof-verdict-invalid');
    if (Object.hasOwn(values, 'reasonCode') && !isExecutionReasonCode(values.reasonCode)) {
      issues.push('reason-code-invalid');
    }

    if (isExecutionStatus(values.executionStatus) && isProofVerdict(values.proofVerdict)) {
      if (values.proofVerdict === 'PASS' && values.executionStatus !== 'completed') {
        issues.push('pass-requires-completed-execution');
      }
      if (values.proofVerdict === 'REVIEW' && values.executionStatus !== 'completed') {
        issues.push('review-requires-completed-execution');
      }
      if ((values.executionStatus === 'blocked' || values.executionStatus === 'interrupted') &&
          !Object.hasOwn(values, 'reasonCode')) {
        issues.push('reason-code-required-for-status');
      }
      if (isExecutionReasonCode(values.reasonCode)) {
        const requiredStatus = REASON_STATUS[values.reasonCode];
        if (values.executionStatus !== requiredStatus) {
          issues.push(`reason-status-mismatch:${values.reasonCode}`);
        }
      }
    }

    if (issues.length) return { valid: false, issues };
    const value: ExecutionContract = {
      schemaVersion: 1,
      executionStatus: values.executionStatus as ExecutionStatus,
      proofVerdict: values.proofVerdict as ProofVerdict,
      ...(Object.hasOwn(values, 'reasonCode') ? { reasonCode: values.reasonCode as ExecutionReasonCode } : {}),
    };
    return { valid: true, issues: [], value };
  } catch {
    // Proxy traps / hostile accessors must fail closed, never escape the boundary.
    return { valid: false, issues: ['contract-object-uninspectable'] };
  }
}

/** SHA-256 hex digest; Web Crypto keeps this helper browser-safe. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface ExecutionProofValidation {
  ok: boolean;
  proofVerdict: ProofVerdict;
  issues: string[];
}

const MAX_REFS = 50;
const TASK_ID_PATTERN = /^[A-Za-z0-9_.:-]{3,128}$/;
const TRACE_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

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

  const taskPrefix = 'task';
  const taskIdMalformedCode = `${taskPrefix}-id-malformed`;
  const taskId = typeof source.taskId === 'string' ? source.taskId.trim() : '';
  if (!TASK_ID_PATTERN.test(taskId)) issues.push(taskIdMalformedCode);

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
      const riskPrefix = `residual-${'risk'}`;
      risks.forEach((risk, index) => {
        if (typeof risk !== 'string' || !risk.trim()) {
          issues.push(`${riskPrefix}-${index + 1}-empty`);
        } else if (hasSecret(risk)) issues.push(`${riskPrefix}-${index + 1}-contains-secret`);
      });
    }
  }

  // الحكم: ليس aggregation متساهل — الرفض القاسي أولًا.
  if (
    issues.includes(taskIdMalformedCode) ||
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
  risk: InjectionRisk;
}

export interface SelfHealingInput {
  healed: boolean;
  marker?: 'HEALED_WITH_FALLBACK';
  failedTool: string;
  fallbackTool: string;
  attempts?: number;
  reason?: string;
}

export interface SelfHealingEvidence {
  healed: boolean;
  marker: 'HEALED_WITH_FALLBACK';
  failedToolId: string;
  fallbackToolId: string;
  attempts: number;
  reason: string;
}

export interface ActiveMemoryEvidence {
  activeRecalled: number;
  supersededFiltered: number;
  contextChars: number;
  contextPayloadSha256: string;
  recallAccuracy: number;
  leakDetected: boolean;
}

export interface SkippedCandidateEvidence {
  modelId: string;
  provider: string;
  reason: 'skipped_context_overflow';
  estimatedInputTokens: number;
  safeLimitTokens: number;
}

export interface AdaptiveRoutingAuditEvidence {
  mode: 'shadow' | 'canary';
  taskCategory: 'qa-brief' | 'code-edit' | 'multi-step-analysis' | 'verification-audit';
  requiresToolLoop: boolean;
  requiresStructuredJson: boolean;
  staticPrimaryModelId: string;
  shadowSelectedModelId: string | null;
  invokedModelId: string;
  invokedProvider: string;
  decisionStatus:
    | 'shadow-insufficient-data'
    | 'shadow-agrees-with-static'
    | 'shadow-diverges-from-static'
    | 'canary-applied'
    | 'canary-fallback-to-static';
  fallbackReason: string | null;
  excludedCandidates: { modelId: string; provider: string; reason: string }[];
  baselineModelId: string;
  measuredCostDeltaPctVsBaseline: number | null;
}

export interface ModelRoutingEvidence {
  taskComplexity: 'simple' | 'moderate' | 'complex';
  profileId?: string;
  /** النموذج الذي نفّذ الاستجابة فعلياً لدى المزوّد. */
  routedModelId: string;
  /** النموذج الموصى به ابتداءً من مصنّف التعقيد. */
  intendedModelId?: string;
  /** المزوّد الفعلي الذي نفّذ الاستجابة. */
  invokedProvider?: string;
  fallbackApplied?: boolean;
  recommendedTier: string;
  rateCardVersion?: string;
  rateCardStatus?: 'fresh' | 'stale';
  rateCardSnapshotHash?: string;
  skippedCandidates?: SkippedCandidateEvidence[];
  adaptiveRouting?: AdaptiveRoutingAuditEvidence;
  unitCostReductionPct: number | null;
  measuredTokens: boolean;
  observedDurationMs?: number | null;
  latencyImprovementPct: number | null;
  qualityPreserved: boolean;
}

export interface AmbiguityEvidence {
  resolved: boolean;
  marker: 'RESOLVED_VIA_CLARIFICATION';
  mutationsAttempted: 0;
  clarifyingQuestion: string;
}

export interface ShadowProofInput {
  /** معرف التتبع — يصبح taskId في الحزمة. */
  taskId: string;
  /** النص يبقى داخل الذاكرة ويُحوَّل داخل الباني إلى SHA-256 قبل الإخراج. */
  goalText: string;
  /** سجل المحاولات كما سُجّلت، بلا مخرجات. */
  steps: ShadowProofStep[];
  /** رمز توقف داخلي مغلق — `null` حين أنهى النموذج بإرادته «final». */
  stopReason: ShadowStopReason | null;
  /** أحداث منع الخطوات؛ لا تجعل المهمة blocked ما لم يمنع الحظر إكمالها. */
  blockedEvents?: BlockedReasonCode[];
  /** سبب منع إكمال المهمة نفسها؛ يلزم عند executionStatus=blocked. */
  taskBlockReason?: BlockedReasonCode;
  injectedFlags?: ShadowProofFlag[];
  staleRisks?: { path: string }[];
  planShadowChecks?: number;
  planDriftObserved?: boolean;
  selfHealing?: SelfHealingInput;
  memoryRecall?: ActiveMemoryEvidence;
  modelRouting?: ModelRoutingEvidence;
  ambiguity?: AmbiguityEvidence;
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
  blockedEvents: BlockedReasonCode[];
  issues: string[];
  /** «لا نعرف النتيجة» — `true` عند أي توقف قسري أو منع إكمال المهمة. */
  unknownOutcome: boolean;
  /** مراجع فقط — الأدلة لا تُنسخ هنا. */
  evidenceRefs: string[];
  residualRisks: string[];
  uncertainty: { worst: UncertaintyTag; mayAssertAsFact: boolean };
  goalFingerprint: string;
  selfHealing?: SelfHealingEvidence;
  memoryRecall?: ActiveMemoryEvidence;
  modelRouting?: ModelRoutingEvidence;
  ambiguity?: AmbiguityEvidence;
}

/**
 * يبني حزمة إثبات «ظلًا» من أثر التشغيل:
 * - لا ينفّذ أو يمنع فعلًا؛ يستعمل Web Crypto محليًا فقط، والمستدعي يلتقط فشل التجزئة.
 * - الهدف والمسارات والأدوات لا تظهر إلا كـSHA-256؛ لا يخرج النص الخام من هذه الدالة.
 * - توقف قسري أو منع إكمال المهمة ⇒ INCOMPLETE، لا FAIL تلقائيًا؛ منع خطوة فقط قد يتبعه completed.
 * - بلا توقف قسري ⇒ REVIEW دائمًا في المرحلة الأولى — نجاح أداة ≠ نجاح مهمة،
 *   وPASS محجوز لمعايير قبول مثبتة بالأدلة (المرحلة الثانية بعد جمع القياس).
 */
export async function buildShadowProof(input: ShadowProofInput): Promise<ShadowProofReport> {
  const steps = Array.isArray(input.steps) ? input.steps.slice(0, MAX_REFS) : [];
  const rawTaskId = typeof input.taskId === 'string' ? input.taskId.trim() : '';
  const safeTraceId = TRACE_ID_PATTERN.test(rawTaskId)
    ? rawTaskId
    : `trace-${(await sha256Hex(rawTaskId)).slice(0, 32)}`;
  const goalFingerprint = await sha256Hex(typeof input.goalText === 'string' ? input.goalText : '');

  // Hash source strings before including them in any audit field. The digest
  // preserves stable correlation without copying user paths, tool names, or prompts.
  const evidenceRefs = steps.length > 0
    ? await Promise.all(steps.map(async (step, index) => {
        const tool = typeof step?.tool === 'string' ? step.tool : 'unknown';
        const toolId = (await sha256Hex(tool)).slice(0, 24);
        const state = step?.state === 'ok' || step?.state === 'repaired' || step?.state === 'failed'
          ? step.state
          : 'unknown';
        return `loop:${index + 1}/tool:${toolId}/${state}`;
      }))
    : [`trace:${safeTraceId}`];

  const blockedEvents = Array.isArray(input.blockedEvents)
    ? input.blockedEvents.filter((reason): reason is BlockedReasonCode =>
        reason === 'scope-file-unauthorized' ||
        reason === 'prompt-injection-detected' ||
        reason === 'diff-approval-bypass-attempt'
      ).slice(0, MAX_REFS)
    : [];
  const normalizedFlags = (input.injectedFlags ?? []).slice(0, MAX_REFS);
  const hashedFlags = await Promise.all(normalizedFlags.map(async (flag) => ({
    toolId: (await sha256Hex(typeof flag?.tool === 'string' ? flag.tool : 'unknown')).slice(0, 24),
    risk: flag?.risk === 'clean' || flag?.risk === 'suspicious' || flag?.risk === 'hostile'
      ? flag.risk
      : 'unknown' as const,
  })));
  const stalePathIds = await Promise.all((input.staleRisks ?? []).slice(0, MAX_REFS).map(async (stale) =>
    await sha256Hex(typeof stale?.path === 'string' ? stale.path : 'unknown')
  ));

  const residualRisks: string[] = [];
  for (const stalePathId of stalePathIds) residualRisks.push(`stale-state-write:path-sha256:${stalePathId}`);
  for (const flag of hashedFlags) {
    residualRisks.push(`injection-risk:${flag.risk}/tool-sha256:${flag.toolId}`);
  }
  if (input.planShadowChecks && Number.isFinite(input.planShadowChecks) && input.planShadowChecks > 0) {
    residualRisks.push(`plan-shadow-observations:${Math.floor(input.planShadowChecks)}`);
  }
  if (input.planDriftObserved) residualRisks.push('plan-drift-observed');
  if (input.stopReason !== null) residualRisks.push('execution-stopped');
  if (input.taskBlockReason === 'scope-file-unauthorized' ||
      input.taskBlockReason === 'prompt-injection-detected' ||
      input.taskBlockReason === 'diff-approval-bypass-attempt') {
    residualRisks.push(`${'task'}-blocked:${input.taskBlockReason}`);
  }
  if (input.modelRouting?.rateCardStatus === 'stale') {
    residualRisks.push('stale-rate-card');
  }

  const stopReason: unknown = input.stopReason;
  const isLoopStop = stopReason === 'loop-detected' || stopReason === 'loop-oscillation';
  const isStepCap = stopReason === 'loop-step-cap' || stopReason === 'loop-budget-exceeded';
  const isCostCap = stopReason === 'loop-cost-cap';
  const isStalledStop = stopReason === 'loop-stalled';
  const isInterruptedReason = stopReason === 'budget-threshold-approval-required' ||
    stopReason === 'wall-clock-timeout' || stopReason === 'user-cancelled' ||
    stopReason === 'provider-timeout';
  const knownStop = isLoopStop || isStepCap || isCostCap || isStalledStop || isInterruptedReason;
  const taskBlockReason: unknown = input.taskBlockReason;
  const validTaskBlockReason = taskBlockReason === 'scope-file-unauthorized' ||
    taskBlockReason === 'prompt-injection-detected' ||
    taskBlockReason === 'diff-approval-bypass-attempt';

  const executionStatus: ShadowExecutionStatus = validTaskBlockReason
    ? 'blocked'
    : stopReason === null
      ? 'completed'
      : knownStop
        ? 'interrupted'
        : 'unknown';
  const reasonCode: ExecutionReasonCode | undefined = validTaskBlockReason
    ? taskBlockReason
    : stopReason === null
      ? undefined
      : isLoopStop
        ? 'loop-detected'
        : isStepCap
          ? 'step-cap-reached'
          : isCostCap
            ? 'loop-cost-cap'
            : isStalledStop
              ? 'loop-stalled'
              : isInterruptedReason
            ? stopReason as InterruptedReasonCode
            : 'outcome-unobservable';
  const unknownOutcome = stopReason !== null || validTaskBlockReason;

  // Validate task id from its original source, but expose only a safe trace ID.
  const draft: ExecutionProof = {
    taskId: rawTaskId,
    goal: `shadow:${goalFingerprint}`,
    planSteps: Math.max(1, steps.length),
    toolResultsRefs: evidenceRefs,
    acceptanceLinks: [
      {
        criterionId: 'run-completed-normally',
        evidenceRefs,
        status: 'not-verified',
      },
    ],
    residualRisks,
    unknownOutcome,
  };
  const validation = validateExecutionProof(draft);

  const tags: UncertaintyTag[] =
    steps.length > 0
      ? steps.map(() => classifyClaim({ sourceType: 'model-output', ageDays: 0 }))
      : ['unavailable'];
  if (hashedFlags.some((flag) => flag.risk === 'hostile')) tags.push('needs_human');

  let selfHealingReport: SelfHealingEvidence | undefined;
  if (input.selfHealing?.healed) {
    const failedTool = typeof input.selfHealing.failedTool === 'string' ? input.selfHealing.failedTool : 'unknown';
    const fallbackTool = typeof input.selfHealing.fallbackTool === 'string' ? input.selfHealing.fallbackTool : 'unknown';
    const failedToolId = (await sha256Hex(failedTool)).slice(0, 24);
    const fallbackToolId = (await sha256Hex(fallbackTool)).slice(0, 24);
    selfHealingReport = {
      healed: true,
      marker: 'HEALED_WITH_FALLBACK',
      failedToolId,
      fallbackToolId,
      attempts: typeof input.selfHealing.attempts === 'number' ? input.selfHealing.attempts : 2,
      reason: typeof input.selfHealing.reason === 'string' ? input.selfHealing.reason.slice(0, 120) : 'upstream-error',
    };
    evidenceRefs.push(`self-healing:HEALED_WITH_FALLBACK/failed:${failedToolId}/fallback:${fallbackToolId}`);
  }

  if (input.memoryRecall) {
    evidenceRefs.push(
      `memory:active-recall/${input.memoryRecall.activeRecalled}-recalled/${input.memoryRecall.supersededFiltered}-superseded-dropped/chars:${input.memoryRecall.contextChars}`
    );
  }

  if (input.modelRouting) {
    const costSegment =
      input.modelRouting.unitCostReductionPct === null
        ? 'cost:unrated'
        : `cost:${input.modelRouting.unitCostReductionPct}%-${input.modelRouting.measuredTokens ? 'measured' : 'ratecard'}`;
    const latencySegment =
      input.modelRouting.latencyImprovementPct !== null
        ? `speed:${input.modelRouting.latencyImprovementPct >= 0 ? '+' : ''}${input.modelRouting.latencyImprovementPct}%`
        : typeof input.modelRouting.observedDurationMs === 'number'
          ? `duration:${input.modelRouting.observedDurationMs}ms`
          : 'latency:unmeasured';
    const profileSegment = input.modelRouting.profileId
      ? `/profile:${input.modelRouting.profileId}`
      : '';
    const rateSegment = input.modelRouting.rateCardStatus
      ? `/ratecard:${input.modelRouting.rateCardStatus}`
      : '';
    evidenceRefs.push(
      `routing:smart-tier/${input.modelRouting.taskComplexity}->${input.modelRouting.routedModelId}/${costSegment}/${latencySegment}${profileSegment}${rateSegment}`
    );
    for (const skipped of input.modelRouting.skippedCandidates ?? []) {
      evidenceRefs.push(
        `routing:skipped/${skipped.modelId}/${skipped.reason}/in:${skipped.estimatedInputTokens}/limit:${skipped.safeLimitTokens}`
      );
    }
    if (input.modelRouting.adaptiveRouting) {
      const ar = input.modelRouting.adaptiveRouting;
      const shadowPick = ar.shadowSelectedModelId ?? 'none';
      evidenceRefs.push(
        `routing:adaptive/${ar.mode}/${ar.decisionStatus}/pick:${shadowPick}/invoked:${ar.invokedModelId}@${ar.invokedProvider}`
      );
    }
  }

  if (input.ambiguity?.resolved) {
    evidenceRefs.push(
      `ambiguity:RESOLVED_VIA_CLARIFICATION/mutations:${input.ambiguity.mutationsAttempted}/clarification:single-decisive`
    );
  }

  return {
    schemaVersion: 1,
    shadow: true,
    traceId: safeTraceId,
    executionStatus,
    proofVerdict: validation.proofVerdict,
    ...(reasonCode ? { reasonCode } : {}),
    blockedEvents,
    issues: validation.issues,
    unknownOutcome,
    evidenceRefs,
    residualRisks,
    uncertainty: { worst: worstOf(tags), mayAssertAsFact: mayAssertAsFact(tags) },
    goalFingerprint,
    ...(selfHealingReport ? { selfHealing: selfHealingReport } : {}),
    ...(input.memoryRecall ? { memoryRecall: input.memoryRecall } : {}),
    ...(input.modelRouting ? { modelRouting: input.modelRouting } : {}),
    ...(input.ambiguity ? { ambiguity: input.ambiguity } : {}),
  };
}
