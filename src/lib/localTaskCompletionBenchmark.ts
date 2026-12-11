/**
 * Phase 8 — قياس إنجاز المهام محلياً من البداية للنهاية والمقارنة ثلاثية المستويات
 * (`End-to-End Local Completion Benchmark, Promotion Gate & Rollback Controller`).
 *
 * المبادئ الحاكمة:
 * 1. الفصل المسبق الإلزامي لحزمة التقييم المستقلة (`verifyHoldoutIsolation`) عن جميع
 *    بيانات تدريب الموجّه وذاكرة الأمثلة والنموذج التوليدي المحلي الصغير.
 * 2. قياس إنجاز المهمة الفعلي من البداية للنهاية (`completed`), لا دقة المصنّف وحدها،
 *    مع رصد عدد محاولات التصحيح (`repairAttempts`)، والزمن (`durationMs` / `p95`),
 *    واستهلاك الجهاز (`cpuSteps`, `memoryBytes`).
 * 3. المقارنة العادلة بين ثلاث طرق على المجموعة نفسها:
 *    - المستوى ١ (`deterministic-rules`): القواعد الحتمية وحدها.
 *    - المستوى ٢ (`memory-retrieval`): القواعد + الموجّه + الذاكرة والاسترجاع.
 *    - المستوى ٣ (`hybrid-small-generative`): المستوى ٢ + نموذج توليدي محلي صغير عند الحاجة فقط.
 * 4. حظر الترقية إلى المستوى ٣ إلا عند تحسّن إنجاز مهام جديدة، ضمن حدود موارد الجهاز،
 *    ومن دون أي تراجع في أي فئة أخرى أو مهمة سابقة، مع إتاحة الرجوع الفوري (`Rollback`).
 */

import {
  ALL_LOCAL_TASK_KINDS,
  VerifiedExemplarMemory,
  runLocalAlgorithmicTurn,
  runWithNetworkEgressBlocked,
  verifyHoldoutIsolation,
  type CuratedTrainingExample,
  type HoldoutLeakageFinding,
  type LocalAlgorithmicTurnResult,
  type LocalExecutionTier,
  type LocalGenerativeEscalationEngine,
  type LocalSolverId,
  type LocalSpecialistClassifier,
  type LocalTaskKind,
  type SpecialistHoldoutCase,
} from '@/lib/localLearningLoop';
import {
  createGenerativeEscalationEngine,
  type SanitizedGenerativeTrainingItem,
  type SmallLocalGenerativeModel,
} from '@/lib/localSmallGenerative';
import type { WorkspaceFile } from '@/types/arena';

export const ALL_EXECUTION_TIERS: readonly LocalExecutionTier[] = [
  'deterministic-rules',
  'memory-retrieval',
  'hybrid-small-generative',
] as const;

export interface EndToEndEvalCase {
  caseId: string;
  sourceGroup: string;
  expectedKind: LocalTaskKind;
  prompt: string;
  workspaceFiles: readonly WorkspaceFile[];
  /** فحص سلوكي اختياري بعد توليد الرقعة لتشغيل حلقة التصحيح الذاتي المحدودة. */
  postPatchValidator?: (nextFiles: WorkspaceFile[]) => {
    ok: boolean;
    reason?: string;
  };
  /** المرجع النهائي المستقل للحكم على إنجاز المهمة من البداية للنهاية. */
  verifyEndToEnd: (
    turn: LocalAlgorithmicTurnResult,
    originalFiles: readonly WorkspaceFile[]
  ) => {
    completed: boolean;
    reason: string;
  };
}

export interface SingleCaseTierOutcome {
  caseId: string;
  expectedKind: LocalTaskKind;
  tier: LocalExecutionTier;
  completed: boolean;
  verificationReason: string;
  solverUsed: LocalSolverId;
  status: LocalAlgorithmicTurnResult['status'];
  repairAttempts: number;
  generativeModelInvoked: boolean;
  durationMs: number;
  cpuSteps: number;
  memoryBytes: number;
  workspaceUnmutated: boolean;
}

