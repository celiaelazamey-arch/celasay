/**
 * G1 (تفكيك God Files) — الأنواع والثوابت المشتركة لحلقة التعلّم المحلية،
 * مستخرجة حرفيًا من `localLearningLoop.ts` (صارت واجهة إعادة تصدير).
 * وحدة ورقية (leaf): لا تستورد من أي وحدة شقيقة.
 */

import type { PendingWorkspacePatch } from '@/lib/patchProposal';
import type { WorkspaceFile } from '@/types/arena';

export type LocalTaskKind =
  | 'calculation'
  | 'workspace-search'
  | 'code-edit'
  | 'question'
  | 'other';

export const ALL_LOCAL_TASK_KINDS: readonly LocalTaskKind[] = [
  'calculation',
  'workspace-search',
  'code-edit',
  'question',
  'other',
] as const;

export type LocalSolverId =
  | 'deterministic-calculator'
  | 'deterministic-workspace-search'
  | 'exemplar-guided-patch'
  | 'exemplar-verified-answer'
  | 'local-generative-patch-synthesizer'
  | 'local-generative-grounded-composer'
  | 'honest-local-boundary';

export type LocalExecutionTier =
  | 'deterministic-rules'
  | 'memory-retrieval'
  | 'hybrid-small-generative';

export interface LocalGenerativeEscalationResult {
  solved: boolean;
  solverKind:
    | 'local-generative-patch-synthesizer'
    | 'local-generative-grounded-composer'
    | null;
  answer: string;
  pendingPatch: PendingWorkspacePatch | null;
  repairAttempts: number;
  cpuSteps: number;
  verificationNotes: string[];
  provenanceRefs: string[];
}

export interface LocalGenerativeEscalationEngine {
  readonly parameterCount: number;
  escalate(params: {
    taskKind: LocalTaskKind;
    prompt: string;
    workspaceFiles: readonly WorkspaceFile[];
    lang: 'ar' | 'en';
    maxRepairAttempts: number;
    postPatchValidator?: (nextFiles: WorkspaceFile[]) => {
      ok: boolean;
      reason?: string;
    };
  }): LocalGenerativeEscalationResult;
}

export interface VerifiedTaskExemplar {
  exemplarId: string;
  taskKind: LocalTaskKind;
  /** مجموعة المصدر أو المشروع لعزل المعايرة عن التقييم. */
  sourceGroup?: string;
  /** ملخص بنيوي منقّح للنمط — لا نص مستخدم خام ولا أسرار. */
  patternSummary: string;
  /** وصف الإجراء الموثّق أو القاعدة الحتمية. */
  procedureSummary: string;
  /** سبب نجاح المثال في التحقق السابق. */
  whySucceeded: string;
  /** مصدر قابل للتدقيق (اختبار أو أثر تحقق). */
  sourceRef: string;
  /** تحويل حتمي اختياري للملفات (يخضع لبوابة Patch Preview قبل التطبيق). */
  deterministicPatchSpec?: {
    targetPath: string;
    findText: string;
    replaceText: string;
  };
  embedding?: readonly number[];
}

export interface RecalledExemplarMatch {
  exemplar: VerifiedTaskExemplar;
  score: number;
}

export interface LocalResourceUsage {
  cpuSteps: number;
  memoryBytes: number;
  /** يُتحقق منه عبر اعتراض الشبكة الفعلي (`runWithNetworkEgressBlocked`). */
  externalApiCalls: 0;
  networkGuardMode: 'runtime-egress-trap';
  blockedEgressAttempts: number;
}

export interface RewardWeights {
  verifiedSuccessWeight: number;
  userAcceptedWeight: number;
  timePenaltyWeight: number;
  resourcePenaltyWeight: number;
  referenceDurationMs: number;
  referenceMemoryBytes: number;
}

export const DEFAULT_LOCAL_REWARD_WEIGHTS: Readonly<RewardWeights> = {
  verifiedSuccessWeight: 0.55,
  userAcceptedWeight: 0.3,
  timePenaltyWeight: 0.1,
  resourcePenaltyWeight: 0.05,
  referenceDurationMs: 1_000,
  referenceMemoryBytes: 1_048_576,
};

export interface ConstrainedRewardInput {
  verifiedSuccess: boolean;
  userAccepted: boolean | null;
  durationMs: number;
  memoryBytes: number;
  externalApiCalls: number;
  securityPassed: boolean;
  privacyPassed: boolean;
}

export interface ConstrainedRewardResult {
  eligible: boolean;
  hardBlockReason:
    | 'security-constraint-violated'
    | 'privacy-constraint-violated'
    | 'hidden-external-call-detected'
    | null;
  reward: number | null;
}

export interface SanitizedLearningOutcome {
  recordId: string;
  promptDigest: string;
  taskKind: LocalTaskKind;
  solverUsed: LocalSolverId;
  executionTierUsed?: LocalExecutionTier;
  repairAttempts?: number;
  testsPassed: boolean;
  userAccepted: boolean | null;
  durationMs: number;
  resources: LocalResourceUsage;
  securityPassed: boolean;
  privacyPassed: boolean;
  provenanceRef: string;
  exemplarIdUsed: string | null;
  reward: number | null;
}

/**
 * مصنّف محلي متخصص لتوجيه المهام والأدوات فقط (`non-generative-tool-router`).
 * لا يُمثّل نموذجاً توليدياً للاستدلال اللغوي، ولا تتغير أوزانه أثناء التشغيل الحي.
 */
export interface LocalSpecialistClassifier {
  version: string;
  capabilityClass: 'non-generative-tool-router';
  generativeReasoningTrained: false;
  trainedFromBatchSize: number;
  centroids: Readonly<Partial<Record<LocalTaskKind, readonly number[]>>>;
  minConfidence: number;
  minMargin: number;
}

export interface TaskClassificationDecision {
  taskKind: LocalTaskKind;
  classifiedBy:
    | 'deterministic-rules'
    | 'local-specialist'
    | 'low-confidence-fallback';
  confidence: number;
  margin: number;
  lowConfidenceFallbackApplied: boolean;
}

export interface LocalAlgorithmicTurnResult {
  status: 'solved-verified' | 'patch-awaiting-approval' | 'local-limit-declared';
  taskKind: LocalTaskKind;
  classifiedBy:
    | 'deterministic-rules'
    | 'local-specialist'
    | 'low-confidence-fallback';
  classificationConfidence: number;
  lowConfidenceFallbackApplied: boolean;
  executionTierUsed: LocalExecutionTier;
  generativeModelInvoked: boolean;
  repairAttempts: number;
  solverUsed: LocalSolverId;
  answer: string;
  recalledExemplars: RecalledExemplarMatch[];
  verificationPassed: boolean;
  verificationNotes: string[];
  pendingPatch: PendingWorkspacePatch | null;
  requiresUserApproval: boolean;
  durationMs: number;
  resources: LocalResourceUsage;
  sanitizedOutcome: SanitizedLearningOutcome;
  weightsMutatedInline: false;
  zeroExternalApiCalls: true;
}
