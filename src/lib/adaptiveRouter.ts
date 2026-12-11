/**
 * Phase 6 — التوجيه التكيفي المقاس (Measured Adaptive Model Routing).
 *
 * المبادئ الحاكمة:
 * 1. تحديد المهمة والقيود الصارمة أولاً (حجم السياق، دعم الأدوات، صيغة JSON)
 *    واستبعاد أي مرشح غير مؤهل قبل الترتيب.
 * 2. الترتيب ببيانات تشغيل فعلية فقط: معدل الاجتياز لكل فئة، التكلفة المقيسة
 *    بوحدة micro-USD من التوكنات الفعلية، الكمون (ms)، ومعدل الإخفاق — مع حظر
 *    إظهار أي نسبة توفير غير مقيسة مقابل خط أساس صريح.
 * 3. البدء بوضع الظل افتراضياً (`mode: 'shadow'`): حساب ما كان سيختاره الموجّه
 *    دون تغيير مسار التنفيذ الثابت، ومقارنته بالنموذج والمزوّد اللذين نفّذا الطلب فعلاً.
 * 4. الإطلاق المحدود (`mode: 'canary'`): تفعيل التوجيه لفئة ضيقة من المهام فقط
 *    مع رجوع تلقائي للمسار الثابت عند نقص البيانات أو تدني الجودة أو فشل المزوّد.
 * 5. فصل الضبط عن الاختبار (`Calibration` ≠ `Holdout`): منع أي تداخل بين بيانات
 *    المعايرة وحالات التقييم غير المرئية، ومنع ادعاء تفوق النماذج الحية انطلاقاً
 *    من التقييم الحتمي الاصطناعي وحده.
 */

import {
  MODEL_CAPABILITIES,
  catalogIdFromTarget,
  classifyTaskComplexity,
  exceedsModelContextWindow,
  getCapabilityProfile,
  type CapabilityProfileId,
  type ModelCapabilitySpec,
  type ResolvedRequestTarget,
  type TaskComplexity,
} from '@/lib/models';

export type AdaptiveTaskCategory =
  | 'qa-brief'
  | 'code-edit'
  | 'multi-step-analysis'
  | 'verification-audit';

export type AdaptiveRoutingMode = 'shadow' | 'canary';

export type AdaptiveExclusionReason =
  | 'excluded_context_overflow'
  | 'excluded_missing_tool_support'
  | 'excluded_missing_json_support';

export type AdaptiveFallbackReason =
  | 'out-of-canary-scope'
  | 'insufficient-samples'
  | 'quality-floor-unmet'
  | 'high-failure-rate'
  | 'no-eligible-candidates'
  | 'upstream-provider-failover';

export type AdaptiveDecisionStatus =
  | 'shadow-insufficient-data'
  | 'shadow-agrees-with-static'
  | 'shadow-diverges-from-static'
  | 'canary-applied'
  | 'canary-fallback-to-static';

export interface AdaptiveTaskConstraints {
  complexity: TaskComplexity;
  profileId: CapabilityProfileId;
  taskCategory: AdaptiveTaskCategory;
  estimatedInputTokens: number;
  requiresToolLoop: boolean;
  requiresStructuredJson: boolean;
}

export interface AdaptiveCandidateExclusion {
  modelId: string;
  provider: string;
  reason: AdaptiveExclusionReason;
}

export interface EmpiricalOutcomeObservation {
  /** معرف حالة المعايرة (اختياري) لفحص عدم التداخل مع حزمة الاختبار/Holdout. */
  calibrationCaseId?: string;
  complexity: TaskComplexity;
  taskCategory: AdaptiveTaskCategory;
  modelId: string;
  provider: string;
  passed: boolean;
  failed: boolean;
  /** تكلفة مقيسة فعلياً بوحدة micro-USD؛ `null` عند غياب عداد التوكنات. */
  costMicroUsd: number | null;
  latencyMs: number;
}

export interface EmpiricalBucketSummary {
  complexity: TaskComplexity;
  modelId: string;
  samples: number;
  passCount: number;
  failureCount: number;
  meteredSamples: number;
  totalCostMicroUsd: number;
  totalLatencyMs: number;
  passRate: number;
  failureRate: number;
  meanCostMicroUsd: number | null;
  meanLatencyMs: number | null;
}

export interface EmpiricalRoutingLedgerSnapshot {
  schemaVersion: 1;
  buckets: Readonly<Record<string, EmpiricalBucketSummary>>;
  calibrationCaseIds: readonly string[];
}