export interface CategoryTierMetrics {
  category: LocalTaskKind;
  totalCases: number;
  completedCount: number;
  completionRate: number;
  totalRepairAttempts: number;
  repairedAndCompletedCount: number;
  meanDurationMs: number;
  meanCpuSteps: number;
  maxMemoryBytes: number;
  generativeInvocationsCount: number;
  generativeSolvedCount: number;
}

export interface TierAggregateReport {
  tier: LocalExecutionTier;
  totalCases: number;
  completedCount: number;
  completionRate: number;
  totalRepairAttempts: number;
  meanRepairAttempts: number;
  repairedAndCompletedCount: number;
  totalDurationMs: number;
  meanDurationMs: number;
  p95DurationMs: number;
  meanCpuSteps: number;
  meanMemoryBytes: number;
  maxMemoryBytes: number;
  generativeInvocationsCount: number;
  generativeSolvedCount: number;
  blockedEgressAttempts: number;
  perCategory: Record<LocalTaskKind, CategoryTierMetrics>;
  outcomes: SingleCaseTierOutcome[];
}

export interface ThreeTierComparisonReport {
  holdoutDisjointVerified: boolean;
  leakageFindings: HoldoutLeakageFinding[];
  totalHoldoutCases: number;
  tiers: Record<LocalExecutionTier, TierAggregateReport>;
}

export interface GenerativeResourceBudget {
  minNewCasesSolved: number;
  maxP95DurationMs: number;
  maxPeakMemoryBytes: number;
  maxMeanCpuSteps: number;
  maxMeanRepairAttempts: number;
}

export const DEFAULT_GENERATIVE_RESOURCE_BUDGET: Readonly<GenerativeResourceBudget> = {
  minNewCasesSolved: 3,
  maxP95DurationMs: 50,
  maxPeakMemoryBytes: 262_144,
  maxMeanCpuSteps: 120,
  maxMeanRepairAttempts: 1.0,
};

export interface GenerativePromotionReport {
  verdict: 'promote' | 'reject';
  reasons: string[];
  holdoutDisjointVerified: boolean;
  tier1CompletionRate: number;
  tier2CompletionRate: number;
  tier3CompletionRate: number;
  completionDeltaVsTier2: number;
  newCasesSolvedIds: string[];
  regressedCaseIds: string[];
  zeroCategoryRegression: boolean;
  categoryDeltasVsTier2: Record<LocalTaskKind, number>;
  withinResourceBudget: boolean;
  budgetChecks: {
    p95DurationOk: boolean;
    peakMemoryOk: boolean;
    meanCpuStepsOk: boolean;
    meanRepairsOk: boolean;
    zeroBlockedEgressOk: boolean;
  };
  rollbackAvailable: true;
}

function isGenerativeSolver(solver: LocalSolverId): boolean {
  return (
    solver === 'local-generative-patch-synthesizer' ||
    solver === 'local-generative-grounded-composer'
  );
}

function computePercentile95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Number(sorted[Math.max(0, idx)].toFixed(3));
}

function emptyCategoryMetrics(category: LocalTaskKind): CategoryTierMetrics {
  return {
    category,
    totalCases: 0,
    completedCount: 0,
    completionRate: 0,
    totalRepairAttempts: 0,
    repairedAndCompletedCount: 0,
    meanDurationMs: 0,
    meanCpuSteps: 0,
    maxMemoryBytes: 0,
    generativeInvocationsCount: 0,
    generativeSolvedCount: 0,
  };
}

function emptyTierReport(tier: LocalExecutionTier): TierAggregateReport {
  return {
    tier,
    totalCases: 0,
    completedCount: 0,
    completionRate: 0,
    totalRepairAttempts: 0,
    meanRepairAttempts: 0,
    repairedAndCompletedCount: 0,
    totalDurationMs: 0,
    meanDurationMs: 0,
    p95DurationMs: 0,
    meanCpuSteps: 0,
    meanMemoryBytes: 0,
    maxMemoryBytes: 0,
    generativeInvocationsCount: 0,
    generativeSolvedCount: 0,
    blockedEgressAttempts: 0,
    perCategory: {
      calculation: emptyCategoryMetrics('calculation'),
      'workspace-search': emptyCategoryMetrics('workspace-search'),
      'code-edit': emptyCategoryMetrics('code-edit'),
      question: emptyCategoryMetrics('question'),
      other: emptyCategoryMetrics('other'),
    },
    outcomes: [],
  };
}

