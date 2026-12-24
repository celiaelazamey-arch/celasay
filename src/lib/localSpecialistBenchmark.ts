/**
 * G1 — قياس الأداء المتخصص لكل فئة وتدريب/تقييم الدفعة في دورة واحدة.
 * مستخرجة حرفيًا من `localLearningLoop.ts`.
 */

import { classifyLocalTask } from '@/lib/localTaskClassification';
import {
  verifyHoldoutIsolation,
  type BatchCurationReport,
  type HoldoutLeakageFinding,
  type SpecialistHoldoutCase,
} from '@/lib/localTrainingBatch';
import { runWithNetworkEgressBlocked } from '@/lib/localLearningGuards';
import type { VerifiedExemplarMemory } from '@/lib/localExemplarMemory';
import {
  evaluatePromotion,
  type PromotionVerdict,
} from '@/lib/learningCore';
import {
  EMBEDDING_DIMENSIONS,
  computeLocalEmbedding,
} from '@/lib/semanticMemory';
import {
  ALL_LOCAL_TASK_KINDS,
  type LocalSpecialistClassifier,
  type LocalTaskKind,
  type TaskClassificationDecision,
} from '@/lib/localLearningTypes';

export interface PerCategoryRoutingMetrics {
  taskKind: LocalTaskKind;
  support: number;
  baselinePrecision: number;
  baselineRecall: number;
  baselineF1: number;
  specialistPrecision: number;
  specialistRecall: number;
  specialistF1: number;
  f1Delta: number;
  exemplarRecallSupport: number;
  exemplarRecallHitRate: number | null;
  lowConfidenceFallbackCount: number;
}

export interface BatchSpecialistTrainingReport {
  capabilityClass: 'non-generative-tool-router';
  generativeReasoningTrained: false;
  disjointVerified: boolean;
  leakageIds: string[];
  leakageFindings: HoldoutLeakageFinding[];
  promotionVerdict: PromotionVerdict;
  trainedSpecialist: LocalSpecialistClassifier | null;
  baselineHoldoutAccuracy: number;
  candidateHoldoutAccuracy: number;
  accuracyDelta: number;
  lowConfidenceFallbackRate: number;
  perCategoryMetrics: Readonly<Record<LocalTaskKind, PerCategoryRoutingMetrics>>;
}

function computeF1(tp: number, fp: number, fn: number): {
  precision: number;
  recall: number;
  f1: number;
} {
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 =
    precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
  };
}

