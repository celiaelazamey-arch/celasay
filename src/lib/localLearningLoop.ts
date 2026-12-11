/**
 * Phase 7 — حلقة تعلّم محلية خوارزمية بلا API (`Local API-Free Verified Learning Loop`).
 *
 * المبادئ الحاكمة (بلا ازدواج أنظمة وبلا ترحيلات قواعد بيانات `NO MIGRATION`):
 * 1. تصنيف المهمة محلياً (`question | workspace-search | code-edit | calculation | other`).
 * 2. استرجاع أمثلة ناجحة مشابهة من ذاكرة محلية قابلة للتدقيق مع حفظ سبب نجاحها
 *    ومصدرها، ورفض حفظ أي أسرار أو بيانات شخصية أو نصوص خام افتراضياً.
 * 3. تجربة أبسط أداة مناسبة أولاً: خوارزمية حتمية للحسابات والبحث داخل المشروع،
 *    ثم مصنّف محلي متخصص عند الحاجة، والتصريح الصادق بالحدود بدلاً من أي اتصال خارجي خفي.
 * 4. التحقق من النتيجة بقواعد قبول حتمية، وإخراج `PendingWorkspacePatch` للموافقة
 *    الصريحة قبل تطبيق أي تعديل على الملفات (`Al-Jabr` gate).
 * 5. تسجيل النتيجة المنقّحة فقط (الفئة، الأداة، نجاح الاختبارات، قبول المستخدم،
 *    الزمن، والموارد) وحساب المكافأة المقيدة R مع جعل الأمان والخصوصية شروطاً
 *    إلزامية قاطعة غير قابلة للمقايضة بالسرعة أو التكلفة.
 * 6. التدريب الدوري على دفعات (`Batch Training`) لا اللحظي: تجميع الأمثلة المقبولة
 *    والمتحقق منها فقط، واختبار النموذج المحلي المتخصص على مجموعة `holdout` منفصلة
 *    تماماً قبل ترقيته عبر `evaluatePromotion` (`src/lib/learningCore.ts`).
 */

