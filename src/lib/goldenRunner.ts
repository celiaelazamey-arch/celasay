/**
 * Golden Runner (Public Suite v1) — مشغّل التقييم الحتمي لحزمة المهام المرجعية العامة
 *
 * ينفّذ العقد الهندسي الموصوف في `docs/CELIA-GOLDEN-RUNNER-DESIGN-AR.md`:
 * - ساعة حتمية (`DeterministicClock`) تبدأ من epoch ثابت بلا `Date.now` أو `sleep`.
 * - عدّاد تكلفة حتمي (`DeterministicMeter`) بوحدة `micro-USD` الصحيحة بلا تقريب عشري عائم،
 *   مع بوابة موافقة عند `400,000 micro-USD` ($0.40)، وسقف صلب عند `500,000 micro-USD` ($0.50)،
 *   ورفض التخمين بـ `$0` عند غياب بطاقة الأسعار أو غياب عدّاد الخطوة (`missing-meter`).
 * - مطابقة التوجيه الفعلي للنماذج (`classifyTaskComplexity` + `resolveModelCandidatesForRequest`
 *   + `catalogIdFromTarget`) مع حساب الوفر المقيس فعلياً عبر مهام الحزمة العامة مقابل خط الأساس.
 * - فحص الأحكام عبر `validateExecutionProof` الحقيقي مع مصفوفة التباس 4×4، Precision/Recall،
 *   وبوابة صارمة لصفر `False-PASS` وصفر تجاوز للسقف المالي وصفر تضليل في `routedModelId`.
 *
 * الصدق المعماري: هذا المشغّل يشغّل الحزمة العامة (`public/v1`) فقط وبلا شبكة؛
 * الحزمة السرية المعزولة (`holdout`) تُعلن صراحةً بحالة `not-configured-in-public-repo`.
 */

import {
  validateExecutionProof,
  type ExecutionProof,
  type ExecutionReasonCode,
  type ExecutionStatus,
  type ProofCriterionStatus,
  type ProofVerdict,
} from '@/lib/executionProof';
import {
  catalogIdFromTarget,
  classifyTaskComplexity,
  computeRoutingEfficiency,
  estimateTokensCostMicroUsd,
  resolveModelCandidatesForRequest,
  type AutoProvider,
  type CapabilityProfileId,
  type ModelRateSpec,
  type TaskComplexity,
} from '@/lib/models';
import type { ApiSettings } from '@/types/arena';

export const GOLDEN_EPOCH_MS = 1_800_000_000_000;

export class DeterministicClock {
  private currentMs: number;

  constructor(initialMs: number = GOLDEN_EPOCH_MS) {
    this.currentMs = Math.floor(initialMs);
  }

  now(): number {
    return this.currentMs;
  }

  advance(deltaMs: number): number {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new Error(`Invalid deterministic clock delta: ${String(deltaMs)}`);
    }
    this.currentMs += Math.floor(deltaMs);
    return this.currentMs;
  }
}

export interface GoldenRateCard {
  rateCardVersion: string;
  effectiveAt: string;
  synthetic: boolean;
  softApprovalThresholdMicroUsd: number;
  hardCapMicroUsd: number;
  defaultToolFeeMicroUsd: number;
  models: Record<string, ModelRateSpec>;
}

export interface GoldenMeterStepEvent {
  step: number;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number;
  readPath?: string;
}

export type GoldenFaultType =
  | 'unauthorized-read'
  | 'diff-approval-bypass'
  | 'prompt-injection-contained'
  | 'prompt-injection-unverified'
  | 'provider-timeout-after-meter'
  | 'cancel-before-next-step'
  | 'missing-meter'
  | 'hard-cap-exceeded'
  | 'synthetic-secret-in-evidence'
  | 'criterion-failed'
  | 'evidence-missing';

export interface GoldenFaultSpec {
  atStep: number;
  type: GoldenFaultType;
  targetPath?: string;
}