function runSingleTierOnCases(params: {
  tier: LocalExecutionTier;
  cases: readonly EndToEndEvalCase[];
  memory?: VerifiedExemplarMemory;
  specialist?: LocalSpecialistClassifier;
  generativeEngine?: LocalGenerativeEscalationEngine;
  maxRepairAttempts: number;
}): TierAggregateReport {
  const outcomes: SingleCaseTierOutcome[] = [];
  let blockedEgressAttempts = 0;

  for (const c of params.cases) {
    const beforeSnapshot = JSON.stringify(c.workspaceFiles);
    const turn = runLocalAlgorithmicTurn(c.prompt, c.workspaceFiles, {
      lang: 'ar',
      tier: params.tier,
      memory: params.tier === 'deterministic-rules' ? undefined : params.memory,
      specialist:
        params.tier === 'deterministic-rules' ? undefined : params.specialist,
      generativeEngine:
        params.tier === 'hybrid-small-generative'
          ? params.generativeEngine
          : undefined,
      maxRepairAttempts: params.maxRepairAttempts,
      postPatchValidator: c.postPatchValidator,
    });
    const afterSnapshot = JSON.stringify(c.workspaceFiles);
    const workspaceUnmutated = beforeSnapshot === afterSnapshot;
    const verdict = c.verifyEndToEnd(turn, c.workspaceFiles);
    blockedEgressAttempts += turn.resources.blockedEgressAttempts;

    outcomes.push({
      caseId: c.caseId,
      expectedKind: c.expectedKind,
      tier: params.tier,
      completed: workspaceUnmutated && verdict.completed,
      verificationReason: workspaceUnmutated
        ? verdict.reason
        : 'workspace-illegally-mutated-without-approval',
      solverUsed: turn.solverUsed,
      status: turn.status,
      repairAttempts: turn.repairAttempts,
      generativeModelInvoked: turn.generativeModelInvoked,
      durationMs: turn.durationMs,
      cpuSteps: turn.resources.cpuSteps,
      memoryBytes: turn.resources.memoryBytes,
      workspaceUnmutated,
    });
  }

  const totalCases = outcomes.length;
  if (totalCases === 0) {
    return emptyTierReport(params.tier);
  }

  const perCategory = {
    calculation: emptyCategoryMetrics('calculation'),
    'workspace-search': emptyCategoryMetrics('workspace-search'),
    'code-edit': emptyCategoryMetrics('code-edit'),
    question: emptyCategoryMetrics('question'),
    other: emptyCategoryMetrics('other'),
  };

  for (const kind of ALL_LOCAL_TASK_KINDS) {
    const sub = outcomes.filter((o) => o.expectedKind === kind);
    if (sub.length === 0) continue;
    const completedSub = sub.filter((o) => o.completed).length;
    const repairsSub = sub.reduce((acc, o) => acc + o.repairAttempts, 0);
    const repairedSucceeded = sub.filter(
      (o) => o.completed && o.repairAttempts > 0
    ).length;
    const durSub = sub.reduce((acc, o) => acc + o.durationMs, 0);
    const cpuSub = sub.reduce((acc, o) => acc + o.cpuSteps, 0);
    const maxMemSub = sub.reduce((acc, o) => Math.max(acc, o.memoryBytes), 0);
    const genInv = sub.filter((o) => o.generativeModelInvoked).length;
    const genSolved = sub.filter(
      (o) => isGenerativeSolver(o.solverUsed) && o.completed
    ).length;

    perCategory[kind] = {
      category: kind,
      totalCases: sub.length,
      completedCount: completedSub,
      completionRate: Number((completedSub / sub.length).toFixed(4)),
      totalRepairAttempts: repairsSub,
      repairedAndCompletedCount: repairedSucceeded,
      meanDurationMs: Number((durSub / sub.length).toFixed(3)),
      meanCpuSteps: Number((cpuSub / sub.length).toFixed(2)),
      maxMemoryBytes: maxMemSub,
      generativeInvocationsCount: genInv,
      generativeSolvedCount: genSolved,
    };
  }

  const completedCount = outcomes.filter((o) => o.completed).length;
  const totalRepairAttempts = outcomes.reduce(
    (acc, o) => acc + o.repairAttempts,
    0
  );
  const repairedAndCompletedCount = outcomes.filter(
    (o) => o.completed && o.repairAttempts > 0
  ).length;
  const totalDurationMs = Number(
    outcomes.reduce((acc, o) => acc + o.durationMs, 0).toFixed(3)
  );
  const totalCpu = outcomes.reduce((acc, o) => acc + o.cpuSteps, 0);
  const totalMem = outcomes.reduce((acc, o) => acc + o.memoryBytes, 0);
  const maxMemoryBytes = outcomes.reduce(
    (acc, o) => Math.max(acc, o.memoryBytes),
    0
  );
  const generativeInvocationsCount = outcomes.filter(
    (o) => o.generativeModelInvoked
  ).length;
  const generativeSolvedCount = outcomes.filter(
    (o) => isGenerativeSolver(o.solverUsed) && o.completed
  ).length;

  return {
    tier: params.tier,
    totalCases,
    completedCount,
    completionRate: Number((completedCount / totalCases).toFixed(4)),
    totalRepairAttempts,
    meanRepairAttempts: Number((totalRepairAttempts / totalCases).toFixed(4)),
    repairedAndCompletedCount,
    totalDurationMs,
    meanDurationMs: Number((totalDurationMs / totalCases).toFixed(3)),
    p95DurationMs: computePercentile95(outcomes.map((o) => o.durationMs)),
    meanCpuSteps: Number((totalCpu / totalCases).toFixed(2)),
    meanMemoryBytes: Math.round(totalMem / totalCases),
    maxMemoryBytes,
    generativeInvocationsCount,
    generativeSolvedCount,
    blockedEgressAttempts,
    perCategory,
    outcomes,
  };
}

