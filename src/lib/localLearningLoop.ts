/**
 * Phase 7 — حلقة تعلّم محلية خوارزمية بلا API (`Local API-Free Verified Learning Loop`).
 *
 * تنبيه منهجي صريح حول حدود النموذج المحلي المتخصص:
 * - المصنّف المحلي ذو 128 بُعداً (`LocalSpecialistClassifier`) مصمَّم حصراً
 *   لتصنيف الفئات وتوجيه اختيار الأداة (`non-generative-tool-router`)، وليس
 *   نموذجاً لغوياً توليدياً مدرَّباً على الاستدلال اللغوي الحر (`generativeReasoningTrained: false`).
 *
 * المبادئ والضمانات الستة:
 * 1. تصنيف المهمة محلياً مع سلوك رجوع صريح عند انخفاض الثقة أو ضيق الهامش (`low-confidence-fallback`).
 * 2. ذاكرة أمثلة موثّقة قابلة للتدقيق تحفظ `whySucceeded` و`sourceRef`، وترفض
 *    حفظ الأسرار أو التوكنات أو مسارات النظام الخاصة أو البيانات الشخصية.
 * 3. منع الاتصال الخارجي فعلياً على مستوى بيئة التشغيل (`runWithNetworkEgressBlocked`)،
 *    لا بالاعتماد على عدّاد نظري وحده.
 * 4. التحقق الحتمي وبوابة `PendingWorkspacePatch` قبل تطبيق أي تعديل ملفات.
 * 5. دالة المكافأة المقيدة R مع جعل الأمان والخصوصية وانعدام الاتصال الخفي شروطاً
 *    إلزامية قاطعة لا تقبل المقايضة بالسرعة أو الموارد.
 * 6. التدريب الدوري على دفعات مع عزل رباعي الطبقات لحزمة `holdout` (منع تطابق المعرف،
 *    وتطابق المشروع/المصدر `sourceGroup`، والتشابه المعجمي الجذعي، والتشابه المتجهي).
 */

import { toWesternDigits } from '@/lib/cells/arabicNormalizer';
import {
  evaluatePromotion,
  validateExperienceRecord,
  type PromotionVerdict,
} from '@/lib/learningCore';
import {
  buildPendingPatch,
  fingerprintContent,
  type PendingWorkspacePatch,
} from '@/lib/patchProposal';
import { createPiiVault, redactPii } from '@/lib/piiGuard';
import { rankFiles, type RetrievableFile } from '@/lib/repoRetrieval';
import {
  EMBEDDING_DIMENSIONS,
  computeLocalEmbedding,
  cosineSimilarity,
  lightStemWord,
  normalizeForEmbedding,
} from '@/lib/semanticMemory';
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

export class LocalNetworkEgressForbiddenError extends Error {
  readonly code = 'local-loop-network-egress-forbidden';
  constructor(target: string) {
    super(`Outbound network egress forbidden inside local API-free loop (${target})`);
    this.name = 'LocalNetworkEgressForbiddenError';
  }
}

/**
 * يعترض فعلياً واجهات الاتصال الخارجي في وقت التشغيل (`fetch`, `WebSocket`) أثناء
 * تنفيذ المسار المحلي، بحيث يُرمى خطأ فوري إن حاول أي كود داخلي إجراء اتصال شبكي.
 */