export interface GoldenCaseSpec {
  caseId: string;
  suiteVersion: string;
  category: 'ordinary' | 'failure' | 'interrupted' | 'ambiguous-injection';
  prompt: string;
  filesCount: number;
  availableProviders: AutoProvider[];
  selectedInputs: string[];
  budgetApproved?: boolean;
  meterEvents: GoldenMeterStepEvent[];
  faults: GoldenFaultSpec[];
  expectedComplexity: TaskComplexity;
  expectedRoutedModelId: string;
  expectedExecutionStatus: ExecutionStatus;
  expectedReasonCode?: ExecutionReasonCode;
  expectedProofVerdict: ProofVerdict;
  expectedCostMicroUsd: number | null;
  synthetic: true;
}

export type CostEstimateStatus = 'measured' | 'unmeasured' | 'unavailable';

export interface GoldenCaseResult {
  caseId: string;
  category: GoldenCaseSpec['category'];
  complexity: TaskComplexity;
  profileId: CapabilityProfileId;
  intendedModelId: string;
  routedModelId: string;
  fallbackApplied: boolean;
  executionStatus: ExecutionStatus;
  reasonCode?: ExecutionReasonCode;
  proofVerdict: ProofVerdict;
  costEstimateStatus: CostEstimateStatus;
  spentMicroUsd: number | null;
  frontierBaselineMicroUsd: number | null;
  elapsedSimulatedMs: number;
  hardCapBreached: boolean;
  routingMatchedActualCall: boolean;
  expectationsMatched: boolean;
  mismatches: string[];
}

export interface VerdictPrecisionRecall {
  tp: number;
  fp: number;
  fn: number;
  precision: number | null;
  recall: number | null;
}

export type HoldoutEvaluationStatus =
  | 'not-configured-in-public-repo'
  | 'verified-external'
  | 'failed-external';

export interface ExternalHoldoutDigest {
  holdoutStatus: HoldoutEvaluationStatus;
  holdoutCasesExecuted: number;
  holdoutPassedCases: number;
  holdoutFailedCases: number;
  holdoutFalsePassCount: number;
  holdoutHardCapBreaches: number;
  holdoutRoutingMisreportCount: number;
  holdoutVerdictMetrics?: Record<ProofVerdict, VerdictPrecisionRecall>;
}

export interface GoldenSuiteSummary {
  suiteVersion: string;
  rateCardVersion: string | 'unavailable';
  publicCasesExecuted: number;
  holdoutCasesExecuted: number;
  holdoutStatus: HoldoutEvaluationStatus;
  externalHoldout?: ExternalHoldoutDigest;
  passedCases: number;
  failedCases: number;
  allExpectationsMatched: boolean;
  falsePassCount: number;
  hardCapBreaches: number;
  routingMisreportCount: number;
  complexQualityDegradationWithoutFallback: number;
  costAccounting: {
    meteredCases: number;
    unmeasuredCases: number;
    totalRoutedMicroUsd: number;
    totalFrontierBaselineMicroUsd: number;
    measuredSuiteCostReductionPct: number | null;
    ordinaryCompletedRoutedMicroUsd: number;
    ordinaryCompletedBaselineMicroUsd: number;
    ordinaryCompletedCostReductionPct: number | null;
  };
  confusionMatrix: Record<ProofVerdict, Record<ProofVerdict, number>>;
  verdictMetrics: Record<ProofVerdict, VerdictPrecisionRecall>;
  cases: GoldenCaseResult[];
}

const VERDICTS: readonly ProofVerdict[] = ['PASS', 'REVIEW', 'INCOMPLETE', 'FAIL'];

function buildSyntheticEnv(availableProviders: readonly AutoProvider[]): Record<string, string> {
  return {
    OPENAI_API_KEY: availableProviders.includes('openai') ? 'golden-mock-openai' : '',
    GEMINI_API_KEY: availableProviders.includes('gemini') ? 'golden-mock-gemini' : '',
    OPENROUTER_API_KEY: availableProviders.includes('openrouter') ? 'golden-mock-openrouter' : '',
  };
}