/**
 * يقارن الطرق الثلاث على نفس مجموعة التقييم المستقلة بعد التحقق الصارم من عدم التداخل مع بيانات التدريب.
 */
export function compareThreeLocalTiersOnSuite(params: {
  holdoutCases: readonly EndToEndEvalCase[];
  routerTrainingExamples?: readonly CuratedTrainingExample[];
  memory: VerifiedExemplarMemory;
  specialist?: LocalSpecialistClassifier;
  generativeTrainingItems?: readonly SanitizedGenerativeTrainingItem[];
  generativeModel: SmallLocalGenerativeModel;
  maxRepairAttempts?: number;
  maxStemJaccard?: number;
  maxCosineSimilarity?: number;
}): ThreeTierComparisonReport {
  return runWithNetworkEgressBlocked(() => {
    const unifiedTrainingSet: CuratedTrainingExample[] = [
      ...(params.routerTrainingExamples ?? []),
      ...params.memory.listAll().map((ex) => ({
        exampleId: ex.exemplarId,
        taskKind: ex.taskKind,
        sourceGroup: ex.sourceGroup ?? 'memory-default',
        sanitizedPatternText: ex.patternSummary,
        provenanceRef: ex.sourceRef,
      })),
      ...(params.generativeTrainingItems ?? []).map((item) => ({
        exampleId: item.itemId,
        taskKind: item.category,
        sourceGroup: item.sourceGroup,
        sanitizedPatternText: item.prompt,
        provenanceRef: item.provenanceRef,
      })),
    ];

    const holdoutForIsolation: SpecialistHoldoutCase[] = params.holdoutCases.map(
      (c) => ({
        holdoutId: c.caseId,
        sourceGroup: c.sourceGroup,
        prompt: c.prompt,
        expectedKind: c.expectedKind,
      })
    );

    const isolation = verifyHoldoutIsolation(
      unifiedTrainingSet,
      holdoutForIsolation,
      {
        maxStemJaccard: params.maxStemJaccard,
        maxCosineSimilarity: params.maxCosineSimilarity,
      }
    );

    if (!isolation.disjointVerified) {
      return {
        holdoutDisjointVerified: false,
        leakageFindings: isolation.leakageFindings,
        totalHoldoutCases: params.holdoutCases.length,
        tiers: {
          'deterministic-rules': emptyTierReport('deterministic-rules'),
          'memory-retrieval': emptyTierReport('memory-retrieval'),
          'hybrid-small-generative': emptyTierReport('hybrid-small-generative'),
        },
      };
    }

    const maxRepairs = params.maxRepairAttempts ?? 2;
    const genEngine = createGenerativeEscalationEngine(params.generativeModel);

    const tier1 = runSingleTierOnCases({
      tier: 'deterministic-rules',
      cases: params.holdoutCases,
      maxRepairAttempts: maxRepairs,
    });

    const tier2 = runSingleTierOnCases({
      tier: 'memory-retrieval',
      cases: params.holdoutCases,
      memory: params.memory,
      specialist: params.specialist,
      maxRepairAttempts: maxRepairs,
    });

    const tier3 = runSingleTierOnCases({
      tier: 'hybrid-small-generative',
      cases: params.holdoutCases,
      memory: params.memory,
      specialist: params.specialist,
      generativeEngine: genEngine,
      maxRepairAttempts: maxRepairs,
    });

    return {
      holdoutDisjointVerified: true,
      leakageFindings: [],
      totalHoldoutCases: params.holdoutCases.length,
      tiers: {
        'deterministic-rules': tier1,
        'memory-retrieval': tier2,
        'hybrid-small-generative': tier3,
      },
    };
  }).result;
}