export function evaluatePerCategoryLocalBenchmark(params: {
  cases: readonly SpecialistHoldoutCase[];
  specialist?: LocalSpecialistClassifier;
  baselineSpecialist?: LocalSpecialistClassifier;
  memory?: VerifiedExemplarMemory;
}): {
  baselineAccuracy: number;
  specialistAccuracy: number;
  lowConfidenceFallbackRate: number;
  perCategory: Record<LocalTaskKind, PerCategoryRoutingMetrics>;
} {
  const basePreds: LocalTaskKind[] = [];
  const specDecisions: TaskClassificationDecision[] = [];
  let baseHits = 0;
  let specHits = 0;
  let fallbackCount = 0;

  for (const hc of params.cases) {
    const bDec = classifyLocalTask(hc.prompt, params.baselineSpecialist);
    const sDec = classifyLocalTask(hc.prompt, params.specialist);
    basePreds.push(bDec.taskKind);
    specDecisions.push(sDec);
    if (bDec.taskKind === hc.expectedKind) baseHits += 1;
    if (sDec.taskKind === hc.expectedKind) specHits += 1;
    if (sDec.lowConfidenceFallbackApplied) fallbackCount += 1;
  }

  const perCategory = {} as Record<LocalTaskKind, PerCategoryRoutingMetrics>;
  for (const kind of ALL_LOCAL_TASK_KINDS) {
    let support = 0;
    let bTp = 0;
    let bFp = 0;
    let bFn = 0;
    let sTp = 0;
    let sFp = 0;
    let sFn = 0;
    let catFallbacks = 0;
    let exSupport = 0;
    let exHits = 0;

    params.cases.forEach((hc, idx) => {
      const expected = hc.expectedKind === kind;
      const bPred = basePreds[idx] === kind;
      const sPred = specDecisions[idx].taskKind === kind;

      if (expected) {
        support += 1;
        if (specDecisions[idx].lowConfidenceFallbackApplied) {
          catFallbacks += 1;
        }
        if (hc.expectedExemplarId && params.memory) {
          exSupport += 1;
          const matches = params.memory.recallSimilar(hc.prompt, kind, {
            topK: 1,
            minScore: 0.2,
          });
          if (matches[0]?.exemplar.exemplarId === hc.expectedExemplarId) {
            exHits += 1;
          }
        }
      }

      if (expected && bPred) bTp += 1;
      else if (!expected && bPred) bFp += 1;
      else if (expected && !bPred) bFn += 1;

      if (expected && sPred) sTp += 1;
      else if (!expected && sPred) sFp += 1;
      else if (expected && !sPred) sFn += 1;
    });

    const bStat = computeF1(bTp, bFp, bFn);
    const sStat = computeF1(sTp, sFp, sFn);

    perCategory[kind] = {
      taskKind: kind,
      support,
      baselinePrecision: bStat.precision,
      baselineRecall: bStat.recall,
      baselineF1: bStat.f1,
      specialistPrecision: sStat.precision,
      specialistRecall: sStat.recall,
      specialistF1: sStat.f1,
      f1Delta: Number((sStat.f1 - bStat.f1).toFixed(4)),
      exemplarRecallSupport: exSupport,
      exemplarRecallHitRate:
        exSupport > 0 ? Number((exHits / exSupport).toFixed(4)) : null,
      lowConfidenceFallbackCount: catFallbacks,
    };
  }

  const total = Math.max(1, params.cases.length);
  return {
    baselineAccuracy: Number((baseHits / total).toFixed(4)),
    specialistAccuracy: Number((specHits / total).toFixed(4)),
    lowConfidenceFallbackRate: Number((fallbackCount / total).toFixed(4)),
    perCategory,
  };
}

function emptyPerCategoryMetrics(): Record<LocalTaskKind, PerCategoryRoutingMetrics> {
  const out = {} as Record<LocalTaskKind, PerCategoryRoutingMetrics>;
  for (const kind of ALL_LOCAL_TASK_KINDS) {
    out[kind] = {
      taskKind: kind,
      support: 0,
      baselinePrecision: 0,
      baselineRecall: 0,
      baselineF1: 0,
      specialistPrecision: 0,
      specialistRecall: 0,
      specialistF1: 0,
      f1Delta: 0,
      exemplarRecallSupport: 0,
      exemplarRecallHitRate: null,
      lowConfidenceFallbackCount: 0,
    };
  }
  return out;
}