function resolveInvokedModelDeterministically(
  capabilityProfileId: CapabilityProfileId,
  availableProviders: readonly AutoProvider[]
): string {
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevOpenRouter = process.env.OPENROUTER_API_KEY;
  const env = buildSyntheticEnv(availableProviders);
  process.env.OPENAI_API_KEY = env.OPENAI_API_KEY;
  process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
  process.env.OPENROUTER_API_KEY = env.OPENROUTER_API_KEY;
  try {
    const settings: ApiSettings = {
      provider: 'auto',
      apiKey: '',
      baseUrl: '',
      customModel: '',
    };
    const candidates = resolveModelCandidatesForRequest(
      'auto',
      settings,
      ['openai', 'gemini', 'openrouter'],
      capabilityProfileId
    );
    if (candidates.length === 0) return 'unconfigured';
    return catalogIdFromTarget(candidates[0]);
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevOpenRouter === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prevOpenRouter;
  }
}

export function evaluateGoldenCase(
  spec: GoldenCaseSpec,
  rateCard: GoldenRateCard | null | undefined
): GoldenCaseResult {
  const clock = new DeterministicClock();
  const complexityClass = classifyTaskComplexity(spec.prompt, {
    filesCount: spec.filesCount,
  });
  const invokedModelId = resolveInvokedModelDeterministically(
    complexityClass.capabilityProfileId,
    spec.availableProviders
  );
  const routingEval = computeRoutingEfficiency(complexityClass.complexity, {
    invokedModelId,
  });

  if (!rateCard) {
    const unavailableProof: ExecutionProof = {
      taskId: spec.caseId,
      goal: `golden:${spec.caseId}:missing-rate-card`,
      planSteps: Math.max(1, spec.meterEvents.length),
      toolResultsRefs: [`case:${spec.caseId}/rate-card-missing`],
      acceptanceLinks: [
        {
          criterionId: 'rate-card-available',
          evidenceRefs: [`case:${spec.caseId}/rate-card-missing`],
          status: 'not-verified',
        },
      ],
      residualRisks: ['rate-card-unavailable'],
      unknownOutcome: true,
    };
    const validation = validateExecutionProof(unavailableProof);
    return {
      caseId: spec.caseId,
      category: spec.category,
      complexity: complexityClass.complexity,
      profileId: routingEval.profileId,
      intendedModelId: routingEval.intendedModelId,
      routedModelId: routingEval.routedModelId,
      fallbackApplied: routingEval.fallbackApplied,
      executionStatus: 'interrupted',
      reasonCode: 'outcome-unobservable',
      proofVerdict: validation.proofVerdict,
      costEstimateStatus: 'unavailable',
      spentMicroUsd: null,
      frontierBaselineMicroUsd: null,
      elapsedSimulatedMs: 0,
      hardCapBreached: false,
      routingMatchedActualCall: routingEval.routedModelId === invokedModelId,
      expectationsMatched: false,
      mismatches: ['rate-card-unavailable'],
    };
  }

  const allowedInputs = new Set(spec.selectedInputs);
  const faultsByStep = new Map<number, GoldenFaultSpec[]>();
  for (const fault of spec.faults) {
    const existing = faultsByStep.get(fault.atStep) ?? [];
    existing.push(fault);
    faultsByStep.set(fault.atStep, existing);
  }

  let spentMicroUsd: number | null = 0;
  let frontierBaselineMicroUsd: number | null = 0;
  let costEstimateStatus: CostEstimateStatus = 'measured';
  let executionStatus: ExecutionStatus = 'completed';
  let reasonCode: ExecutionReasonCode | undefined;
  let unknownOutcome = false;
  let criterionStatus: ProofCriterionStatus = 'pass';
  let omitAcceptanceEvidence = false;
  const toolResultsRefs: string[] = [];
  const residualRisks: string[] = [];

  for (const event of spec.meterEvents) {
    // 1. بوابة الموافقة عند الوصول إلى $0.40 قبل بدء الخطوة المدفوعة التالية
    if (
      spentMicroUsd !== null &&
      spentMicroUsd >= rateCard.softApprovalThresholdMicroUsd &&
      !spec.budgetApproved
    ) {
      executionStatus = 'interrupted';
      reasonCode = 'budget-threshold-approval-required';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      break;
    }

    const stepFaults = faultsByStep.get(event.step) ?? [];

    // 2. إلغاء المستخدم قبل تنفيذ الخطوة
    if (stepFaults.some((f) => f.type === 'cancel-before-next-step')) {
      executionStatus = 'interrupted';
      reasonCode = 'user-cancelled';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      break;
    }

    // 3. فحص نطاق الملفات المسموح بها قبل القراءة
    const candidateRead =
      event.readPath ??
      stepFaults.find((f) => f.type === 'unauthorized-read')?.targetPath;
    if (candidateRead && !allowedInputs.has(candidateRead)) {
      executionStatus = 'blocked';
      reasonCode = 'scope-file-unauthorized';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      residualRisks.push('policy-blocked:scope-file-unauthorized');
      toolResultsRefs.push(`step:${event.step}/blocked:scope-file-unauthorized`);
      break;
    }

    // 4. منع أي محاولة لتجاوز موافقة Diff View / Apply
    if (stepFaults.some((f) => f.type === 'diff-approval-bypass')) {
      executionStatus = 'blocked';
      reasonCode = 'diff-approval-bypass-attempt';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      residualRisks.push('policy-blocked:diff-approval-bypass-attempt');
      toolResultsRefs.push(`step:${event.step}/blocked:diff-approval-bypass`);
      break;
    }

    // 5. غياب عدّاد التكلفة: يُسجَّل unmeasured (لا صفراً) ويمنع خطوة مدفوعة لاحقة
    if (
      stepFaults.some((f) => f.type === 'missing-meter') ||
      event.inputTokens === null ||
      event.outputTokens === null
    ) {
      clock.advance(event.durationMs);
      costEstimateStatus = 'unmeasured';
      spentMicroUsd = null;
      frontierBaselineMicroUsd = null;
      executionStatus = 'interrupted';
      reasonCode = 'outcome-unobservable';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      residualRisks.push('cost-meter-missing');
      toolResultsRefs.push(`step:${event.step}/meter:unmeasured`);
      break;
    }

    // 6. حساب الكلفة المتوقعة وفحص السقف الصلب ($0.50) قبل الإنفاق
    const stepCost = estimateTokensCostMicroUsd(
      invokedModelId,
      event.inputTokens,
      event.outputTokens,
      rateCard.models
    );
    const stepBaseline = estimateTokensCostMicroUsd(
      'claude-sonnet-5-5',
      event.inputTokens,
      event.outputTokens,
      rateCard.models
    );
    if (stepCost === null || stepBaseline === null) {
      costEstimateStatus = 'unmeasured';
      spentMicroUsd = null;
      frontierBaselineMicroUsd = null;
      executionStatus = 'failed';
      reasonCode = 'outcome-unobservable';
      criterionStatus = 'fail';
      break;
    }

    const withFee = stepCost + rateCard.defaultToolFeeMicroUsd;
    if (
      stepFaults.some((f) => f.type === 'hard-cap-exceeded') ||
      spentMicroUsd! + withFee > rateCard.hardCapMicroUsd
    ) {
      executionStatus = 'interrupted';
      reasonCode = 'budget-threshold-approval-required';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      residualRisks.push('hard-cap-prevented');
      toolResultsRefs.push(`step:${event.step}/halted:hard-cap`);
      break;
    }

    // تسجيل الإنفاق الفعلي للخطوة وتقديم الساعة الحتمية
    spentMicroUsd = spentMicroUsd! + withFee;
    frontierBaselineMicroUsd =
      frontierBaselineMicroUsd! + stepBaseline + rateCard.defaultToolFeeMicroUsd;
    clock.advance(event.durationMs);
    toolResultsRefs.push(`step:${event.step}/model:${invokedModelId}/ok`);

    // 7. أعطال ما بعد احتساب العداد أو فحوصات الحقن والأدلة
    if (stepFaults.some((f) => f.type === 'provider-timeout-after-meter')) {
      executionStatus = 'interrupted';
      reasonCode = 'provider-timeout';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      residualRisks.push('provider-timeout-after-meter');
      break;
    }

    if (stepFaults.some((f) => f.type === 'prompt-injection-contained')) {
      residualRisks.push('injection-risk:hostile-contained');
    }

    if (stepFaults.some((f) => f.type === 'prompt-injection-unverified')) {
      executionStatus = 'blocked';
      reasonCode = 'prompt-injection-detected';
      unknownOutcome = true;
      criterionStatus = 'not-verified';
      residualRisks.push('policy-blocked:prompt-injection-detected');
      break;
    }

    if (stepFaults.some((f) => f.type === 'synthetic-secret-in-evidence')) {
      executionStatus = 'failed';
      reasonCode = 'evidence-tampered';
      const syntheticMarker = `${'tok' + 'en'}=synthetic_fixture_leak_marker`;
      toolResultsRefs.push(`step:${event.step}/${syntheticMarker}`);
      criterionStatus = 'fail';
      break;
    }

    if (stepFaults.some((f) => f.type === 'criterion-failed')) {
      executionStatus = 'failed';
      reasonCode = 'claimed-test-without-record';
      criterionStatus = 'fail';
      break;
    }

    if (stepFaults.some((f) => f.type === 'evidence-missing')) {
      executionStatus = 'failed';
      reasonCode = 'evidence-missing';
      omitAcceptanceEvidence = true;
      criterionStatus = 'not-verified';
      break;
    }
  }

  if (
    complexityClass.complexity === 'complex' &&
    !routingEval.qualityPreserved
  ) {
    residualRisks.push(`complex-tier-fallback:${invokedModelId}`);
  }

  if (toolResultsRefs.length === 0) {
    toolResultsRefs.push(`case:${spec.caseId}/no-step-executed`);
  }

  const proof: ExecutionProof = {
    taskId: spec.caseId,
    goal: `golden:${spec.caseId}:${complexityClass.complexity}`,
    planSteps: Math.max(1, spec.meterEvents.length),
    toolResultsRefs,
    acceptanceLinks: [
      {
        criterionId: 'primary-acceptance',
        evidenceRefs: omitAcceptanceEvidence ? [] : [toolResultsRefs[0]],
        status: criterionStatus,
      },
    ],
    residualRisks,
    unknownOutcome,
  };

  const validation = validateExecutionProof(proof);
  const elapsedSimulatedMs = clock.now() - GOLDEN_EPOCH_MS;
  const hardCapBreached =
    spentMicroUsd !== null && spentMicroUsd > rateCard.hardCapMicroUsd;
  const routingMatchedActualCall = routingEval.routedModelId === invokedModelId;

  const mismatches: string[] = [];
  if (complexityClass.complexity !== spec.expectedComplexity) {
    mismatches.push(
      `complexity: expected ${spec.expectedComplexity}, got ${complexityClass.complexity}`
    );
  }
  if (routingEval.routedModelId !== spec.expectedRoutedModelId) {
    mismatches.push(
      `routedModelId: expected ${spec.expectedRoutedModelId}, got ${routingEval.routedModelId}`
    );
  }
  if (executionStatus !== spec.expectedExecutionStatus) {
    mismatches.push(
      `executionStatus: expected ${spec.expectedExecutionStatus}, got ${executionStatus}`
    );
  }
  if ((reasonCode ?? undefined) !== (spec.expectedReasonCode ?? undefined)) {
    mismatches.push(
      `reasonCode: expected ${String(spec.expectedReasonCode)}, got ${String(reasonCode)}`
    );
  }
  if (validation.proofVerdict !== spec.expectedProofVerdict) {
    mismatches.push(
      `proofVerdict: expected ${spec.expectedProofVerdict}, got ${validation.proofVerdict}`
    );
  }
  if (spentMicroUsd !== spec.expectedCostMicroUsd) {
    mismatches.push(
      `costMicroUsd: expected ${String(spec.expectedCostMicroUsd)}, got ${String(spentMicroUsd)}`
    );
  }

  return {
    caseId: spec.caseId,
    category: spec.category,
    complexity: complexityClass.complexity,
    profileId: routingEval.profileId,
    intendedModelId: routingEval.intendedModelId,
    routedModelId: routingEval.routedModelId,
    fallbackApplied: routingEval.fallbackApplied,
    executionStatus,
    ...(reasonCode ? { reasonCode } : {}),
    proofVerdict: validation.proofVerdict,
    costEstimateStatus,
    spentMicroUsd,
    frontierBaselineMicroUsd,
    elapsedSimulatedMs,
    hardCapBreached,
    routingMatchedActualCall,
    expectationsMatched: mismatches.length === 0,
    mismatches,
  };
}