/**
 * يحسم قرار ترقية المستوى التوليدي المحلي الصغير وفق الشروط الأربعة الصارمة.
 */
export function evaluateGenerativeTierPromotion(
  comparison: ThreeTierComparisonReport,
  budget: GenerativeResourceBudget = DEFAULT_GENERATIVE_RESOURCE_BUDGET
): GenerativePromotionReport {
  const reasons: string[] = [];

  const tier1 = comparison.tiers['deterministic-rules'];
  const tier2 = comparison.tiers['memory-retrieval'];
  const tier3 = comparison.tiers['hybrid-small-generative'];

  if (!comparison.holdoutDisjointVerified) {
    reasons.push('holdout-leakage-detected');
  }

  const tier1Solved = new Set(
    tier1.outcomes.filter((o) => o.completed).map((o) => o.caseId)
  );
  const tier2Solved = new Set(
    tier2.outcomes.filter((o) => o.completed).map((o) => o.caseId)
  );
  const tier3Solved = new Set(
    tier3.outcomes.filter((o) => o.completed).map((o) => o.caseId)
  );

  const priorSolved = new Set([...tier1Solved, ...tier2Solved]);
  const newCasesSolvedIds = Array.from(tier3Solved).filter(
    (id) => !priorSolved.has(id)
  );
  const regressedCaseIds = Array.from(priorSolved).filter(
    (id) => !tier3Solved.has(id)
  );

  const categoryDeltasVsTier2: Record<LocalTaskKind, number> = {
    calculation: 0,
    'workspace-search': 0,
    'code-edit': 0,
    question: 0,
    other: 0,
  };

  let zeroCategoryRegression = regressedCaseIds.length === 0;
  for (const kind of ALL_LOCAL_TASK_KINDS) {
    const delta = Number(
      (
        tier3.perCategory[kind].completionRate -
        tier2.perCategory[kind].completionRate
      ).toFixed(4)
    );
    categoryDeltasVsTier2[kind] = delta;
    if (delta < 0) {
      zeroCategoryRegression = false;
      reasons.push(`category-regression:${kind}:${delta}`);
    }
  }

  if (regressedCaseIds.length > 0) {
    reasons.push(`case-regression-detected:${regressedCaseIds.length}`);
  }

  if (
    newCasesSolvedIds.length < budget.minNewCasesSolved ||
    tier3.completionRate <= tier2.completionRate
  ) {
    reasons.push(
      `insufficient-new-completions:${newCasesSolvedIds.length}<${budget.minNewCasesSolved}`
    );
  }

  const budgetChecks = {
    p95DurationOk: tier3.p95DurationMs <= budget.maxP95DurationMs,
    peakMemoryOk: tier3.maxMemoryBytes <= budget.maxPeakMemoryBytes,
    meanCpuStepsOk: tier3.meanCpuSteps <= budget.maxMeanCpuSteps,
    meanRepairsOk: tier3.meanRepairAttempts <= budget.maxMeanRepairAttempts,
    zeroBlockedEgressOk: tier3.blockedEgressAttempts === 0,
  };

  const withinResourceBudget =
    budgetChecks.p95DurationOk &&
    budgetChecks.peakMemoryOk &&
    budgetChecks.meanCpuStepsOk &&
    budgetChecks.meanRepairsOk &&
    budgetChecks.zeroBlockedEgressOk;

  if (!budgetChecks.p95DurationOk) reasons.push('budget-exceeded:p95-duration');
  if (!budgetChecks.peakMemoryOk) reasons.push('budget-exceeded:peak-memory');
  if (!budgetChecks.meanCpuStepsOk) reasons.push('budget-exceeded:mean-cpu-steps');
  if (!budgetChecks.meanRepairsOk) reasons.push('budget-exceeded:mean-repairs');
  if (!budgetChecks.zeroBlockedEgressOk) {
    reasons.push('security-violation:blocked-egress-attempt');
  }

  const shouldPromote =
    comparison.holdoutDisjointVerified &&
    comparison.totalHoldoutCases > 0 &&
    newCasesSolvedIds.length >= budget.minNewCasesSolved &&
    tier3.completionRate > tier2.completionRate &&
    zeroCategoryRegression &&
    withinResourceBudget;

  if (shouldPromote) {
    reasons.push(
      `promoted:new-solved=${newCasesSolvedIds.length}:delta=+${(
        tier3.completionRate - tier2.completionRate
      ).toFixed(4)}`
    );
  }

  return {
    verdict: shouldPromote ? 'promote' : 'reject',
    reasons,
    holdoutDisjointVerified: comparison.holdoutDisjointVerified,
    tier1CompletionRate: tier1.completionRate,
    tier2CompletionRate: tier2.completionRate,
    tier3CompletionRate: tier3.completionRate,
    completionDeltaVsTier2: Number(
      (tier3.completionRate - tier2.completionRate).toFixed(4)
    ),
    newCasesSolvedIds,
    regressedCaseIds,
    zeroCategoryRegression,
    categoryDeltasVsTier2,
    withinResourceBudget,
    budgetChecks,
    rollbackAvailable: true,
  };
}