export interface AdaptiveRoutingPolicy {
  mode: AdaptiveRoutingMode;
  /** فئات التعقيد المسموح لها بالإطلاق المحدود عند `mode === 'canary'`. */
  canaryComplexities: readonly TaskComplexity[];
  /** الحد الأدنى لعدد الملاحظات الفعلية لكل `(complexity, modelId)` قبل الاعتماد. */
  minSamplesPerModel: number;
  /** الحد الأدنى لمعدل الاجتياز المقيس `[0, 1]`. */
  qualityFloorPassRate: number;
  /** الحد الأقصى المسموح لمعدل الإخفاق المقيس `[0, 1]`. */
  maxFailureRate: number;
  /** خط الأساس الصريح لحساب فروق التكلفة المقيسة فقط. */
  baselineModelId: string;
}

export const DEFAULT_ADAPTIVE_ROUTING_POLICY: Readonly<AdaptiveRoutingPolicy> = {
  mode: 'shadow',
  canaryComplexities: ['simple'],
  minSamplesPerModel: 5,
  qualityFloorPassRate: 0.85,
  maxFailureRate: 0.15,
  baselineModelId: 'claude-sonnet-5-5',
};

export interface ScoredAdaptiveCandidate {
  modelId: string;
  provider: string;
  staticRank: number;
  samples: number;
  passRate: number | null;
  failureRate: number | null;
  meanCostMicroUsd: number | null;
  meanLatencyMs: number | null;
  measuredCostDeltaPctVsBaseline: number | null;
  qualified: boolean;
  disqualificationReason:
    | 'insufficient-samples'
    | 'quality-floor-unmet'
    | 'high-failure-rate'
    | null;
  compositeScore: number | null;
}

export interface PlannedAdaptiveRoute {
  mode: AdaptiveRoutingMode;
  constraints: AdaptiveTaskConstraints;
  staticPrimaryModelId: string;
  /** النموذج الذي يرشحه الموجّه التكيفي (أو `null` عند عدم كفاية البيانات/الجودة). */
  adaptiveSelectedModelId: string | null;
  /** المرشحون النهائيون للإرسال بالترتيب الفعلي بعد تطبيق السياسة. */
  orderedTargets: ResolvedRequestTarget[];
  excludedCandidates: AdaptiveCandidateExclusion[];
  rankedCandidates: ScoredAdaptiveCandidate[];
  preExecutionFallbackReason: AdaptiveFallbackReason | null;
  baselineModelId: string;
  measuredCostDeltaPctVsBaseline: number | null;
}

export interface AdaptiveRoutingEvidence {
  mode: AdaptiveRoutingMode;
  taskCategory: AdaptiveTaskCategory;
  requiresToolLoop: boolean;
  requiresStructuredJson: boolean;
  staticPrimaryModelId: string;
  shadowSelectedModelId: string | null;
  invokedModelId: string;
  invokedProvider: string;
  decisionStatus: AdaptiveDecisionStatus;
  fallbackReason: AdaptiveFallbackReason | null;
  excludedCandidates: AdaptiveCandidateExclusion[];
  baselineModelId: string;
  measuredCostDeltaPctVsBaseline: number | null;
}

const MAX_OBSERVATIONS_PER_BUCKET = 200;
const inMemoryBucketRing = new Map<string, EmpiricalOutcomeObservation[]>();

function bucketKey(complexity: TaskComplexity, modelId: string): string {
  return `${complexity}::${modelId}`;
}

function summarizeObservations(
  complexity: TaskComplexity,
  modelId: string,
  records: readonly EmpiricalOutcomeObservation[]
): EmpiricalBucketSummary {
  let passCount = 0;
  let failureCount = 0;
  let meteredSamples = 0;
  let totalCostMicroUsd = 0;
  let totalLatencyMs = 0;

  for (const rec of records) {
    if (rec.passed) passCount += 1;
    if (rec.failed) failureCount += 1;
    if (
      typeof rec.costMicroUsd === 'number' &&
      Number.isFinite(rec.costMicroUsd) &&
      rec.costMicroUsd >= 0
    ) {
      meteredSamples += 1;
      totalCostMicroUsd += Math.round(rec.costMicroUsd);
    }
    if (typeof rec.latencyMs === 'number' && Number.isFinite(rec.latencyMs) && rec.latencyMs >= 0) {
      totalLatencyMs += Math.round(rec.latencyMs);
    }
  }

  const samples = records.length;
  return {
    complexity,
    modelId,
    samples,
    passCount,
    failureCount,
    meteredSamples,
    totalCostMicroUsd,
    totalLatencyMs,
    passRate: samples > 0 ? Number((passCount / samples).toFixed(4)) : 0,
    failureRate: samples > 0 ? Number((failureCount / samples).toFixed(4)) : 0,
    meanCostMicroUsd:
      meteredSamples > 0 ? Math.round(totalCostMicroUsd / meteredSamples) : null,
    meanLatencyMs: samples > 0 ? Math.round(totalLatencyMs / samples) : null,
  };
}