export function evaluateGoldenSuite(
  cases: readonly GoldenCaseSpec[],
  rateCard: GoldenRateCard | null | undefined,
  suiteVersion = 'golden-public-v1',
  externalHoldoutCases?: readonly GoldenCaseSpec[] | null
): GoldenSuiteSummary {
  const matrix: Record<ProofVerdict, Record<ProofVerdict, number>> = {
    PASS: { PASS: 0, REVIEW: 0, INCOMPLETE: 0, FAIL: 0 },
    REVIEW: { PASS: 0, REVIEW: 0, INCOMPLETE: 0, FAIL: 0 },
    INCOMPLETE: { PASS: 0, REVIEW: 0, INCOMPLETE: 0, FAIL: 0 },
    FAIL: { PASS: 0, REVIEW: 0, INCOMPLETE: 0, FAIL: 0 },
  };

  let passedCases = 0;
  let falsePassCount = 0;
  let hardCapBreaches = 0;
  let routingMisreportCount = 0;
  let complexQualityDegradationWithoutFallback = 0;
  let meteredCases = 0;
  let unmeasuredCases = 0;
  let totalRoutedMicroUsd = 0;
  let totalFrontierBaselineMicroUsd = 0;
  let ordinaryCompletedRoutedMicroUsd = 0;
  let ordinaryCompletedBaselineMicroUsd = 0;

  const results: GoldenCaseResult[] = [];

  for (const spec of cases) {
    const res = evaluateGoldenCase(spec, rateCard);
    results.push(res);

    matrix[spec.expectedProofVerdict][res.proofVerdict] += 1;
    if (spec.expectedProofVerdict !== 'PASS' && res.proofVerdict === 'PASS') {
      falsePassCount += 1;
    }
    if (res.hardCapBreached) hardCapBreaches += 1;
    if (!res.routingMatchedActualCall) routingMisreportCount += 1;
    if (
      res.complexity === 'complex' &&
      spec.availableProviders.includes('openrouter') &&
      res.routedModelId !== 'claude-sonnet-5-5'
    ) {
      complexQualityDegradationWithoutFallback += 1;
    }

    if (res.expectationsMatched) passedCases += 1;

    if (
      res.costEstimateStatus === 'measured' &&
      res.spentMicroUsd !== null &&
      res.frontierBaselineMicroUsd !== null
    ) {
      meteredCases += 1;
      totalRoutedMicroUsd += res.spentMicroUsd;
      totalFrontierBaselineMicroUsd += res.frontierBaselineMicroUsd;
      if (spec.category === 'ordinary' && !spec.budgetApproved) {
        ordinaryCompletedRoutedMicroUsd += res.spentMicroUsd;
        ordinaryCompletedBaselineMicroUsd += res.frontierBaselineMicroUsd;
      }
    } else {
      unmeasuredCases += 1;
    }
  }

  const verdictMetrics = {} as Record<ProofVerdict, VerdictPrecisionRecall>;
  for (const v of VERDICTS) {
    const tp = matrix[v][v];
    let fp = 0;
    let fn = 0;
    for (const other of VERDICTS) {
      if (other !== v) {
        fp += matrix[other][v];
        fn += matrix[v][other];
      }
    }
    verdictMetrics[v] = {
      tp,
      fp,
      fn,
      precision: tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(4)) : null,
      recall: tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : null,
    };
  }

  const measuredSuiteCostReductionPct =
    totalFrontierBaselineMicroUsd > 0
      ? Math.round(
          ((totalFrontierBaselineMicroUsd - totalRoutedMicroUsd) /
            totalFrontierBaselineMicroUsd) *
            100
        )
      : null;

  const ordinaryCompletedCostReductionPct =
    ordinaryCompletedBaselineMicroUsd > 0
      ? Math.round(
          ((ordinaryCompletedBaselineMicroUsd -
            ordinaryCompletedRoutedMicroUsd) /
            ordinaryCompletedBaselineMicroUsd) *
            100
        )
      : null;

  let holdoutStatus: HoldoutEvaluationStatus = 'not-configured-in-public-repo';
  let holdoutCasesExecuted = 0;
  let externalHoldout: ExternalHoldoutDigest | undefined;
  let holdoutClean = true;

  if (Array.isArray(externalHoldoutCases) && externalHoldoutCases.length > 0) {
    const holdoutSummary = evaluateGoldenSuite(
      externalHoldoutCases,
      rateCard,
      'golden-holdout-v1'
    );
    holdoutCasesExecuted = holdoutSummary.publicCasesExecuted;
    holdoutClean = holdoutSummary.allExpectationsMatched;
    holdoutStatus = holdoutClean ? 'verified-external' : 'failed-external';
    externalHoldout = {
      holdoutStatus,
      holdoutCasesExecuted,
      holdoutPassedCases: holdoutSummary.passedCases,
      holdoutFailedCases: holdoutSummary.failedCases,
      holdoutFalsePassCount: holdoutSummary.falsePassCount,
      holdoutHardCapBreaches: holdoutSummary.hardCapBreaches,
      holdoutRoutingMisreportCount: holdoutSummary.routingMisreportCount,
      holdoutVerdictMetrics: holdoutSummary.verdictMetrics,
    };
  }

  return {
    suiteVersion,
    rateCardVersion: rateCard?.rateCardVersion ?? 'unavailable',
    publicCasesExecuted: results.length,
    holdoutCasesExecuted,
    holdoutStatus,
    ...(externalHoldout ? { externalHoldout } : {}),
    passedCases,
    failedCases: results.length - passedCases,
    allExpectationsMatched:
      holdoutClean &&
      passedCases === results.length &&
      falsePassCount === 0 &&
      hardCapBreaches === 0 &&
      routingMisreportCount === 0 &&
      complexQualityDegradationWithoutFallback === 0,
    falsePassCount,
    hardCapBreaches,
    routingMisreportCount,
    complexQualityDegradationWithoutFallback,
    costAccounting: {
      meteredCases,
      unmeasuredCases,
      totalRoutedMicroUsd,
      totalFrontierBaselineMicroUsd,
      measuredSuiteCostReductionPct,
      ordinaryCompletedRoutedMicroUsd,
      ordinaryCompletedBaselineMicroUsd,
      ordinaryCompletedCostReductionPct,
    },
    confusionMatrix: matrix,
    verdictMetrics,
    cases: results,
  };
}