export function trainAndEvaluateLocalSpecialistBatch(params: {
  batch: BatchCurationReport;
  holdoutCases: readonly SpecialistHoldoutCase[];
  version: string;
  minConfidence?: number;
  minMargin?: number;
  maxStemJaccard?: number;
  maxCosineSimilarity?: number;
  baselineSpecialist?: LocalSpecialistClassifier;
  memory?: VerifiedExemplarMemory;
}): BatchSpecialistTrainingReport {
  return runWithNetworkEgressBlocked(() => {
    const isolation = verifyHoldoutIsolation(
      params.batch.acceptedCleanExamples,
      params.holdoutCases,
      {
        maxStemJaccard: params.maxStemJaccard,
        maxCosineSimilarity: params.maxCosineSimilarity,
      }
    );

    if (!isolation.disjointVerified) {
      return {
        capabilityClass: 'non-generative-tool-router' as const,
        generativeReasoningTrained: false as const,
        disjointVerified: false,
        leakageIds: isolation.leakageIds,
        leakageFindings: isolation.leakageFindings,
        promotionVerdict: 'reject' as const,
        trainedSpecialist: null,
        baselineHoldoutAccuracy: 0,
        candidateHoldoutAccuracy: 0,
        accuracyDelta: 0,
        lowConfidenceFallbackRate: 0,
        perCategoryMetrics: emptyPerCategoryMetrics(),
      };
    }

    if (!params.batch.readyForTraining || params.holdoutCases.length === 0) {
      return {
        capabilityClass: 'non-generative-tool-router' as const,
        generativeReasoningTrained: false as const,
        disjointVerified: true,
        leakageIds: [],
        leakageFindings: [],
        promotionVerdict: 'review' as const,
        trainedSpecialist: null,
        baselineHoldoutAccuracy: 0,
        candidateHoldoutAccuracy: 0,
        accuracyDelta: 0,
        lowConfidenceFallbackRate: 0,
        perCategoryMetrics: emptyPerCategoryMetrics(),
      };
    }

    const sums = new Map<LocalTaskKind, number[]>();
    for (const ex of params.batch.acceptedCleanExamples) {
      const vec = computeLocalEmbedding(ex.sanitizedPatternText);
      const cur =
        sums.get(ex.taskKind) ?? new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
        cur[i] += vec[i];
      }
      sums.set(ex.taskKind, cur);
    }

    const centroids: Partial<Record<LocalTaskKind, readonly number[]>> = {};
    for (const [kind, vec] of sums.entries()) {
      let normSq = 0;
      for (let i = 0; i < vec.length; i += 1) normSq += vec[i] * vec[i];
      const norm = Math.sqrt(normSq) || 1;
      centroids[kind] = vec.map((v) => Number((v / norm).toFixed(6)));
    }

    const candidate: LocalSpecialistClassifier = {
      version: params.version,
      capabilityClass: 'non-generative-tool-router',
      generativeReasoningTrained: false,
      trainedFromBatchSize: params.batch.acceptedCleanExamples.length,
      centroids,
      minConfidence: params.minConfidence ?? 0.2,
      minMargin: params.minMargin ?? 0.05,
    };

    const bench = evaluatePerCategoryLocalBenchmark({
      cases: params.holdoutCases,
      specialist: candidate,
      baselineSpecialist: params.baselineSpecialist,
      memory: params.memory,
    });

    const total = params.holdoutCases.length;
    const baselineHits = Math.round(bench.baselineAccuracy * total);
    const candidateHits = Math.round(bench.specialistAccuracy * total);
    const accuracyDelta = Number(
      (bench.specialistAccuracy - bench.baselineAccuracy).toFixed(4)
    );
    const regressionDelta = candidateHits - baselineHits;

    // فحص عدم حدوث تراجع في أي فئة فردية مقارنة بخط الأساس
    const zeroCategoryRegression = ALL_LOCAL_TASK_KINDS.every(
      (k) => bench.perCategory[k].f1Delta >= 0
    );

    const promotionVerdict = evaluatePromotion({
      hardRejects: [],
      testsPassed:
        bench.specialistAccuracy >= bench.baselineAccuracy &&
        zeroCategoryRegression &&
        candidateHits > 0,
      regressionDelta,
      independentPasses: candidateHits,
      safetyScore: 100,
    });

    return {
      capabilityClass: 'non-generative-tool-router' as const,
      generativeReasoningTrained: false as const,
      disjointVerified: true,
      leakageIds: [],
      leakageFindings: [],
      promotionVerdict,
      trainedSpecialist: promotionVerdict === 'promote' ? candidate : null,
      baselineHoldoutAccuracy: bench.baselineAccuracy,
      candidateHoldoutAccuracy: bench.specialistAccuracy,
      accuracyDelta,
      lowConfidenceFallbackRate: bench.lowConfidenceFallbackRate,
      perCategoryMetrics: bench.perCategory,
    };
  }).result;
}