/** يسجّل نتيجة تشغيل فعلية مجهولة الهوية تماماً (بلا نصوص مستخدم أو PII). */
export function recordEmpiricalModelOutcome(
  observation: EmpiricalOutcomeObservation
): void {
  const key = bucketKey(observation.complexity, observation.modelId);
  const existing = inMemoryBucketRing.get(key) ?? [];
  existing.push({
    ...(observation.calibrationCaseId
      ? { calibrationCaseId: observation.calibrationCaseId }
      : {}),
    complexity: observation.complexity,
    taskCategory: observation.taskCategory,
    modelId: observation.modelId,
    provider: observation.provider,
    passed: Boolean(observation.passed),
    failed: Boolean(observation.failed),
    costMicroUsd:
      typeof observation.costMicroUsd === 'number' &&
      Number.isFinite(observation.costMicroUsd) &&
      observation.costMicroUsd >= 0
        ? Math.round(observation.costMicroUsd)
        : null,
    latencyMs:
      typeof observation.latencyMs === 'number' && Number.isFinite(observation.latencyMs)
        ? Math.max(0, Math.round(observation.latencyMs))
        : 0,
  });
  if (existing.length > MAX_OBSERVATIONS_PER_BUCKET) {
    existing.splice(0, existing.length - MAX_OBSERVATIONS_PER_BUCKET);
  }
  inMemoryBucketRing.set(key, existing);
}

export function resetEmpiricalRoutingLedger(): void {
  inMemoryBucketRing.clear();
}

export function buildLedgerFromObservations(
  observations: readonly EmpiricalOutcomeObservation[]
): EmpiricalRoutingLedgerSnapshot {
  const grouped = new Map<string, EmpiricalOutcomeObservation[]>();
  const caseIds = new Set<string>();
  for (const obs of observations) {
    if (obs.calibrationCaseId) caseIds.add(obs.calibrationCaseId);
    const key = bucketKey(obs.complexity, obs.modelId);
    const arr = grouped.get(key) ?? [];
    arr.push(obs);
    grouped.set(key, arr);
  }
  const buckets: Record<string, EmpiricalBucketSummary> = {};
  for (const [key, list] of grouped.entries()) {
    const [complexity, modelId] = key.split('::') as [TaskComplexity, string];
    buckets[key] = summarizeObservations(complexity, modelId, list);
  }
  return {
    schemaVersion: 1,
    buckets,
    calibrationCaseIds: Array.from(caseIds).sort(),
  };
}

export function getEmpiricalRoutingLedgerSnapshot(): EmpiricalRoutingLedgerSnapshot {
  const all: EmpiricalOutcomeObservation[] = [];
  for (const list of inMemoryBucketRing.values()) {
    all.push(...list);
  }
  return buildLedgerFromObservations(all);
}

const AUDIT_KEYWORDS =
  /\b(security|audit|vulnerability|cve|owasp|verify|proof|isolation|rls|auth)\b|(أمان|ثغرة|تدقيق|تحقق|إثبات|عزل|مصادقة)/i;
const CODE_EDIT_KEYWORDS =
  /\b(implement|refactor|patch|edit|create|component|function|fix|typescript|css|html)\b|(عدّل|نفّذ|أضف|أصلح|ملف|مكوّن|دالة|كود)/i;
const ANALYSIS_KEYWORDS =
  /\b(compare|analyze|architecture|design|plan|explain|tradeoff)\b|(حلّل|قارن|معمارية|اشرح|خطة|مفاضلة)/i;

/** ١. تصنيف المهمة وقيود التنفيذ الصارمة قبل اختيار أي نموذج. */
export function classifyAdaptiveTaskConstraints(
  prompt: string,
  options: {
    filesCount?: number;
    estimatedInputTokens: number;
    requiresToolLoop: boolean;
    requiresStructuredJson: boolean;
  }
): AdaptiveTaskConstraints {
  const cls = classifyTaskComplexity(prompt, { filesCount: options.filesCount ?? 0 });
  let taskCategory: AdaptiveTaskCategory = 'qa-brief';
  if (AUDIT_KEYWORDS.test(prompt)) {
    taskCategory = 'verification-audit';
  } else if (CODE_EDIT_KEYWORDS.test(prompt)) {
    taskCategory = 'code-edit';
  } else if (ANALYSIS_KEYWORDS.test(prompt) || cls.complexity === 'complex') {
    taskCategory = 'multi-step-analysis';
  }

  return {
    complexity: cls.complexity,
    profileId: cls.capabilityProfileId,
    taskCategory,
    estimatedInputTokens: Math.max(0, Math.floor(options.estimatedInputTokens)),
    requiresToolLoop: options.requiresToolLoop,
    requiresStructuredJson: options.requiresStructuredJson,
  };
}

