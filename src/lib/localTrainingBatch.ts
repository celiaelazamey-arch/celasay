/**
 * G1 — تنسيق دفعة التدريب الدوري + العزل الرباعي الطبقات لحزمة `holdout`.
 * مستخرجة حرفيًا من `localLearningLoop.ts`.
 */

import { scanTextForSensitiveLeakage } from '@/lib/localLearningGuards';
import {
  computeLocalEmbedding,
  cosineSimilarity,
  lightStemWord,
  normalizeForEmbedding,
} from '@/lib/semanticMemory';
import type { LocalTaskKind } from '@/lib/localLearningTypes';

// ---------------------------------------------------------------------------
// ٦. التدريب الدوري على دفعات + عزل رباعي الطبقات لحزمة `Holdout` + القياس لكل فئة
// ---------------------------------------------------------------------------

export interface CuratedTrainingExample {
  exampleId: string;
  taskKind: LocalTaskKind;
  /** معرّف المشروع أو مجموعة المصدر لمنع تسرب أمثلة من نفس المشروع إلى `holdout`. */
  sourceGroup: string;
  sanitizedPatternText: string;
  provenanceRef: string;
}

export interface BatchCurationReport {
  readyForTraining: boolean;
  reason: 'ready' | 'insufficient-verified-examples';
  acceptedCleanExamples: CuratedTrainingExample[];
  droppedUnverifiedOrRejected: number;
  droppedPrivacyOrSecurity: number;
}

export function curatePeriodicTrainingBatch(
  candidates: readonly {
    exampleId: string;
    taskKind: LocalTaskKind;
    sourceGroup?: string;
    sanitizedPatternText: string;
    testsPassed: boolean;
    userAccepted: boolean | null;
    securityPassed: boolean;
    privacyPassed: boolean;
    provenanceRef: string;
  }[],
  options: { minExamplesRequired?: number } = {}
): BatchCurationReport {
  const minRequired = options.minExamplesRequired ?? 6;
  const acceptedCleanExamples: CuratedTrainingExample[] = [];
  let droppedUnverifiedOrRejected = 0;
  let droppedPrivacyOrSecurity = 0;
  const seenIds = new Set<string>();

  for (const item of candidates) {
    if (!item.securityPassed || !item.privacyPassed) {
      droppedPrivacyOrSecurity += 1;
      continue;
    }
    const textGuard = scanTextForSensitiveLeakage([
      item.sanitizedPatternText,
      item.provenanceRef,
    ]);
    if (!textGuard.clean) {
      droppedPrivacyOrSecurity += 1;
      continue;
    }
    if (!item.testsPassed || item.userAccepted !== true) {
      droppedUnverifiedOrRejected += 1;
      continue;
    }
    if (seenIds.has(item.exampleId)) continue;
    seenIds.add(item.exampleId);
    acceptedCleanExamples.push({
      exampleId: item.exampleId,
      taskKind: item.taskKind,
      sourceGroup: (item.sourceGroup || 'default-source').trim(),
      sanitizedPatternText: item.sanitizedPatternText,
      provenanceRef: item.provenanceRef,
    });
  }

  const readyForTraining = acceptedCleanExamples.length >= minRequired;
  return {
    readyForTraining,
    reason: readyForTraining ? 'ready' : 'insufficient-verified-examples',
    acceptedCleanExamples,
    droppedUnverifiedOrRejected,
    droppedPrivacyOrSecurity,
  };
}

export interface SpecialistHoldoutCase {
  holdoutId: string;
  /** مجموعة المصدر أو المشروع الخاصة بحالة التقييم (يجب ألا تتقاطع مع أي مجموعة تدريب). */
  sourceGroup?: string;
  prompt: string;
  expectedKind: LocalTaskKind;
  expectedExemplarId?: string;
}

export type HoldoutLeakageReason =
  | 'exact-id-overlap'
  | 'same-project-or-source-group'
  | 'stem-near-duplicate'
  | 'semantic-near-duplicate';

export interface HoldoutLeakageFinding {
  holdoutId: string;
  matchedExampleId: string;
  reason: HoldoutLeakageReason;
  similarityScore: number;
}

function stemJaccardSimilarity(a: string, b: string): number {
  const setA = new Set(
    normalizeForEmbedding(a)
      .split(' ')
      .filter((w) => w.length > 2)
      .map(lightStemWord)
  );
  const setB = new Set(
    normalizeForEmbedding(b)
      .split(' ')
      .filter((w) => w.length > 2)
      .map(lightStemWord)
  );
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? Number((intersection / union).toFixed(4)) : 0;
}

export function verifyHoldoutIsolation(
  trainingExamples: readonly CuratedTrainingExample[],
  holdoutCases: readonly SpecialistHoldoutCase[],
  thresholds: {
    maxStemJaccard?: number;
    maxCosineSimilarity?: number;
  } = {}
): {
  disjointVerified: boolean;
  leakageIds: string[];
  leakageFindings: HoldoutLeakageFinding[];
} {
  const maxStemJaccard = thresholds.maxStemJaccard ?? 0.55;
  const maxCosine = thresholds.maxCosineSimilarity ?? 0.82;
  const leakageFindings: HoldoutLeakageFinding[] = [];
  const leakedHoldoutSet = new Set<string>();

  const trainPrepared = trainingExamples.map((ex) => ({
    ex,
    vec: computeLocalEmbedding(ex.sanitizedPatternText),
  }));

  for (const hc of holdoutCases) {
    const hcVec = computeLocalEmbedding(hc.prompt);
    const hcGroup = hc.sourceGroup?.trim();

    for (const { ex, vec } of trainPrepared) {
      if (hc.holdoutId === ex.exampleId) {
        leakedHoldoutSet.add(hc.holdoutId);
        leakageFindings.push({
          holdoutId: hc.holdoutId,
          matchedExampleId: ex.exampleId,
          reason: 'exact-id-overlap',
          similarityScore: 1,
        });
        continue;
      }

      if (hcGroup && hcGroup === ex.sourceGroup) {
        leakedHoldoutSet.add(hc.holdoutId);
        leakageFindings.push({
          holdoutId: hc.holdoutId,
          matchedExampleId: ex.exampleId,
          reason: 'same-project-or-source-group',
          similarityScore: 1,
        });
        continue;
      }

      const stemSim = stemJaccardSimilarity(hc.prompt, ex.sanitizedPatternText);
      if (stemSim > maxStemJaccard) {
        leakedHoldoutSet.add(hc.holdoutId);
        leakageFindings.push({
          holdoutId: hc.holdoutId,
          matchedExampleId: ex.exampleId,
          reason: 'stem-near-duplicate',
          similarityScore: stemSim,
        });
        continue;
      }

      const cosSim = Number(cosineSimilarity(hcVec, vec).toFixed(4));
      if (cosSim > maxCosine) {
        leakedHoldoutSet.add(hc.holdoutId);
        leakageFindings.push({
          holdoutId: hc.holdoutId,
          matchedExampleId: ex.exampleId,
          reason: 'semantic-near-duplicate',
          similarityScore: cosSim,
        });
      }
    }
  }

  return {
    disjointVerified: leakageFindings.length === 0,
    leakageIds: Array.from(leakedHoldoutSet),
    leakageFindings,
  };
}