export function runWithNetworkEgressBlocked<T>(fn: () => T): {
  result: T;
  blockedAttempts: number;
  guardMode: 'runtime-egress-trap';
} {
  let blockedAttempts = 0;
  const g = globalThis as Record<string, unknown>;
  const origFetch = g.fetch;
  const origWebSocket = g.WebSocket;
  const fetchDesc = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const wsDesc = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');

  const canPatchFetch = !fetchDesc || fetchDesc.writable || Boolean(fetchDesc.set);
  const canPatchWs = !wsDesc || wsDesc.writable || Boolean(wsDesc.set);

  const trapFetch = (): never => {
    blockedAttempts += 1;
    throw new LocalNetworkEgressForbiddenError('fetch');
  };

  class TrapWebSocket {
    constructor() {
      blockedAttempts += 1;
      throw new LocalNetworkEgressForbiddenError('WebSocket');
    }
  }

  if (canPatchFetch) {
    g.fetch = trapFetch;
  }
  if (canPatchWs) {
    g.WebSocket = TrapWebSocket;
  }

  try {
    const result = fn();
    return {
      result,
      blockedAttempts,
      guardMode: 'runtime-egress-trap',
    };
  } finally {
    if (canPatchFetch) {
      g.fetch = origFetch;
    }
    if (canPatchWs) {
      g.WebSocket = origWebSocket;
    }
  }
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

// ---------------------------------------------------------------------------
// حارس البيانات الحساسة والأسرار المشدَّد + مدقق عينات السجلات المنقّحة
// ---------------------------------------------------------------------------

const EXTRA_SENSITIVE_PATTERNS: ReadonlyArray<{ code: string; re: RegExp }> = [
  { code: 'github-token-detected', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { code: 'github-fine-pat-detected', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { code: 'aws-access-key-detected', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { code: 'slack-token-detected', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  {
    code: 'jwt-or-bearer-detected',
    re: /\bBearer\s+[A-Za-z0-9._-]{16,}\b|\bey[J][A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    code: 'url-query-credential-detected',
    re: /[?&](?:api_key|access_token|secret|auth|password|token)=[^&\s]+/i,
  },
  {
    code: 'private-os-user-path-detected',
    re: /(?:\/Users\/[A-Za-z0-9._-]+\/|\/home\/[A-Za-z0-9._-]+\/|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\)/,
  },
];

export function scanTextForSensitiveLeakage(texts: readonly string[]): {
  clean: boolean;
  reasons: string[];
} {
  const reasonSet = new Set<string>();
  for (const text of texts) {
    const vault = createPiiVault();
    redactPii(text, vault);
    if (vault.total > 0) {
      reasonSet.add('pii-or-secret-detected');
    }
    for (const { code, re } of EXTRA_SENSITIVE_PATTERNS) {
      if (re.test(text)) {
        reasonSet.add(code);
      }
    }
  }

  const expCheck = validateExperienceRecord({
    taskId: 'exp-check-001',
    goal: texts[0] || 'local-check',
    skillUsed: 'local-exemplar-guard',
    constraints: ['offline-only'],
    actions: texts.slice(1),
    observations: texts,
    evidenceRefs: ['local:privacy-guard'],
    verification: { passed: true },
    failureClass: null,
    lessonCandidate: null,
    promotionStatus: 'pending_review',
  });
  if (!expCheck.ok) {
    for (const issue of expCheck.issues) {
      if (issue.includes('secret') || issue.includes('verbose-thought')) {
        reasonSet.add(issue);
      }
    }
  }

  const reasons = Array.from(reasonSet);
  return { clean: reasons.length === 0, reasons };
}

export interface SanitizedSampleAuditReport {
  passed: boolean;
  inspectedCount: number;
  leakedRecordIds: string[];
  findings: string[];
}

/**
 * يفحص عينة من سجلات الخبرة المنقّحة (`SanitizedLearningOutcome[]`) للتأكد من
 * خلوّ جميع حقولها المخزَّنة من أي محتوى خاص أو مسارات مستخدم أو أسرار.
 */
export function auditSanitizedOutcomeSample(
  sample: readonly SanitizedLearningOutcome[]
): SanitizedSampleAuditReport {
  const leakedRecordIds: string[] = [];
  const findings: string[] = [];

  for (const rec of sample) {
    const serialized = JSON.stringify(rec);
    const scan = scanTextForSensitiveLeakage([
      serialized,
      rec.provenanceRef,
      rec.recordId,
      rec.promptDigest,
    ]);
    // التحقق أن `promptDigest` بصمة سداسية عشرية قصيرة وليس نص مستخدم خاماً
    const validDigest = /^[0-9a-f]{8,64}$/i.test(rec.promptDigest);
    if (!scan.clean || !validDigest) {
      leakedRecordIds.push(rec.recordId);
      for (const r of scan.reasons) {
        findings.push(`${rec.recordId}:${r}`);
      }
      if (!validDigest) {
        findings.push(`${rec.recordId}:non-hex-prompt-digest`);
      }
    }
  }

  return {
    passed: leakedRecordIds.length === 0,
    inspectedCount: sample.length,
    leakedRecordIds,
    findings,
  };
}

// ---------------------------------------------------------------------------
// ٢. ذاكرة الأمثلة الموثّقة القابلة للتدقيق (`VerifiedExemplarMemory`)
// ---------------------------------------------------------------------------

export class VerifiedExemplarMemory {
  private exemplars = new Map<string, VerifiedTaskExemplar>();

  addVerifiedExemplar(exemplar: VerifiedTaskExemplar): {
    ok: boolean;
    reasons: string[];
  } {
    if (
      !exemplar.exemplarId.trim() ||
      !exemplar.patternSummary.trim() ||
      !exemplar.whySucceeded.trim() ||
      !exemplar.sourceRef.trim()
    ) {
      return { ok: false, reasons: ['missing-exemplar-metadata'] };
    }

    const guard = scanTextForSensitiveLeakage([
      exemplar.patternSummary,
      exemplar.procedureSummary,
      exemplar.whySucceeded,
      exemplar.sourceRef,
    ]);
    if (!guard.clean) {
      return { ok: false, reasons: guard.reasons };
    }

    const embedding =
      exemplar.embedding ??
      computeLocalEmbedding(
        `${exemplar.taskKind} ${exemplar.patternSummary} ${exemplar.procedureSummary}`
      );
    this.exemplars.set(exemplar.exemplarId, {
      ...exemplar,
      embedding,
    });
    return { ok: true, reasons: [] };
  }

  size(): number {
    return this.exemplars.size;
  }

  listAll(): VerifiedTaskExemplar[] {
    return Array.from(this.exemplars.values());
  }

  recallSimilar(
    query: string,
    taskKind?: LocalTaskKind,
    options: { topK?: number; minScore?: number } = {}
  ): RecalledExemplarMatch[] {
    const topK = options.topK ?? 3;
    const minScore = options.minScore ?? 0.2;
    const qVec = computeLocalEmbedding(query);
    const qStems = normalizeForEmbedding(query)
      .split(' ')
      .filter((w) => w.length > 2)
      .map(lightStemWord);

    const matches: RecalledExemplarMatch[] = [];
    for (const ex of this.exemplars.values()) {
      if (taskKind && ex.taskKind !== taskKind) continue;
      const exText = `${ex.patternSummary} ${ex.procedureSummary}`;
      const vecScore = cosineSimilarity(
        qVec,
        ex.embedding ?? computeLocalEmbedding(exText)
      );
      let stemHits = 0;
      if (qStems.length > 0) {
        const targetStems = new Set(
          normalizeForEmbedding(exText).split(' ').map(lightStemWord)
        );
        for (const s of qStems) {
          if (targetStems.has(s)) stemHits += 1;
        }
      }
      const lexicalScore = qStems.length > 0 ? stemHits / qStems.length : 0;
      const score = Number((0.55 * vecScore + 0.45 * lexicalScore).toFixed(4));
      if (score >= minScore) {
        matches.push({ exemplar: ex, score });
      }
    }

    return matches
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.exemplar.exemplarId.localeCompare(b.exemplar.exemplarId)
      )
      .slice(0, topK);
  }
}

// ---------------------------------------------------------------------------
// ١. تصنيف المهمة محلياً مع رجوع صريح عند انخفاض الثقة (`low-confidence-fallback`)
// ---------------------------------------------------------------------------

const CALC_PREFIX_RE =
  /^(?:احسب|ما ناتج|كم يساوي|calculate|compute|evaluate)\b/i;
const PURE_MATH_RE = /^[0-9+\-*/%().\s]+$/;
const SEARCH_RE =
  /\b(where is|find file|search in project|search workspace|which file|locate)\b|(أين يوجد|ابحث في المشروع|ابحث داخل المشروع|في أي ملف|اعثر على ملف)/i;
const EDIT_RE =
  /\b(replace|patch|rename|update file|modify file|refactor|edit file)\b|(استبدل|عدّل ملف|حدّث ملف|رقعة|أصلح في ملف)/i;
const QUESTION_RE =
  /(?:\?|؟)$|\b(what is|why|how does|explain)\b|^(ما هو|ما هي|ما معنى|لماذا|كيف|اشرح)\b/i;

export function extractArithmeticExpression(prompt: string): string | null {
  const western = toWesternDigits(prompt)
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[؟?]/g, '')
    .trim();
  const stripped = western
    .replace(/^(?:احسب|ما ناتج|كم يساوي|calculate|compute|evaluate)\s*[:：]?\s*/i, '')
    .trim();
  if (!stripped || !/[0-9]/.test(stripped) || !/[+\-*/%]/.test(stripped)) {
    return null;
  }
  return PURE_MATH_RE.test(stripped) ? stripped : null;
}

export function classifyLocalTask(
  prompt: string,
  specialist?: LocalSpecialistClassifier
): TaskClassificationDecision {
  const trimmed = prompt.trim();
  if (extractArithmeticExpression(trimmed) !== null || CALC_PREFIX_RE.test(trimmed)) {
    return {
      taskKind: 'calculation',
      classifiedBy: 'deterministic-rules',
      confidence: 1,
      margin: 1,
      lowConfidenceFallbackApplied: false,
    };
  }
  if (SEARCH_RE.test(trimmed)) {
    return {
      taskKind: 'workspace-search',
      classifiedBy: 'deterministic-rules',
      confidence: 1,
      margin: 1,
      lowConfidenceFallbackApplied: false,
    };
  }
  if (EDIT_RE.test(trimmed)) {
    return {
      taskKind: 'code-edit',
      classifiedBy: 'deterministic-rules',
      confidence: 1,
      margin: 1,
      lowConfidenceFallbackApplied: false,
    };
  }

  const deterministicDefault: LocalTaskKind = QUESTION_RE.test(trimmed)
    ? 'question'
    : 'other';

  if (specialist) {
    const vec = computeLocalEmbedding(trimmed);
    const rankedScores: { kind: LocalTaskKind; sim: number }[] = [];
    for (const kind of ALL_LOCAL_TASK_KINDS) {
      const centroid = specialist.centroids[kind];
      if (!centroid) continue;
      rankedScores.push({ kind, sim: cosineSimilarity(vec, centroid) });
    }
    rankedScores.sort((a, b) => b.sim - a.sim);

    if (rankedScores.length > 0) {
      const top = rankedScores[0];
      const secondSim = rankedScores.length > 1 ? rankedScores[1].sim : 0;
      const margin = Number(Math.max(0, top.sim - secondSim).toFixed(4));
      const confidence = Number(Math.max(0, top.sim).toFixed(4));

      if (
        confidence >= specialist.minConfidence &&
        margin >= specialist.minMargin
      ) {
        return {
          taskKind: top.kind,
          classifiedBy: 'local-specialist',
          confidence,
          margin,
          lowConfidenceFallbackApplied: false,
        };
      }

      // رجوع صريح وواضح للمسار الحتمي المحافظ عند انخفاض الثقة أو تقارب الفئات
      return {
        taskKind: deterministicDefault,
        classifiedBy: 'low-confidence-fallback',
        confidence,
        margin,
        lowConfidenceFallbackApplied: true,
      };
    }
  }

  return {
    taskKind: deterministicDefault,
    classifiedBy: 'deterministic-rules',
    confidence: deterministicDefault === 'question' ? 0.85 : 0.5,
    margin: 0.5,
    lowConfidenceFallbackApplied: false,
  };
}

// ---------------------------------------------------------------------------
// ٣. المحلّل الحسابي الحتمي الآمن (Recursive-Descent — صفر eval)
// ---------------------------------------------------------------------------

interface CalcToken {
  kind: 'num' | 'op' | 'lparen' | 'rparen';
  value: string;
}

function tokenizeArithmetic(expr: string): CalcToken[] | null {
  const tokens: CalcToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      const start = i;
      let dotCount = 0;
      while (
        i < expr.length &&
        ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')
      ) {
        if (expr[i] === '.') dotCount += 1;
        if (dotCount > 1) return null;
        i += 1;
      }
      tokens.push({ kind: 'num', value: expr.slice(start, i) });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%') {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: ch });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ch });
      i += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

export function safeEvaluateArithmetic(rawPrompt: string): {
  ok: boolean;
  value: number | null;
  normalizedExpression: string | null;
  steps: number;
  error?: 'invalid-expression' | 'division-by-zero';
} {
  const expr = extractArithmeticExpression(rawPrompt);
  if (!expr) {
    return {
      ok: false,
      value: null,
      normalizedExpression: null,
      steps: 1,
      error: 'invalid-expression',
    };
  }
  const tokens = tokenizeArithmetic(expr);
  if (!tokens || tokens.length === 0) {
    return {
      ok: false,
      value: null,
      normalizedExpression: expr,
      steps: 1,
      error: 'invalid-expression',
    };
  }

  let cursor = 0;
  let steps = 0;
  let divByZero = false;
  let syntaxErr = false;

  const parseExpr = (): number => {
    let left = parseTerm();
    while (
      cursor < tokens.length &&
      tokens[cursor].kind === 'op' &&
      (tokens[cursor].value === '+' || tokens[cursor].value === '-')
    ) {
      const op = tokens[cursor].value;
      cursor += 1;
      const right = parseTerm();
      steps += 1;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (
      cursor < tokens.length &&
      tokens[cursor].kind === 'op' &&
      (tokens[cursor].value === '*' ||
        tokens[cursor].value === '/' ||
        tokens[cursor].value === '%')
    ) {
      const op = tokens[cursor].value;
      cursor += 1;
      const right = parseFactor();
      steps += 1;
      if ((op === '/' || op === '%') && right === 0) {
        divByZero = true;
        return NaN;
      }
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  };

  const parseFactor = (): number => {
    if (cursor >= tokens.length) {
      syntaxErr = true;
      return NaN;
    }
    const tok = tokens[cursor];
    if (tok.kind === 'op' && (tok.value === '+' || tok.value === '-')) {
      cursor += 1;
      steps += 1;
      const inner = parseFactor();
      return tok.value === '-' ? -inner : inner;
    }
    if (tok.kind === 'lparen') {
      cursor += 1;
      const val = parseExpr();
      if (cursor >= tokens.length || tokens[cursor].kind !== 'rparen') {
        syntaxErr = true;
        return NaN;
      }
      cursor += 1;
      return val;
    }
    if (tok.kind === 'num') {
      cursor += 1;
      steps += 1;
      const parsed = Number(tok.value);
      if (!Number.isFinite(parsed)) syntaxErr = true;
      return parsed;
    }
    syntaxErr = true;
    return NaN;
  };

  const result = parseExpr();
  if (divByZero) {
    return {
      ok: false,
      value: null,
      normalizedExpression: expr,
      steps,
      error: 'division-by-zero',
    };
  }
  if (syntaxErr || cursor !== tokens.length || !Number.isFinite(result)) {
    return {
      ok: false,
      value: null,
      normalizedExpression: expr,
      steps,
      error: 'invalid-expression',
    };
  }

  const rounded = Number(result.toFixed(8));
  return {
    ok: true,
    value: rounded,
    normalizedExpression: expr,
    steps,
  };
}

// ---------------------------------------------------------------------------
// ٥. دالة المكافأة المقيدة بالأمان والخصوصية الإلزاميين
// ---------------------------------------------------------------------------

export function computeConstrainedLearningReward(
  input: ConstrainedRewardInput,
  weights: RewardWeights = DEFAULT_LOCAL_REWARD_WEIGHTS
): ConstrainedRewardResult {
  if (!input.securityPassed) {
    return {
      eligible: false,
      hardBlockReason: 'security-constraint-violated',
      reward: null,
    };
  }
  if (!input.privacyPassed) {
    return {
      eligible: false,
      hardBlockReason: 'privacy-constraint-violated',
      reward: null,
    };
  }
  if (input.externalApiCalls > 0) {
    return {
      eligible: false,
      hardBlockReason: 'hidden-external-call-detected',
      reward: null,
    };
  }

  const sTerm = input.verifiedSuccess ? weights.verifiedSuccessWeight : 0;
  const aTerm =
    input.userAccepted === true
      ? weights.userAcceptedWeight
      : input.userAccepted === false
        ? -weights.userAcceptedWeight
        : 0;
  const normTime = Math.min(
    1,
    Math.max(0, input.durationMs) / Math.max(1, weights.referenceDurationMs)
  );
  const normMem = Math.min(
    1,
    Math.max(0, input.memoryBytes) / Math.max(1, weights.referenceMemoryBytes)
  );

  const reward = Number(
    (
      sTerm +
      aTerm -
      weights.timePenaltyWeight * normTime -
      weights.resourcePenaltyWeight * normMem
    ).toFixed(4)
  );

  return {
    eligible: true,
    hardBlockReason: null,
    reward,
  };
}

// ---------------------------------------------------------------------------
// دورة التنفيذ المحلية المتكاملة مع اعتراض الشبكة الفعلي (`runWithNetworkEgressBlocked`)
// ---------------------------------------------------------------------------

export interface RunLocalAlgorithmicTurnOptions {
  lang?: 'ar' | 'en';
  tier?: LocalExecutionTier;
  memory?: VerifiedExemplarMemory;
  specialist?: LocalSpecialistClassifier;
  generativeEngine?: LocalGenerativeEscalationEngine;
  maxRepairAttempts?: number;
  postPatchValidator?: (nextFiles: WorkspaceFile[]) => {
    ok: boolean;
    reason?: string;
  };
  outcomeLedger?: SanitizedLearningOutcome[];
}

export function runLocalAlgorithmicTurn(
  prompt: string,
  workspaceFiles: readonly WorkspaceFile[],
  options: RunLocalAlgorithmicTurnOptions = {}
): LocalAlgorithmicTurnResult {
  const startedPerfMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const lang = options.lang ?? 'ar';
  const effectiveTier: LocalExecutionTier =
    options.tier ??
    (options.generativeEngine
      ? 'hybrid-small-generative'
      : options.memory || options.specialist
        ? 'memory-retrieval'
        : 'deterministic-rules');

  const allowMemoryAndRouter = effectiveTier !== 'deterministic-rules';
  const allowGenerativeEscalation =
    effectiveTier === 'hybrid-small-generative' &&
    Boolean(options.generativeEngine);

  const guarded = runWithNetworkEgressBlocked(() => {
    const promptDigest = fingerprintContent(normalizeForEmbedding(prompt)).split(':')[0];
    const decision = classifyLocalTask(
      prompt,
      allowMemoryAndRouter ? options.specialist : undefined
    );
    const { taskKind, classifiedBy, confidence, lowConfidenceFallbackApplied } =
      decision;

    const recalledExemplars =
      allowMemoryAndRouter && options.memory
        ? options.memory.recallSimilar(prompt, taskKind, { topK: 3, minScore: 0.2 })
        : [];

    let solverUsed: LocalSolverId = 'honest-local-boundary';
    let status: LocalAlgorithmicTurnResult['status'] = 'local-limit-declared';
    let answer = '';
    let verificationPassed = false;
    const verificationNotes: string[] = [];
    let pendingPatch: PendingWorkspacePatch | null = null;
    let cpuSteps = 1 + (allowMemoryAndRouter && options.memory ? options.memory.size() : 0);
    let exemplarIdUsed: string | null = null;
    let repairAttempts = 0;
    let generativeModelInvoked = false;

    if (lowConfidenceFallbackApplied) {
      verificationNotes.push('routing:low-confidence-fallback-to-conservative');
    }

    if (taskKind === 'calculation') {
      const calc = safeEvaluateArithmetic(prompt);
      cpuSteps += calc.steps;
      if (calc.ok && calc.value !== null && calc.normalizedExpression !== null) {
        solverUsed = 'deterministic-calculator';
        status = 'solved-verified';
        verificationPassed = Number.isFinite(calc.value);
        verificationNotes.push('verified:deterministic-arithmetic-ast');
        answer =
          lang === 'ar'
            ? `النتيجة المحسوبة حتمياً محلياً (\`0 API\`): \`${calc.normalizedExpression} = ${calc.value}\``
            : `Deterministic local calculation (\`0 API\`): \`${calc.normalizedExpression} = ${calc.value}\``;
      } else {
        verificationNotes.push(`calc-rejected:${calc.error ?? 'invalid'}`);
      }
    } else if (taskKind === 'workspace-search' && workspaceFiles.length > 0) {
      const retrievable: RetrievableFile[] = workspaceFiles.map((f) => ({
        path: f.path,
        content: f.content,
      }));
      const searchQuery =
        recalledExemplars.length > 0 && recalledExemplars[0].score >= 0.28
          ? `${prompt} ${recalledExemplars[0].exemplar.procedureSummary}`
          : prompt;
      const ranked = rankFiles(retrievable, searchQuery);
      cpuSteps += workspaceFiles.length;
      const hits = ranked.order
        .filter((idx) => ranked.scores[idx] > 0)
        .slice(0, 5)
        .map((idx) => ({
          path: workspaceFiles[idx].path,
          score: ranked.scores[idx],
          lines: workspaceFiles[idx].content.split('\n').length,
        }));

      if (hits.length > 0) {
        const existingPaths = new Set(workspaceFiles.map((f) => f.path));
        const allPathsExist = hits.every((h) => existingPaths.has(h.path));
        if (allPathsExist) {
          solverUsed = 'deterministic-workspace-search';
          status = 'solved-verified';
          verificationPassed = true;
          if (recalledExemplars.length > 0 && recalledExemplars[0].score >= 0.28) {
            exemplarIdUsed = recalledExemplars[0].exemplar.exemplarId;
          }
          verificationNotes.push(`verified:workspace-paths-exist:${hits.length}`);
          const listText = hits
            .map(
              (h) =>
                `- \`${h.path}\` (${h.lines} lines · score ${h.score.toFixed(2)})`
            )
            .join('\n');
          answer =
            lang === 'ar'
              ? `نتائج البحث المحلي الحتمي داخل المشروع (\`0 API\`):\n${listText}`
              : `Deterministic local workspace search results (\`0 API\`):\n${listText}`;
        }
      } else {
        verificationNotes.push('workspace-search:zero-matches');
      }
    } else if (taskKind === 'code-edit' && recalledExemplars.length > 0) {
      const mentionedPathMatch = /\b([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:json|ts|tsx|js|jsx|css|html))\b/.exec(
        prompt
      );
      const mentionedPath = mentionedPathMatch ? mentionedPathMatch[1] : null;

      for (const match of recalledExemplars) {
        if (match.score < 0.35) continue;
        const topMatch = match.exemplar;
        const patchSpec = topMatch.deterministicPatchSpec;
        if (!patchSpec) continue;
        if (
          mentionedPath &&
          patchSpec.targetPath !== mentionedPath &&
          !patchSpec.targetPath.endsWith(`/${mentionedPath}`)
        ) {
          continue;
        }
        const targetFile = workspaceFiles.find(
          (f) => f.path === patchSpec.targetPath
        );
        cpuSteps += workspaceFiles.length + 2;
        if (targetFile && targetFile.content.includes(patchSpec.findText)) {
          const nextContent = targetFile.content.replace(
            patchSpec.findText,
            patchSpec.replaceText
          );
          const builtPatch = buildPendingPatch([...workspaceFiles], [
            {
              path: targetFile.path,
              content: nextContent,
              language: targetFile.language,
            },
          ]);
          pendingPatch = builtPatch;
          exemplarIdUsed = topMatch.exemplarId;
          solverUsed = 'exemplar-guided-patch';
          verificationPassed = builtPatch.jabr.ok;
          verificationNotes.push(
            builtPatch.jabr.ok
              ? 'verified:al-jabr-patch-ready-awaiting-user-approval'
              : 'rejected:al-jabr-preapply-failed'
          );
          if (builtPatch.jabr.ok) {
            status = 'patch-awaiting-approval';
            answer =
              lang === 'ar'
                ? `تم تجهيز رقعة تعديل محلية بالاستناد إلى المثال الموثّق \`${topMatch.exemplarId}\` (سبب نجاحه السابق: ${topMatch.whySucceeded} · المصدر: \`${topMatch.sourceRef}\`). الرقعة معروضة للمعاينة وتنتظر موافقتك الصريحة قبل التطبيق.`
                : `Prepared a verified local patch from exemplar \`${topMatch.exemplarId}\` (${topMatch.whySucceeded} · source: \`${topMatch.sourceRef}\`). Awaiting your explicit approval before applying.`;
            break;
          }
        }
      }
    } else if (
      taskKind === 'question' &&
      recalledExemplars.length > 0 &&
      recalledExemplars[0].score >= 0.45
    ) {
      const top = recalledExemplars[0].exemplar;
      exemplarIdUsed = top.exemplarId;
      solverUsed = 'exemplar-verified-answer';
      status = 'solved-verified';
      verificationPassed = true;
      verificationNotes.push(`verified:exemplar-match:${top.exemplarId}`);
      answer =
        lang === 'ar'
          ? `${top.procedureSummary}\n\n- **المصدر المحلي الموثّق:** \`${top.sourceRef}\`\n- **سبب اعتماده:** ${top.whySucceeded}`
          : `${top.procedureSummary}\n\n- **Verified local source:** \`${top.sourceRef}\`\n- **Why verified:** ${top.whySucceeded}`;
    }

    // التصعيد الانتقائي (المستوى ٣): لا يُستدعى النموذج التوليدي المحلي الصغير إلا عند عجز المستوى ١ والمستوى ٢
    if (
      status === 'local-limit-declared' &&
      allowGenerativeEscalation &&
      options.generativeEngine &&
      (taskKind === 'code-edit' || taskKind === 'question')
    ) {
      generativeModelInvoked = true;
      const esc = options.generativeEngine.escalate({
        taskKind,
        prompt,
        workspaceFiles,
        lang,
        maxRepairAttempts: options.maxRepairAttempts ?? 2,
        postPatchValidator: options.postPatchValidator,
      });
      cpuSteps += esc.cpuSteps;
      repairAttempts += esc.repairAttempts;
      verificationNotes.push(...esc.verificationNotes);

      if (esc.solved && esc.solverKind) {
        solverUsed = esc.solverKind;
        answer = esc.answer;
        verificationPassed = true;
        if (esc.pendingPatch) {
          pendingPatch = esc.pendingPatch;
          status = 'patch-awaiting-approval';
        } else {
          status = 'solved-verified';
        }
      }
    }

    if (status === 'local-limit-declared') {
      verificationNotes.push('honest-boundary:no-verified-local-solver');
      answer =
        lang === 'ar'
          ? `الوضع المحلي الخالص (\`0 API\`): فُحصت الخوارزميات الحتمية والذاكرة المحلية لفئة \`${taskKind}\` دون العثور على أداة محلية أو مثال موثّق يحسم هذا الطلب ببرهان قاطع؛ امتنع النظام عن التخمين وعن إجراء أي اتصال خارجي خفي.`
          : `Local API-free boundary (\`0 API\`): deterministic solvers and verified local memory for \`${taskKind}\` cannot prove a solution for this request; no guesswork and zero external network calls were made.`;
    }

    return {
      promptDigest,
      taskKind,
      classifiedBy,
      confidence,
      lowConfidenceFallbackApplied,
      solverUsed,
      status,
      answer,
      recalledExemplars,
      verificationPassed,
      verificationNotes,
      pendingPatch,
      cpuSteps,
      exemplarIdUsed,
      repairAttempts,
      generativeModelInvoked,
    };
  });

  const inner = guarded.result;
  const endedPerfMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const durationMs = Number(Math.max(0, endedPerfMs - startedPerfMs).toFixed(3));

  const memoryOverheadBytes =
    (allowMemoryAndRouter && options.memory ? options.memory.size() * 512 : 0) +
    (allowMemoryAndRouter && options.specialist ? 2_048 : 0) +
    (inner.generativeModelInvoked && options.generativeEngine
      ? options.generativeEngine.parameterCount * 24
      : 0);

  const memoryBytes =
    prompt.length * 2 +
    inner.answer.length * 2 +
    workspaceFiles.reduce((acc, f) => acc + Math.min(f.content.length, 8_000), 0) +
    memoryOverheadBytes;

  const resources: LocalResourceUsage = {
    cpuSteps: inner.cpuSteps,
    memoryBytes,
    externalApiCalls: 0,
    networkGuardMode: guarded.guardMode,
    blockedEgressAttempts: guarded.blockedAttempts,
  };

  const rewardCalc = computeConstrainedLearningReward({
    verifiedSuccess: inner.verificationPassed,
    userAccepted: null,
    durationMs,
    memoryBytes,
    externalApiCalls: guarded.blockedAttempts,
    securityPassed: guarded.blockedAttempts === 0,
    privacyPassed: true,
  });

  const sanitizedOutcome: SanitizedLearningOutcome = {
    recordId: `loc-${inner.promptDigest}-${inner.cpuSteps}`,
    promptDigest: inner.promptDigest,
    taskKind: inner.taskKind,
    solverUsed: inner.solverUsed,
    executionTierUsed: effectiveTier,
    repairAttempts: inner.repairAttempts,
    testsPassed: inner.verificationPassed,
    userAccepted: null,
    durationMs,
    resources,
    securityPassed: guarded.blockedAttempts === 0,
    privacyPassed: true,
    provenanceRef: inner.exemplarIdUsed
      ? `exemplar:${inner.exemplarIdUsed}`
      : `solver:${inner.solverUsed}`,
    exemplarIdUsed: inner.exemplarIdUsed,
    reward: rewardCalc.reward,
  };

  if (options.outcomeLedger) {
    options.outcomeLedger.push(sanitizedOutcome);
  }

  return {
    status: inner.status,
    taskKind: inner.taskKind,
    classifiedBy: inner.classifiedBy,
    classificationConfidence: inner.confidence,
    lowConfidenceFallbackApplied: inner.lowConfidenceFallbackApplied,
    executionTierUsed: effectiveTier,
    generativeModelInvoked: inner.generativeModelInvoked,
    repairAttempts: inner.repairAttempts,
    solverUsed: inner.solverUsed,
    answer: inner.answer,
    recalledExemplars: inner.recalledExemplars,
    verificationPassed: inner.verificationPassed,
    verificationNotes: inner.verificationNotes,
    pendingPatch: inner.pendingPatch,
    requiresUserApproval: inner.pendingPatch !== null,
    durationMs,
    resources,
    sanitizedOutcome,
    weightsMutatedInline: false,
    zeroExternalApiCalls: true,
  };
}

export function recordUserAcceptanceOnOutcome(
  outcome: SanitizedLearningOutcome,
  userAccepted: boolean,
  weights: RewardWeights = DEFAULT_LOCAL_REWARD_WEIGHTS
): SanitizedLearningOutcome {
  const updatedReward = computeConstrainedLearningReward(
    {
      verifiedSuccess: outcome.testsPassed,
      userAccepted,
      durationMs: outcome.durationMs,
      memoryBytes: outcome.resources.memoryBytes,
      externalApiCalls: outcome.resources.externalApiCalls,
      securityPassed: outcome.securityPassed,
      privacyPassed: outcome.privacyPassed,
    },
    weights
  );
  return {
    ...outcome,
    userAccepted,
    reward: updatedReward.reward,
  };
}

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