/** استبعاد المرشحين غير المستوفين لقيود السياق أو الأدوات أو صيغة الخرج. */
export function filterEligibleAdaptiveCandidates(
  candidates: readonly ResolvedRequestTarget[],
  constraints: AdaptiveTaskConstraints,
  capabilityOverrides?: Readonly<Record<string, Partial<ModelCapabilitySpec>>>
): {
  eligible: ResolvedRequestTarget[];
  excluded: AdaptiveCandidateExclusion[];
} {
  const eligible: ResolvedRequestTarget[] = [];
  const excluded: AdaptiveCandidateExclusion[] = [];

  for (const candidate of candidates) {
    const modelId = catalogIdFromTarget(candidate);
    const baseCap = MODEL_CAPABILITIES[modelId];
    const override = capabilityOverrides?.[modelId];
    const maxContextTokens =
      override?.maxContextTokens ?? candidate.maxContextTokens ?? baseCap?.maxContextTokens;
    const supportsToolLoop =
      override?.supportsToolLoop ?? baseCap?.supportsToolLoop ?? true;
    const supportsStructuredJson =
      override?.supportsStructuredJson ?? baseCap?.supportsStructuredJson ?? true;

    if (exceedsModelContextWindow(constraints.estimatedInputTokens, maxContextTokens)) {
      excluded.push({
        modelId,
        provider: candidate.provider,
        reason: 'excluded_context_overflow',
      });
      continue;
    }
    if (constraints.requiresToolLoop && !supportsToolLoop) {
      excluded.push({
        modelId,
        provider: candidate.provider,
        reason: 'excluded_missing_tool_support',
      });
      continue;
    }
    if (constraints.requiresStructuredJson && !supportsStructuredJson) {
      excluded.push({
        modelId,
        provider: candidate.provider,
        reason: 'excluded_missing_json_support',
      });
      continue;
    }
    eligible.push(candidate);
  }

  return { eligible, excluded };
}