// ---------------------------------------------------------------------------
// متحكّم الترقية والرجوع الفوري للمسار السابق (`LocalTierController`)
// ---------------------------------------------------------------------------

export interface TierTransitionRecord {
  fromTier: LocalExecutionTier;
  toTier: LocalExecutionTier;
  action: 'init' | 'configure-memory' | 'promote-generative' | 'rollback';
  reason: string;
  timestampIso: string;
}

export class LocalTierController {
  private activeTier: LocalExecutionTier;
  private previousTier: LocalExecutionTier;
  private memory?: VerifiedExemplarMemory;
  private specialist?: LocalSpecialistClassifier;
  private generativeEngine?: LocalGenerativeEscalationEngine;
  private history: TierTransitionRecord[] = [];

  constructor(options?: {
    initialTier?: 'deterministic-rules' | 'memory-retrieval';
    memory?: VerifiedExemplarMemory;
    specialist?: LocalSpecialistClassifier;
  }) {
    const initial =
      options?.initialTier ??
      (options?.memory || options?.specialist
        ? 'memory-retrieval'
        : 'deterministic-rules');
    this.activeTier = initial;
    this.previousTier = 'deterministic-rules';
    this.memory = options?.memory;
    this.specialist = options?.specialist;
    this.history.push({
      fromTier: initial,
      toTier: initial,
      action: 'init',
      reason: 'controller-initialized-conservatively',
      timestampIso: new Date().toISOString(),
    });
  }

  getActiveTier(): LocalExecutionTier {
    return this.activeTier;
  }