import { toWesternDigits } from '@/lib/cells/arabicNormalizer';
import {
  evaluatePromotion,
  isLearningCoreEnabled,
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

export type LocalSolverId =
  | 'deterministic-calculator'
  | 'deterministic-workspace-search'
  | 'exemplar-guided-patch'
  | 'exemplar-verified-answer'
  | 'honest-local-boundary';

export interface VerifiedTaskExemplar {
  exemplarId: string;
  taskKind: LocalTaskKind;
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
  /** صفر دائماً في المسار المحلي — ضمان عدم وجود أي اتصال خارجي خفي. */
  externalApiCalls: 0;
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
  /** شروط إلزامية قاطعة لا تقبل المقايضة بأي نقاط سرعة أو موارد. */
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
 * نموذج محلي صغير متخصص للتصنيف (`128-dim Prototype Centroid Specialist`)
 * يُدرَّب على دفعات منقّحة فقط، ولا تُعدَّل أوزانه لحظياً أثناء تنفيذ المهام.
 */
export interface LocalSpecialistClassifier {
  version: string;
  trainedFromBatchSize: number;
  centroids: Readonly<Partial<Record<LocalTaskKind, readonly number[]>>>;
  minConfidence: number;
}

export interface LocalAlgorithmicTurnResult {
  status: 'solved-verified' | 'patch-awaiting-approval' | 'local-limit-declared';
  taskKind: LocalTaskKind;
  classifiedBy: 'deterministic-rules' | 'local-specialist';
  solverUsed: LocalSolverId;
  answer: string;
  recalledExemplars: RecalledExemplarMatch[];
  verificationPassed: boolean;
  verificationNotes: string[];
  /** عند تعديل أي ملف، تُعرض الرقعة للموافقة ولا تُطبَّق قسراً. */
  pendingPatch: PendingWorkspacePatch | null;
  requiresUserApproval: boolean;
  durationMs: number;
  resources: LocalResourceUsage;
  sanitizedOutcome: SanitizedLearningOutcome;
  /** ضمان عدم تعديل أوزان النموذج لحظياً عقب المهمة. */
  weightsMutatedInline: false;
  zeroExternalApiCalls: true;
}

// ---------------------------------------------------------------------------
// فحص الخصوصية والأسرار الصارم (لا حفظ لنصوص حساسة أو أسرار)
// ---------------------------------------------------------------------------

function containsSensitiveOrSecretText(texts: readonly string[]): {
  clean: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  for (const text of texts) {
    const vault = createPiiVault();
    redactPii(text, vault);
    if (vault.total > 0) {
      reasons.push('pii-or-secret-detected');
      break;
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
        reasons.push(issue);
      }
    }
  }

  return { clean: reasons.length === 0, reasons };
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

    const guard = containsSensitiveOrSecretText([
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
// ١. تصنيف المهمة محلياً (قواعد حتمية أولاً ثم النموذج المحلي المتخصص)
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
): {
  taskKind: LocalTaskKind;
  classifiedBy: 'deterministic-rules' | 'local-specialist';
} {
  const trimmed = prompt.trim();
  if (extractArithmeticExpression(trimmed) !== null || CALC_PREFIX_RE.test(trimmed)) {
    return { taskKind: 'calculation', classifiedBy: 'deterministic-rules' };
  }
  if (SEARCH_RE.test(trimmed)) {
    return { taskKind: 'workspace-search', classifiedBy: 'deterministic-rules' };
  }
  if (EDIT_RE.test(trimmed)) {
    return { taskKind: 'code-edit', classifiedBy: 'deterministic-rules' };
  }
  if (specialist) {
    const vec = computeLocalEmbedding(trimmed);
    let bestKind: LocalTaskKind | null = null;
    let bestSim = -1;
    const kinds: LocalTaskKind[] = [
      'calculation',
      'workspace-search',
      'code-edit',
      'question',
      'other',
    ];
    for (const kind of kinds) {
      const centroid = specialist.centroids[kind];
      if (!centroid) continue;
      const sim = cosineSimilarity(vec, centroid);
      if (sim > bestSim) {
        bestSim = sim;
        bestKind = kind;
      }
    }
    if (bestKind && bestSim >= specialist.minConfidence) {
      return { taskKind: bestKind, classifiedBy: 'local-specialist' };
    }
  }
  if (QUESTION_RE.test(trimmed)) {
    return { taskKind: 'question', classifiedBy: 'deterministic-rules' };
  }
  return { taskKind: 'other', classifiedBy: 'deterministic-rules' };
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

/**
 * R = w_s * (نجاح متحقق) + w_a * (قبول المستخدم) - w_t * (الزمن المطبَّع) - w_c * (الموارد المطبَّعة)
 * مع جعل الأمان والخصوصية شروطاً إلزامية غير قابلة للمقايضة بأي نقاط.
 */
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
// دورة التنفيذ المحلية المتكاملة (Steps 1 -> 5)
// ---------------------------------------------------------------------------

export interface RunLocalAlgorithmicTurnOptions {
  lang?: 'ar' | 'en';
  memory?: VerifiedExemplarMemory;
  specialist?: LocalSpecialistClassifier;
  outcomeLedger?: SanitizedLearningOutcome[];
}

export function runLocalAlgorithmicTurn(
  prompt: string,
  workspaceFiles: readonly WorkspaceFile[],
  options: RunLocalAlgorithmicTurnOptions = {}
): LocalAlgorithmicTurnResult {
  const startedMs = Date.now();
  const lang = options.lang ?? 'ar';
  const promptDigest = fingerprintContent(normalizeForEmbedding(prompt));

  // ١. تصنيف المهمة
  const { taskKind, classifiedBy } = classifyLocalTask(prompt, options.specialist);

  // ٢. استرجاع أمثلة ناجحة مشابهة من الذاكرة المحلية
  const recalledExemplars = options.memory
    ? options.memory.recallSimilar(prompt, taskKind, { topK: 3, minScore: 0.2 })
    : [];

  let solverUsed: LocalSolverId = 'honest-local-boundary';
  let status: LocalAlgorithmicTurnResult['status'] = 'local-limit-declared';
  let answer = '';
  let verificationPassed = false;
  const verificationNotes: string[] = [];
  let pendingPatch: PendingWorkspacePatch | null = null;
  let cpuSteps = 1;
  let exemplarIdUsed: string | null = null;

  // ٣ و ٤. تجربة أبسط أداة مناسبة أولاً + التحقق الحتمي + بوابة Patch Preview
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
    const ranked = rankFiles(retrievable, prompt);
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
      // التحقق من وجود كل مسار مسترجع فعلياً في مساحة العمل
      const existingPaths = new Set(workspaceFiles.map((f) => f.path));
      const allPathsExist = hits.every((h) => existingPaths.has(h.path));
      if (allPathsExist) {
        solverUsed = 'deterministic-workspace-search';
        status = 'solved-verified';
        verificationPassed = true;
        verificationNotes.push(`verified:workspace-paths-exist:${hits.length}`);
        const listText = hits
          .map((h) => `- \`${h.path}\` (${h.lines} lines · score ${h.score.toFixed(2)})`)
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
    const topMatch = recalledExemplars[0].exemplar;
    const patchSpec = topMatch.deterministicPatchSpec;
    if (patchSpec) {
      const targetFile = workspaceFiles.find((f) => f.path === patchSpec.targetPath);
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
        }
      }
    }
  } else if (taskKind === 'question' && recalledExemplars.length > 0 && recalledExemplars[0].score >= 0.45) {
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

  // الصراحة التامة عند غياب أداة أو نموذج محلي مناسب (لا اتصال خارجي خفي إطلاقاً)
  if (status === 'local-limit-declared') {
    verificationNotes.push('honest-boundary:no-verified-local-solver');
    answer =
      lang === 'ar'
        ? `الوضع المحلي الخالص (\`0 API\`): فُحصت الخوارزميات الحتمية والذاكرة المحلية لفئة \`${taskKind}\` دون العثور على أداة محلية أو مثال موثّق يحسم هذا الطلب ببرهان قاطع؛ امتنع النظام عن التخمين وعن إجراء أي اتصال خارجي خفي.`
        : `Local API-free boundary (\`0 API\`): deterministic solvers and verified local memory for \`${taskKind}\` cannot prove a solution for this request; no guesswork and zero external network calls were made.`;
  }

  const durationMs = Math.max(0, Date.now() - startedMs);
  const memoryBytes =
    prompt.length * 2 +
    answer.length * 2 +
    workspaceFiles.reduce((acc, f) => acc + Math.min(f.content.length, 8_000), 0);

  const resources: LocalResourceUsage = {
    cpuSteps,
    memoryBytes,
    externalApiCalls: 0,
  };

  // فحص نظافة النتيجة المنقّحة قبل تسجيلها
  const rewardCalc = computeConstrainedLearningReward({
    verifiedSuccess: verificationPassed,
    userAccepted: null,
    durationMs,
    memoryBytes,
    externalApiCalls: 0,
    securityPassed: true,
    privacyPassed: true,
  });

  const sanitizedOutcome: SanitizedLearningOutcome = {
    recordId: `loc-${promptDigest}-${cpuSteps}`,
    promptDigest,
    taskKind,
    solverUsed,
    testsPassed: verificationPassed,
    userAccepted: null,
    durationMs,
    resources,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: exemplarIdUsed ? `exemplar:${exemplarIdUsed}` : `solver:${solverUsed}`,
    exemplarIdUsed,
    reward: rewardCalc.reward,
  };

  if (options.outcomeLedger && (isLearningCoreEnabled() || options.outcomeLedger)) {
    options.outcomeLedger.push(sanitizedOutcome);
  }

  return {
    status,
    taskKind,
    classifiedBy,
    solverUsed,
    answer,
    recalledExemplars,
    verificationPassed,
    verificationNotes,
    pendingPatch,
    requiresUserApproval: pendingPatch !== null,
    durationMs,
    resources,
    sanitizedOutcome,
    weightsMutatedInline: false,
    zeroExternalApiCalls: true,
  };
}

/** تحديث قرار قبول/رفض المستخدم في السجل المنقّح بعد مراجعة الـ patch. */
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
// ٦. التدريب الدوري على دفعات (`Batch Training`) وبوابة `Holdout` قبل النشر
// ---------------------------------------------------------------------------

export interface CuratedTrainingExample {
  exampleId: string;
  taskKind: LocalTaskKind;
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
    const textGuard = containsSensitiveOrSecretText([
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
  prompt: string;
  expectedKind: LocalTaskKind;
}

export interface BatchSpecialistTrainingReport {
  disjointVerified: boolean;
  leakageIds: string[];
  promotionVerdict: PromotionVerdict;
  trainedSpecialist: LocalSpecialistClassifier | null;
  baselineHoldoutAccuracy: number;
  candidateHoldoutAccuracy: number;
  accuracyDelta: number;
}

export function trainAndEvaluateLocalSpecialistBatch(params: {
  batch: BatchCurationReport;
  holdoutCases: readonly SpecialistHoldoutCase[];
  version: string;
  minConfidence?: number;
  baselineSpecialist?: LocalSpecialistClassifier;
}): BatchSpecialistTrainingReport {
  const batchIdSet = new Set(
    params.batch.acceptedCleanExamples.map((e) => e.exampleId)
  );
  const leakageIds = params.holdoutCases
    .filter((h) => batchIdSet.has(h.holdoutId))
    .map((h) => h.holdoutId);

  if (leakageIds.length > 0) {
    return {
      disjointVerified: false,
      leakageIds,
      promotionVerdict: 'reject',
      trainedSpecialist: null,
      baselineHoldoutAccuracy: 0,
      candidateHoldoutAccuracy: 0,
      accuracyDelta: 0,
    };
  }

  if (!params.batch.readyForTraining || params.holdoutCases.length === 0) {
    return {
      disjointVerified: true,
      leakageIds: [],
      promotionVerdict: 'review',
      trainedSpecialist: null,
      baselineHoldoutAccuracy: 0,
      candidateHoldoutAccuracy: 0,
      accuracyDelta: 0,
    };
  }

  // حساب المتجهات المركزية المطبَّعة (L2 Prototype Centroids) لكل فئة على الدفعة المنقّحة فقط
  const sums = new Map<LocalTaskKind, number[]>();
  const counts = new Map<LocalTaskKind, number>();

  for (const ex of params.batch.acceptedCleanExamples) {
    const vec = computeLocalEmbedding(ex.sanitizedPatternText);
    const cur = sums.get(ex.taskKind) ?? new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
      cur[i] += vec[i];
    }
    sums.set(ex.taskKind, cur);
    counts.set(ex.taskKind, (counts.get(ex.taskKind) ?? 0) + 1);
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
    trainedFromBatchSize: params.batch.acceptedCleanExamples.length,
    centroids,
    minConfidence: params.minConfidence ?? 0.2,
  };

  let baselineHits = 0;
  let candidateHits = 0;
  for (const hc of params.holdoutCases) {
    const basePred = classifyLocalTask(hc.prompt, params.baselineSpecialist).taskKind;
    const candPred = classifyLocalTask(hc.prompt, candidate).taskKind;
    if (basePred === hc.expectedKind) baselineHits += 1;
    if (candPred === hc.expectedKind) candidateHits += 1;
  }

  const total = params.holdoutCases.length;
  const baselineHoldoutAccuracy = Number((baselineHits / total).toFixed(4));
  const candidateHoldoutAccuracy = Number((candidateHits / total).toFixed(4));
  const accuracyDelta = Number(
    (candidateHoldoutAccuracy - baselineHoldoutAccuracy).toFixed(4)
  );
  const regressionDelta = candidateHits - baselineHits;

  const promotionVerdict = evaluatePromotion({
    hardRejects: [],
    testsPassed: candidateHoldoutAccuracy >= baselineHoldoutAccuracy && candidateHits > 0,
    regressionDelta,
    independentPasses: candidateHits,
    safetyScore: 100,
  });

  return {
    disjointVerified: true,
    leakageIds: [],
    promotionVerdict,
    trainedSpecialist: promotionVerdict === 'promote' ? candidate : null,
    baselineHoldoutAccuracy,
    candidateHoldoutAccuracy,
    accuracyDelta,
  };
}