/** ٢. ترتيب المرشحين المؤهلين بناءً على القياسات الفعلية فقط. */
export function scoreEligibleAdaptiveCandidates(
  eligible: readonly ResolvedRequestTarget[],
  complexity: TaskComplexity,
  ledger: EmpiricalRoutingLedgerSnapshot,
  policy: AdaptiveRoutingPolicy = DEFAULT_ADAPTIVE_ROUTING_POLICY
): ScoredAdaptiveCandidate[] {
  const baselineBucket =
    ledger.buckets[bucketKey(complexity, policy.baselineModelId)];
  const baselineMeanCost =
    baselineBucket &&
    baselineBucket.meteredSamples >= policy.minSamplesPerModel &&
    baselineBucket.meanCostMicroUsd !== null &&
    baselineBucket.meanCostMicroUsd > 0
      ? baselineBucket.meanCostMicroUsd
      : null;

  const observedCosts = eligible
    .map((c) => ledger.buckets[bucketKey(complexity, catalogIdFromTarget(c))]?.meanCostMicroUsd ?? null)
    .filter((v): v is number => v !== null && v > 0);
  const maxObservedCost = observedCosts.length > 0 ? Math.max(...observedCosts) : null;

  const observedLatencies = eligible
    .map((c) => ledger.buckets[bucketKey(complexity, catalogIdFromTarget(c))]?.meanLatencyMs ?? null)
    .filter((v): v is number => v !== null && v > 0);
  const maxObservedLatency =
    observedLatencies.length > 0 ? Math.max(...observedLatencies) : null;

  const scored: ScoredAdaptiveCandidate[] = eligible.map((candidate, index) => {
    const modelId = catalogIdFromTarget(candidate);
    const bucket = ledger.buckets[bucketKey(complexity, modelId)];
    const samples = bucket?.samples ?? 0;

    if (!bucket || samples < policy.minSamplesPerModel) {
      return {
        modelId,
        provider: candidate.provider,
        staticRank: index,
        samples,
        passRate: samples > 0 ? bucket.passRate : null,
        failureRate: samples > 0 ? bucket.failureRate : null,
        meanCostMicroUsd: bucket?.meanCostMicroUsd ?? null,
        meanLatencyMs: bucket?.meanLatencyMs ?? null,
        measuredCostDeltaPctVsBaseline: null,
        qualified: false,
        disqualificationReason: 'insufficient-samples',
        compositeScore: null,
      };
    }

    const measuredCostDeltaPctVsBaseline =
      baselineMeanCost !== null && bucket.meanCostMicroUsd !== null
        ? Math.round(
            ((baselineMeanCost - bucket.meanCostMicroUsd) / baselineMeanCost) * 100
          )
        : null;

    if (bucket.passRate < policy.qualityFloorPassRate) {
      return {
        modelId,
        provider: candidate.provider,
        staticRank: index,
        samples,
        passRate: bucket.passRate,
        failureRate: bucket.failureRate,
        meanCostMicroUsd: bucket.meanCostMicroUsd,
        meanLatencyMs: bucket.meanLatencyMs,
        measuredCostDeltaPctVsBaseline,
        qualified: false,
        disqualificationReason: 'quality-floor-unmet',
        compositeScore: null,
      };
    }

    if (bucket.failureRate > policy.maxFailureRate) {
      return {
        modelId,
        provider: candidate.provider,
        staticRank: index,
        samples,
        passRate: bucket.passRate,
        failureRate: bucket.failureRate,
        meanCostMicroUsd: bucket.meanCostMicroUsd,
        meanLatencyMs: bucket.meanLatencyMs,
        measuredCostDeltaPctVsBaseline,
        qualified: false,
        disqualificationReason: 'high-failure-rate',
        compositeScore: null,
      };
    }

    const costComponent =
      maxObservedCost !== null && bucket.meanCostMicroUsd !== null
        ? Math.max(0, 1 - bucket.meanCostMicroUsd / maxObservedCost)
        : 0.5;
    const latencyComponent =
      maxObservedLatency !== null && bucket.meanLatencyMs !== null
        ? Math.max(0, 1 - bucket.meanLatencyMs / maxObservedLatency)
        : 0.5;

    const compositeScore = Number(
      (
        0.55 * bucket.passRate +
        0.2 * (1 - bucket.failureRate) +
        0.15 * costComponent +
        0.1 * latencyComponent
      ).toFixed(4)
    );

    return {
      modelId,
      provider: candidate.provider,
      staticRank: index,
      samples,
      passRate: bucket.passRate,
      failureRate: bucket.failureRate,
      meanCostMicroUsd: bucket.meanCostMicroUsd,
      meanLatencyMs: bucket.meanLatencyMs,
      measuredCostDeltaPctVsBaseline,
      qualified: true,
      disqualificationReason: null,
      compositeScore,
    };
  });

  return scored.sort((a, b) => {
    if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
    if (a.compositeScore !== null && b.compositeScore !== null && b.compositeScore !== a.compositeScore) {
      return b.compositeScore - a.compositeScore;
    }
    return a.staticRank - b.staticRank;
  });
}