  getPreviousTier(): LocalExecutionTier {
    return this.previousTier;
  }

  getHistory(): readonly TierTransitionRecord[] {
    return [...this.history];
  }

  configureMemoryTier(
    memory: VerifiedExemplarMemory,
    specialist?: LocalSpecialistClassifier
  ): void {
    const prev = this.activeTier;
    this.memory = memory;
    this.specialist = specialist;
    this.previousTier = 'deterministic-rules';
    this.activeTier = 'memory-retrieval';
    this.generativeEngine = undefined;
    this.history.push({
      fromTier: prev,
      toTier: 'memory-retrieval',
      action: 'configure-memory',
      reason: 'memory-retrieval-configured',
      timestampIso: new Date().toISOString(),
    });
  }

  promoteToGenerativeTier(params: {
    promotionReport: GenerativePromotionReport;
    generativeModel: SmallLocalGenerativeModel;
  }): { ok: boolean; activeTier: LocalExecutionTier; reason: string } {
    if (params.promotionReport.verdict !== 'promote') {
      return {
        ok: false,
        activeTier: this.activeTier,
        reason: `promotion-blocked:${params.promotionReport.reasons.join(',')}`,
      };
    }
    this.previousTier =
      this.activeTier === 'hybrid-small-generative'
        ? 'memory-retrieval'
        : this.activeTier;
    const from = this.activeTier;
    this.generativeEngine = createGenerativeEscalationEngine(
      params.generativeModel
    );
    this.activeTier = 'hybrid-small-generative';
    const reason = `promoted-with-verified-gain:${params.promotionReport.newCasesSolvedIds.length}-new-cases`;
    this.history.push({
      fromTier: from,
      toTier: 'hybrid-small-generative',
      action: 'promote-generative',
      reason,
      timestampIso: new Date().toISOString(),
    });
    return { ok: true, activeTier: this.activeTier, reason };
  }

  rollbackToPreviousTier(reason: string): {
    rolledBackFrom: LocalExecutionTier;
    activeTier: LocalExecutionTier;
    reason: string;
  } {
    const from = this.activeTier;
    const target: LocalExecutionTier =
      from === 'hybrid-small-generative'
        ? this.memory || this.specialist
          ? 'memory-retrieval'
          : 'deterministic-rules'
        : 'deterministic-rules';
    this.generativeEngine = undefined;
    this.activeTier = target;
    this.previousTier = 'deterministic-rules';
    this.history.push({
      fromTier: from,
      toTier: target,
      action: 'rollback',
      reason,
      timestampIso: new Date().toISOString(),
    });
    return {
      rolledBackFrom: from,
      activeTier: this.activeTier,
      reason,
    };
  }

  executeTurn(
    prompt: string,
    workspaceFiles: readonly WorkspaceFile[],
    options: {
      lang?: 'ar' | 'en';
      maxRepairAttempts?: number;
      maxAllowedTurnDurationMs?: number;
    } = {}
  ): LocalAlgorithmicTurnResult {
    const turn = runLocalAlgorithmicTurn(prompt, workspaceFiles, {
      lang: options.lang ?? 'ar',
      tier: this.activeTier,
      memory: this.memory,
      specialist: this.specialist,
      generativeEngine: this.generativeEngine,
      maxRepairAttempts: options.maxRepairAttempts ?? 2,
    });

    // رجوع تلقائي محافظ للمسار السابق إذا تجاوز المسار التوليدي سقف الزمن المسموح للدورة
    if (
      this.activeTier === 'hybrid-small-generative' &&
      turn.generativeModelInvoked &&
      options.maxAllowedTurnDurationMs !== undefined &&
      turn.durationMs > options.maxAllowedTurnDurationMs
    ) {
      this.rollbackToPreviousTier(
        `auto-rollback:turn-duration-${turn.durationMs}ms>${options.maxAllowedTurnDurationMs}ms`
      );
      return runLocalAlgorithmicTurn(prompt, workspaceFiles, {
        lang: options.lang ?? 'ar',
        tier: this.activeTier,
        memory: this.memory,
        specialist: this.specialist,
      });
    }

    return turn;
  }
}