/** ٣ و ٤. التخطيط بوضع الظل افتراضياً أو الإطلاق المحدود مع الرجوع التلقائي للمسار الثابت. */
export function planAdaptiveRouting(params: {
  candidates: readonly ResolvedRequestTarget[];
  constraints: AdaptiveTaskConstraints;
  ledger?: EmpiricalRoutingLedgerSnapshot;
  policy?: Partial<AdaptiveRoutingPolicy>;
  capabilityOverrides?: Readonly<Record<string, Partial<ModelCapabilitySpec>>>;
}): PlannedAdaptiveRoute {
  const policy: AdaptiveRoutingPolicy = {
    ...DEFAULT_ADAPTIVE_ROUTING_POLICY,
    ...params.policy,
  };
  const ledger = params.ledger ?? getEmpiricalRoutingLedgerSnapshot();
  const staticPrimaryModelId =
    params.candidates.length > 0
      ? catalogIdFromTarget(params.candidates[0])
      : getCapabilityProfile(params.constraints.profileId).orderedModelIds[0];

  const { eligible, excluded } = filterEligibleAdaptiveCandidates(
    params.candidates,
    params.constraints,
    params.capabilityOverrides
  );
  const rankedCandidates = scoreEligibleAdaptiveCandidates(
    eligible,
    params.constraints.complexity,
    ledger,
    policy
  );

  const topQualified = rankedCandidates.find((item) => item.qualified) ?? null;
  const adaptiveSelectedModelId = topQualified?.modelId ?? null;
  const measuredCostDeltaPctVsBaseline =
    topQualified?.measuredCostDeltaPctVsBaseline ?? null;

  if (policy.mode === 'shadow') {
    return {
      mode: 'shadow',
      constraints: params.constraints,
      staticPrimaryModelId,
      adaptiveSelectedModelId,
      // وضع الظل لا يغيّر ترتيب المسار الثابت إطلاقاً (ما عدا إبقاء المرشحين كما هم)
      orderedTargets: [...params.candidates],
      excludedCandidates: excluded,
      rankedCandidates,
      preExecutionFallbackReason: null,
      baselineModelId: policy.baselineModelId,
      measuredCostDeltaPctVsBaseline,
    };
  }

  // وضع الإطلاق المحدود (`canary`): يفعَّل فقط للفئات المشمولة وعند اكتمال شروط البيانات والجودة
  if (!policy.canaryComplexities.includes(params.constraints.complexity)) {
    return {
      mode: 'canary',
      constraints: params.constraints,
      staticPrimaryModelId,
      adaptiveSelectedModelId,
      orderedTargets: [...params.candidates],
      excludedCandidates: excluded,
      rankedCandidates,
      preExecutionFallbackReason: 'out-of-canary-scope',
      baselineModelId: policy.baselineModelId,
      measuredCostDeltaPctVsBaseline,
    };
  }

  if (eligible.length === 0) {
    return {
      mode: 'canary',
      constraints: params.constraints,
      staticPrimaryModelId,
      adaptiveSelectedModelId: null,
      orderedTargets: [...params.candidates],
      excludedCandidates: excluded,
      rankedCandidates,
      preExecutionFallbackReason: 'no-eligible-candidates',
      baselineModelId: policy.baselineModelId,
      measuredCostDeltaPctVsBaseline: null,
    };
  }

  if (!topQualified) {
    const primaryDisq =
      rankedCandidates[0]?.disqualificationReason ?? 'insufficient-samples';
    return {
      mode: 'canary',
      constraints: params.constraints,
      staticPrimaryModelId,
      adaptiveSelectedModelId: null,
      orderedTargets: eligible,
      excludedCandidates: excluded,
      rankedCandidates,
      preExecutionFallbackReason: primaryDisq,
      baselineModelId: policy.baselineModelId,
      measuredCostDeltaPctVsBaseline: null,
    };
  }

  // تقديم المرشح المؤهل الأعلى، مع الإبقاء على بقية المرشحين المؤهلين خلفه كشبكة رجوع تلقائية عند فشل المزوّد
  const promotedTarget = eligible.find(
    (c) => catalogIdFromTarget(c) === topQualified.modelId
  );
  const restEligible = eligible.filter(
    (c) => catalogIdFromTarget(c) !== topQualified.modelId
  );
  const orderedTargets = promotedTarget
    ? [promotedTarget, ...restEligible]
    : [...eligible];

  return {
    mode: 'canary',
    constraints: params.constraints,
    staticPrimaryModelId,
    adaptiveSelectedModelId: topQualified.modelId,
    orderedTargets,
    excludedCandidates: excluded,
    rankedCandidates,
    preExecutionFallbackReason: null,
    baselineModelId: policy.baselineModelId,
    measuredCostDeltaPctVsBaseline,
  };
}

/** يختم سجل التدقيق بعد اكتمال الطلب الفعلي لدى المزوّد. */
export function finalizeAdaptiveRoutingAudit(
  planned: PlannedAdaptiveRoute,
  invoked: {
    invokedModelId: string;
    invokedProvider: string;
  }
): AdaptiveRoutingEvidence {
  let decisionStatus: AdaptiveDecisionStatus;
  let fallbackReason: AdaptiveFallbackReason | null = planned.preExecutionFallbackReason;

  if (planned.mode === 'shadow') {
    if (planned.adaptiveSelectedModelId === null) {
      decisionStatus = 'shadow-insufficient-data';
    } else if (planned.adaptiveSelectedModelId === planned.staticPrimaryModelId) {
      decisionStatus = 'shadow-agrees-with-static';
    } else {
      decisionStatus = 'shadow-diverges-from-static';
    }
  } else if (planned.preExecutionFallbackReason !== null) {
    decisionStatus = 'canary-fallback-to-static';
  } else if (invoked.invokedModelId !== planned.adaptiveSelectedModelId) {
    decisionStatus = 'canary-fallback-to-static';
    fallbackReason = 'upstream-provider-failover';
  } else {
    decisionStatus = 'canary-applied';
  }

  return {
    mode: planned.mode,
    taskCategory: planned.constraints.taskCategory,
    requiresToolLoop: planned.constraints.requiresToolLoop,
    requiresStructuredJson: planned.constraints.requiresStructuredJson,
    staticPrimaryModelId: planned.staticPrimaryModelId,
    shadowSelectedModelId: planned.adaptiveSelectedModelId,
    invokedModelId: invoked.invokedModelId,
    invokedProvider: invoked.invokedProvider,
    decisionStatus,
    fallbackReason,
    excludedCandidates: planned.excludedCandidates,
    baselineModelId: planned.baselineModelId,
    measuredCostDeltaPctVsBaseline: planned.measuredCostDeltaPctVsBaseline,
  };
}

// ---------------------------------------------------------------------------
// ٥. فصل المعايرة عن التقييم (`Calibration` ≠ `Unseen Holdout`)
// ---------------------------------------------------------------------------

export interface UnseenEvalCandidateOutcome {
  passed: boolean;
  failed: boolean;
  costMicroUsd: number | null;
  latencyMs: number;
}

export interface UnseenAdaptiveEvalTask {
  evalCaseId: string;
  prompt: string;
  filesCount?: number;
  estimatedInputTokens: number;
  requiresToolLoop: boolean;
  requiresStructuredJson: boolean;
  /** نتائج النماذج المرشحة على هذه المهمة غير المرئية (من تشغيل فعلي مسجّل أو حزمة Holdout خارجية). */
  outcomesByModel: Readonly<Record<string, UnseenEvalCandidateOutcome>>;
}

export interface AdaptiveSplitComparisonReport {
  disjointVerified: boolean;
  leakageCaseIds: string[];
  evidenceSource: 'deterministic-synthetic-replay' | 'external-holdout-telemetry';
  /** يُمنع دائماً ادعاء تفوق النماذج الحية من بيانات اصطناعية حتمية. */
  liveSuperiorityClaimPermitted: boolean;
  claimPermitted: boolean;
  evaluatedTasksCount: number;
  staticPassRate: number;
  adaptivePassRate: number;
  staticMeanCostMicroUsd: number | null;
  adaptiveMeanCostMicroUsd: number | null;
  measuredCostDeltaPct: number | null;
  staticMeanLatencyMs: number | null;
  adaptiveMeanLatencyMs: number | null;
  measuredLatencyDeltaPct: number | null;
}

/**
 * يقارن المسار الثابت بالموجّه التكيفي على مهام تقييم **منفصلة تماماً** عن مهام
 * المعايرة (`calibrationObservations`). أي تداخل في المعرفات يبطل صلاحية الادعاء فوراً.
 */
export function evaluateAdaptiveSplitExperiment(params: {
  calibrationObservations: readonly EmpiricalOutcomeObservation[];
  unseenEvaluationTasks: readonly UnseenAdaptiveEvalTask[];
  availableCandidates: readonly ResolvedRequestTarget[];
  evidenceSource: 'deterministic-synthetic-replay' | 'external-holdout-telemetry';
  policy?: Partial<AdaptiveRoutingPolicy>;
}): AdaptiveSplitComparisonReport {
  const ledger = buildLedgerFromObservations(params.calibrationObservations);
  const calibrationSet = new Set(ledger.calibrationCaseIds);
  const leakageCaseIds: string[] = [];

  for (const evalItem of params.unseenEvaluationTasks) {
    if (calibrationSet.has(evalItem.evalCaseId)) {
      leakageCaseIds.push(evalItem.evalCaseId);
    }
  }

  const disjointVerified = leakageCaseIds.length === 0;
  if (!disjointVerified || params.unseenEvaluationTasks.length === 0) {
    return {
      disjointVerified,
      leakageCaseIds,
      evidenceSource: params.evidenceSource,
      liveSuperiorityClaimPermitted: false,
      claimPermitted: false,
      evaluatedTasksCount: params.unseenEvaluationTasks.length,
      staticPassRate: 0,
      adaptivePassRate: 0,
      staticMeanCostMicroUsd: null,
      adaptiveMeanCostMicroUsd: null,
      measuredCostDeltaPct: null,
      staticMeanLatencyMs: null,
      adaptiveMeanLatencyMs: null,
      measuredLatencyDeltaPct: null,
    };
  }

  let staticPassed = 0;
  let adaptivePassed = 0;
  let staticCostTotal = 0;
  let staticCostCount = 0;
  let adaptiveCostTotal = 0;
  let adaptiveCostCount = 0;
  let staticLatencyTotal = 0;
  let adaptiveLatencyTotal = 0;

  for (const item of params.unseenEvaluationTasks) {
    const constraints = classifyAdaptiveTaskConstraints(item.prompt, {
      filesCount: item.filesCount ?? 0,
      estimatedInputTokens: item.estimatedInputTokens,
      requiresToolLoop: item.requiresToolLoop,
      requiresStructuredJson: item.requiresStructuredJson,
    });
    const profileOrder = getCapabilityProfile(constraints.profileId).orderedModelIds;
    const profileOrderedTargets = [...params.availableCandidates].sort((a, b) => {
      const ia = profileOrder.indexOf(catalogIdFromTarget(a));
      const ib = profileOrder.indexOf(catalogIdFromTarget(b));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const staticCandidate = profileOrderedTargets.find(
      (c) => !exceedsModelContextWindow(constraints.estimatedInputTokens, c.maxContextTokens)
    );
    const staticModelId = staticCandidate
      ? catalogIdFromTarget(staticCandidate)
      : profileOrder[0];
    const staticOutcome = item.outcomesByModel[staticModelId];

    const planned = planAdaptiveRouting({
      candidates: profileOrderedTargets,
      constraints,
      ledger,
      policy: {
        mode: 'canary',
        canaryComplexities: ['simple', 'moderate', 'complex'],
        ...params.policy,
      },
    });

    // محاكاة الرجوع التلقائي إن أخفق النموذج الأول لدى المزوّد
    let adaptiveOutcome: UnseenEvalCandidateOutcome | undefined;
    for (const target of planned.orderedTargets) {
      const candidateOutcome = item.outcomesByModel[catalogIdFromTarget(target)];
      if (candidateOutcome && !candidateOutcome.failed) {
        adaptiveOutcome = candidateOutcome;
        break;
      }
      if (!adaptiveOutcome && candidateOutcome) {
        adaptiveOutcome = candidateOutcome;
      }
    }

    if (staticOutcome?.passed) staticPassed += 1;
    if (adaptiveOutcome?.passed) adaptivePassed += 1;

    if (staticOutcome?.costMicroUsd !== null && staticOutcome?.costMicroUsd !== undefined) {
      staticCostTotal += staticOutcome.costMicroUsd;
      staticCostCount += 1;
    }
    if (adaptiveOutcome?.costMicroUsd !== null && adaptiveOutcome?.costMicroUsd !== undefined) {
      adaptiveCostTotal += adaptiveOutcome.costMicroUsd;
      adaptiveCostCount += 1;
    }

    staticLatencyTotal += staticOutcome?.latencyMs ?? 0;
    adaptiveLatencyTotal += adaptiveOutcome?.latencyMs ?? 0;
  }

  const total = params.unseenEvaluationTasks.length;
  const staticPassRate = Number((staticPassed / total).toFixed(4));
  const adaptivePassRate = Number((adaptivePassed / total).toFixed(4));
  const staticMeanCostMicroUsd =
    staticCostCount === total ? Math.round(staticCostTotal / total) : null;
  const adaptiveMeanCostMicroUsd =
    adaptiveCostCount === total ? Math.round(adaptiveCostTotal / total) : null;

  const measuredCostDeltaPct =
    staticMeanCostMicroUsd !== null &&
    adaptiveMeanCostMicroUsd !== null &&
    staticMeanCostMicroUsd > 0
      ? Math.round(
          ((staticMeanCostMicroUsd - adaptiveMeanCostMicroUsd) /
            staticMeanCostMicroUsd) *
            100
        )
      : null;

  const staticMeanLatencyMs = Math.round(staticLatencyTotal / total);
  const adaptiveMeanLatencyMs = Math.round(adaptiveLatencyTotal / total);
  const measuredLatencyDeltaPct =
    staticMeanLatencyMs > 0
      ? Math.round(
          ((staticMeanLatencyMs - adaptiveMeanLatencyMs) / staticMeanLatencyMs) *
            100
        )
      : null;

  const improvesOrMatchesQuality = adaptivePassRate >= staticPassRate;
  const improvesEfficiencyOrQuality =
    adaptivePassRate > staticPassRate ||
    (measuredCostDeltaPct !== null && measuredCostDeltaPct > 0) ||
    (measuredLatencyDeltaPct !== null && measuredLatencyDeltaPct > 0);

  const claimPermitted =
    disjointVerified && improvesOrMatchesQuality && improvesEfficiencyOrQuality;

  return {
    disjointVerified,
    leakageCaseIds,
    evidenceSource: params.evidenceSource,
    liveSuperiorityClaimPermitted:
      claimPermitted && params.evidenceSource === 'external-holdout-telemetry',
    claimPermitted,
    evaluatedTasksCount: total,
    staticPassRate,
    adaptivePassRate,
    staticMeanCostMicroUsd,
    adaptiveMeanCostMicroUsd,
    measuredCostDeltaPct,
    staticMeanLatencyMs,
    adaptiveMeanLatencyMs,
    measuredLatencyDeltaPct,
  };
}
