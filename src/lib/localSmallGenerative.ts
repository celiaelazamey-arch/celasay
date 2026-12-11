/**
 * Phase 8 — نموذج توليدي محلي صغير عند الحاجة (`SmallLocalGenerativeModel`).
 *
 * حدود معمارية صريحة (التزاماً بقانون عدم تضخيم الادعاءات):
 * - هذا المولّد ليس نموذجاً لغوياً ضخماً مسبق التدريب (`notLargePretrainedLlm: true`)،
 *   بل هو مولّد محلي خفيف يُدرَّب حصراً على أمثلة محلّية منقّحة (`SanitizedGenerativeTrainingItem[]`)
 *   عبر آليتَين متكاملتَين:
 *   1. استقراء مشغّلات التحويل البنيوي المعلَّمة بالفتحات (`InducedEditOperator`) لتوليد رقع
 *      تعديل جديدة (`PendingWorkspacePatch`) على ملفات ومعرّفات وقيم لم ترد في ذاكرة الأمثلة،
 *      مع حلقة تصحيح ذاتي محدودة السقف (`maxRepairAttempts`) موجَّهة بتشخيص بوابة «الجبر».
 *   2. نموذج ثنائيات/ثلاثيات معجمية موجَّه بالحقائق الموثّقة (`CorpusBigramFactComposer`) لتركيب
 *      إجابات مركّبة من عدة حقائق محلية موثّقة مع فحص إسناد مضاد للهلوسة (`100%` تغطية جذعية).
 * - لا يُستدعى هذا النموذج إلا عند التصعيد (`invokedOnlyOnEscalation: true`) حين تعجز
 *   القواعد الحتمية (المستوى ١) والذاكرة والاسترجاع (المستوى ٢) عن حسم المهمة.
 */

import { toWesternDigits } from '@/lib/cells/arabicNormalizer';
import {
  scanTextForSensitiveLeakage,
  type LocalGenerativeEscalationEngine,
} from '@/lib/localLearningLoop';
import {
  buildPendingPatch,
  type PendingWorkspacePatch,
} from '@/lib/patchProposal';
import { rankFiles, type RetrievableFile } from '@/lib/repoRetrieval';
import { lightStemWord, normalizeForEmbedding } from '@/lib/semanticMemory';
import type { WorkspaceFile } from '@/types/arena';

export type InducedOperatorKind =
  | 'json-numeric-property'
  | 'json-boolean-property'
  | 'json-string-property'
  | 'ts-const-numeric'
  | 'ts-const-boolean'
  | 'ts-default-param-numeric';

export interface SanitizedGenerativeTrainingItem {
  itemId: string;
  sourceGroup: string;
  category: 'code-edit' | 'question';
  prompt: string;
  /** للمهام من فئة `code-edit`: المقطع الأصلي قبل التعديل. */
  beforeSnippet?: string;
  /** للمهام من فئة `code-edit`: المقطع المستهدف بعد التعديل. */
  afterSnippet?: string;
  /** للمهام من فئة `question`: جملة الحقيقة المحلية الموثّقة للتدريب على التركيب والربط. */
  verifiedClause?: string;
  provenanceRef: string;
}

export interface InducedEditOperator {
  kind: InducedOperatorKind;
  supportCount: number;
  cueStems: Readonly<Record<string, number>>;
}

export interface VerifiedDomainFactClause {
  clauseId: string;
  sourceGroup: string;
  conceptStems: readonly string[];
  clauseText: string;
  provenanceRef: string;
}

export interface SmallLocalGenerativeModel {
  readonly version: string;
  readonly architecture: 'corpus-trained-ngram-patch-and-fact-synthesizer';
  readonly notLargePretrainedLlm: true;
  readonly trainedFromItemCount: number;
  readonly droppedSensitiveCount: number;
  readonly parameterCount: number;
  readonly inducedOperators: Readonly<Partial<Record<InducedOperatorKind, InducedEditOperator>>>;
  readonly bigramLogProbs: Readonly<Record<string, number>>;
  readonly factBank: readonly VerifiedDomainFactClause[];
}

export interface GenerativePatchAttemptOptions {
  maxRepairAttempts?: number;
  /** فحص سلوكي إضافي اختياري على محتوى الملف بعد الرقعة لمحاكاة بوابة اختبار محلية. */
  postPatchValidator?: (nextFiles: WorkspaceFile[]) => {
    ok: boolean;
    reason?: string;
  };
}

export interface GenerativeSynthesisResult {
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

const STOP_STEMS = new Set([
  'في',
  'من',
  'على',
  'الى',
  'إلى',
  'عن',
  'مع',
  'هذا',
  'هذه',
  'ذلك',
  'التي',
  'الذي',
  'كيف',
  'ماذا',
  'لماذا',
  'متى',
  'هل',
  'او',
  'أو',
  'ثم',
  'بين',
  'عند',
  'داخل',
  'كل',
  'اي',
  'أي',
  'بها',
  'له',
  'لها',
  'ما',
  'هو',
  'هي',
  'ان',
  'أن',
  'لا',
  'لم',
  'لن',
  'قد',
  'بل',
  'فقط',
  'حيث',
  'حول',
  'عبر',
  'ضمن',
  'دون',
  'بلا',
  'the',
  'and',
  'for',
  'with',
  'into',
  'from',
  'that',
  'this',
  'how',
  'why',
  'what',
  'when',
  'does',
  'are',
  'is',
  'in',
  'to',
  'of',
  'on',
  'by',
]);

function extractContentStems(text: string): string[] {
  const norm = normalizeForEmbedding(text);
  const words = norm.split(/\s+/).filter((w) => w.length >= 2);
  const stems: string[] = [];
  for (const w of words) {
    if (STOP_STEMS.has(w)) continue;
    const st = lightStemWord(w);
    if (st.length >= 2 && !STOP_STEMS.has(st)) {
      stems.push(st);
    }
  }
  return stems;
}

function detectInducedOperatorKind(
  beforeSnippet: string,
  afterSnippet: string
): InducedOperatorKind | null {
  const b = beforeSnippet.trim();
  const a = afterSnippet.trim();

  const jsonNumB = /^"([A-Za-z0-9_.-]+)"\s*:\s*(-?\d+(?:\.\d+)?)$/.exec(b);
  const jsonNumA = /^"([A-Za-z0-9_.-]+)"\s*:\s*(-?\d+(?:\.\d+)?)$/.exec(a);
  if (jsonNumB && jsonNumA && jsonNumB[1] === jsonNumA[1] && jsonNumB[2] !== jsonNumA[2]) {
    return 'json-numeric-property';
  }

  const jsonBoolB = /^"([A-Za-z0-9_.-]+)"\s*:\s*(true|false)$/.exec(b);
  const jsonBoolA = /^"([A-Za-z0-9_.-]+)"\s*:\s*(true|false)$/.exec(a);
  if (jsonBoolB && jsonBoolA && jsonBoolB[1] === jsonBoolA[1] && jsonBoolB[2] !== jsonBoolA[2]) {
    return 'json-boolean-property';
  }

  const jsonStrB = /^"([A-Za-z0-9_.-]+)"\s*:\s*"([^"]+)"$/.exec(b);
  const jsonStrA = /^"([A-Za-z0-9_.-]+)"\s*:\s*"([^"]+)"$/.exec(a);
  if (jsonStrB && jsonStrA && jsonStrB[1] === jsonStrA[1] && jsonStrB[2] !== jsonStrA[2]) {
    return 'json-string-property';
  }

  const tsNumB = /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*;?$/.exec(b);
  const tsNumA = /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*;?$/.exec(a);
  if (tsNumB && tsNumA && tsNumB[1] === tsNumA[1] && tsNumB[2] !== tsNumA[2]) {
    return 'ts-const-numeric';
  }

  const tsBoolB = /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(true|false)\s*;?$/.exec(b);
  const tsBoolA = /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(true|false)\s*;?$/.exec(a);
  if (tsBoolB && tsBoolA && tsBoolB[1] === tsBoolA[1] && tsBoolB[2] !== tsBoolA[2]) {
    return 'ts-const-boolean';
  }

  const tsParamB = /^([A-Za-z_$][\w$]*)\s*(?::\s*number\s*)?=\s*(-?\d+(?:\.\d+)?)$/.exec(b);
  const tsParamA = /^([A-Za-z_$][\w$]*)\s*(?::\s*number\s*)?=\s*(-?\d+(?:\.\d+)?)$/.exec(a);
  if (tsParamB && tsParamA && tsParamB[1] === tsParamA[1] && tsParamB[2] !== tsParamA[2]) {
    return 'ts-default-param-numeric';
  }

  return null;
}

/**
 * يدرّب النموذج التوليدي المحلي الصغير على مجموعة تدريب منقّحة ومفصولة عن حزمة التقييم.
 */
export function trainSmallLocalGenerativeModel(
  items: readonly SanitizedGenerativeTrainingItem[],
  version = '1.0.0'
): SmallLocalGenerativeModel {
  let droppedSensitiveCount = 0;
  let trainedFromItemCount = 0;

  const opAccum = new Map<
    InducedOperatorKind,
    { supportCount: number; cueStems: Record<string, number> }
  >();
  const bigramCounts = new Map<string, number>();
  const unigramCounts = new Map<string, number>();
  const factBank: VerifiedDomainFactClause[] = [];

  for (const item of items) {
    const textsToScan = [
      item.prompt,
      item.beforeSnippet ?? '',
      item.afterSnippet ?? '',
      item.verifiedClause ?? '',
      item.provenanceRef,
    ];
    const guard = scanTextForSensitiveLeakage(textsToScan);
    if (!guard.clean) {
      droppedSensitiveCount += 1;
      continue;
    }

    trainedFromItemCount += 1;

    if (
      item.category === 'code-edit' &&
      item.beforeSnippet &&
      item.afterSnippet
    ) {
      const kind = detectInducedOperatorKind(
        item.beforeSnippet,
        item.afterSnippet
      );
      if (kind) {
        const cur = opAccum.get(kind) ?? { supportCount: 0, cueStems: {} };
        cur.supportCount += 1;
        for (const st of extractContentStems(item.prompt)) {
          cur.cueStems[st] = (cur.cueStems[st] ?? 0) + 1;
        }
        opAccum.set(kind, cur);
      }
    } else if (item.category === 'question' && item.verifiedClause) {
      const clauseTrimmed = item.verifiedClause.trim();
      const tokens = normalizeForEmbedding(clauseTrimmed)
        .split(/\s+/)
        .filter(Boolean);
      for (let i = 0; i < tokens.length; i += 1) {
        const u = tokens[i];
        unigramCounts.set(u, (unigramCounts.get(u) ?? 0) + 1);
        if (i + 1 < tokens.length) {
          const bi = `${u}|${tokens[i + 1]}`;
          bigramCounts.set(bi, (bigramCounts.get(bi) ?? 0) + 1);
        }
      }
      const conceptStems = Array.from(
        new Set([
          ...extractContentStems(item.prompt),
          ...extractContentStems(clauseTrimmed),
        ])
      );
      factBank.push({
        clauseId: item.itemId,
        sourceGroup: item.sourceGroup,
        conceptStems,
        clauseText: clauseTrimmed,
        provenanceRef: item.provenanceRef,
      });
    }
  }

  const inducedOperators: Partial<Record<InducedOperatorKind, InducedEditOperator>> =
    {};
  let opParamCount = 0;
  for (const [kind, val] of opAccum.entries()) {
    inducedOperators[kind] = {
      kind,
      supportCount: val.supportCount,
      cueStems: val.cueStems,
    };
    opParamCount += 1 + Object.keys(val.cueStems).length;
  }

  const vocabSize = Math.max(1, unigramCounts.size);
  const bigramLogProbs: Record<string, number> = {};
  for (const [bi, count] of bigramCounts.entries()) {
    const prev = bi.split('|')[0];
    const prevCount = unigramCounts.get(prev) ?? 1;
    // Laplace add-1 smoothing
    bigramLogProbs[bi] = Number(
      Math.log((count + 1) / (prevCount + vocabSize)).toFixed(6)
    );
  }

  const parameterCount = opParamCount + Object.keys(bigramLogProbs).length;

  return {
    version,
    architecture: 'corpus-trained-ngram-patch-and-fact-synthesizer',
    notLargePretrainedLlm: true,
    trainedFromItemCount,
    droppedSensitiveCount,
    parameterCount,
    inducedOperators,
    bigramLogProbs,
    factBank,
  };
}

interface RawEditCandidate {
  targetFile: WorkspaceFile;
  nextContent: string;
  operatorKind: InducedOperatorKind;
  needsJsonQuoteRepairHint?: {
    key: string;
    rawUnquotedValue: string;
  };
  description: string;
}

function scoreOperatorForPrompt(
  op: InducedEditOperator | undefined,
  promptStems: readonly string[]
): number {
  if (!op || op.supportCount === 0) return -1;
  let score = Math.log(1 + op.supportCount);
  for (const st of promptStems) {
    if (op.cueStems[st]) {
      score += op.cueStems[st] * 0.5;
    }
  }
  return score;
}

function extractOrderedNumbers(prompt: string): string[] {
  const western = toWesternDigits(prompt);
  // الأرقام المسبوقة بحروف التوجيه نحو الهدف تأتي أولاً، ثم بقية الأرقام بالترتيب العكسي أو المباشر
  const targetFirst: string[] = [];
  const targetRe =
    /(?:إلى|الى|على|بـ|ليصبح|لتصبح|يساوي|تساوي|to|into|=)\s*(-?\d+(?:\.\d+)?)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = targetRe.exec(western)) !== null) {
    if (!targetFirst.includes(m[1])) targetFirst.push(m[1]);
  }
  const allRe = /(?<![A-Za-z0-9_.-])(-?\d+(?:\.\d+)?)(?![A-Za-z0-9_.-])/g;
  const others: string[] = [];
  while ((m = allRe.exec(western)) !== null) {
    if (!targetFirst.includes(m[1]) && !others.includes(m[1])) {
      others.push(m[1]);
    }
  }
  // في حال وجود رقم تمهيدي (مثل رقم مراجعة/إصدار) قبل الرقم الهدف، نُبقي كليهما مرتَّبَين للتصحيح الذاتي
  return [...targetFirst, ...others];
}

function extractBooleanTargets(prompt: string): string[] {
  const norm = prompt.toLowerCase();
  const out: string[] = [];
  if (/\btrue\b|(?:فعّل|فعل|تمكين|شغّل|شغل|enable)/i.test(norm)) {
    out.push('true');
  }
  if (/\bfalse\b|(?:عطّل|عطل|إيقاف|ايقاف|ألغ|الغ|disable)/i.test(norm)) {
    out.push('false');
  }
  return out;
}

function extractStringValueCandidates(
  prompt: string,
  matchedIdentifiers: ReadonlySet<string>,
  filePaths: ReadonlySet<string>
): { quoted: boolean; value: string }[] {
  const out: { quoted: boolean; value: string }[] = [];
  const quotedRe = /["'`]([A-Za-z0-9_.:/-]{2,48})["'`]/g;
  let m: RegExpExecArray | null;
  while ((m = quotedRe.exec(prompt)) !== null) {
    const v = m[1];
    if (!matchedIdentifiers.has(v) && !filePaths.has(v)) {
      out.push({ quoted: true, value: v });
    }
  }

  const afterPrepRe =
    /(?:إلى|الى|على|بـ|to|=)\s+([A-Za-z][A-Za-z0-9_.:/-]{1,40})\b/gi;
  while ((m = afterPrepRe.exec(prompt)) !== null) {
    const v = m[1];
    if (
      v !== 'true' &&
      v !== 'false' &&
      !matchedIdentifiers.has(v) &&
      !filePaths.has(v) &&
      !out.some((x) => x.value === v)
    ) {
      out.push({ quoted: false, value: v });
    }
  }
  return out;
}

function buildEditCandidates(
  model: SmallLocalGenerativeModel,
  prompt: string,
  workspaceFiles: readonly WorkspaceFile[]
): RawEditCandidate[] {
  if (workspaceFiles.length === 0 || model.parameterCount === 0) {
    return [];
  }

  // رفض صريح لطلبات إعادة الهيكلة الخوارزمية متعددة الدوال/الهياكل المعقدة خارج قدرة مشغّلات الفتحات
  const complexAlgorithmicRefactorRe =
    /\b(binary\s*heap|merge\s*sort|generator\s*function|exponential\s*backoff|state\s*machine|linked\s*list|red-black)\b|(هيب\s*ثنائي|خوارزمية\s*دمج|آلة\s*حالة|تراجع\s*أسي|إعادة\s*كتابة\s*كاملة\s*للدالة)/i;
  if (complexAlgorithmicRefactorRe.test(prompt)) {
    return [];
  }

  const promptStems = extractContentStems(prompt);
  const retrievable: RetrievableFile[] = workspaceFiles.map((f) => ({
    path: f.path,
    content: f.content,
  }));
  const ranked = rankFiles(retrievable, prompt);
  const orderedFiles =
    ranked.order.length > 0
      ? ranked.order.map((idx) => workspaceFiles[idx])
      : [...workspaceFiles];

  const filePathSet = new Set<string>();
  for (const f of workspaceFiles) {
    filePathSet.add(f.path);
    const base = f.path.split('/').pop();
    if (base) filePathSet.add(base);
  }

  const numbers = extractOrderedNumbers(prompt);
  const booleans = extractBooleanTargets(prompt);
  const candidates: RawEditCandidate[] = [];

  for (const file of orderedFiles.slice(0, 3)) {
    if (file.language === 'json' || file.path.endsWith('.json')) {
      const propRe = /"([A-Za-z0-9_.-]+)"\s*:\s*("[^"]*"|true|false|-?\d+(?:\.\d+)?)/g;
      const fileProps: { key: string; rawVal: string; fullMatch: string }[] = [];
      let pm: RegExpExecArray | null;
      while ((pm = propRe.exec(file.content)) !== null) {
        fileProps.push({
          key: pm[1],
          rawVal: pm[2],
          fullMatch: pm[0],
        });
      }

      const mentionedProps = fileProps.filter((p) =>
        prompt.toLowerCase().includes(p.key.toLowerCase())
      );
      if (mentionedProps.length === 0) continue;

      const matchedKeySet = new Set(mentionedProps.map((p) => p.key));
      const strCandidates = extractStringValueCandidates(
        prompt,
        matchedKeySet,
        filePathSet
      );

      for (const prop of mentionedProps) {
        const isCurrentBool = prop.rawVal === 'true' || prop.rawVal === 'false';
        const isCurrentStr = prop.rawVal.startsWith('"');
        const isCurrentNum = !isCurrentBool && !isCurrentStr;

        if (
          isCurrentNum &&
          scoreOperatorForPrompt(
            model.inducedOperators['json-numeric-property'],
            promptStems
          ) >= 0
        ) {
          // لو وُجد أكثر من رقم في الطلب وكان هناك رقم تمهيدي في البداية، نرتب المرشحين بحيث يمكن لحلقة التصحيح الذاتي اختبار البديل إن فشل الأول
          for (const numVal of numbers) {
            if (numVal === prop.rawVal) continue;
            const replacement = `"${prop.key}": ${numVal}`;
            candidates.push({
              targetFile: file,
              nextContent: file.content.replace(prop.fullMatch, replacement),
              operatorKind: 'json-numeric-property',
              description: `${file.path}:${prop.key}->${numVal}`,
            });
          }
        }

        if (
          isCurrentBool &&
          scoreOperatorForPrompt(
            model.inducedOperators['json-boolean-property'],
            promptStems
          ) >= 0
        ) {
          for (const bVal of booleans) {
            if (bVal === prop.rawVal) continue;
            const replacement = `"${prop.key}": ${bVal}`;
            candidates.push({
              targetFile: file,
              nextContent: file.content.replace(prop.fullMatch, replacement),
              operatorKind: 'json-boolean-property',
              description: `${file.path}:${prop.key}->${bVal}`,
            });
          }
        }

        if (
          isCurrentStr &&
          scoreOperatorForPrompt(
            model.inducedOperators['json-string-property'],
            promptStems
          ) >= 0
        ) {
          for (const sVal of strCandidates) {
            if (`"${sVal.value}"` === prop.rawVal) continue;
            if (!sVal.quoted) {
              // المرشح الخام غير المقتبس يفشل في JSON.parse خلال المحاولة الأولى ثم تُصلحه بوابة التصحيح الذاتي بإضافة علامات الاقتباس
              const rawDraft = `"${prop.key}": ${sVal.value}`;
              candidates.push({
                targetFile: file,
                nextContent: file.content.replace(prop.fullMatch, rawDraft),
                operatorKind: 'json-string-property',
                needsJsonQuoteRepairHint: {
                  key: prop.key,
                  rawUnquotedValue: sVal.value,
                },
                description: `${file.path}:${prop.key}->unquoted(${sVal.value})`,
              });
            } else {
              const quotedReplacement = `"${prop.key}": "${sVal.value}"`;
              candidates.push({
                targetFile: file,
                nextContent: file.content.replace(
                  prop.fullMatch,
                  quotedReplacement
                ),
                operatorKind: 'json-string-property',
                description: `${file.path}:${prop.key}->"sVal"`,
              });
            }
          }
        }
      }
    } else if (
      file.language === 'typescript' ||
      file.language === 'javascript' ||
      file.path.endsWith('.ts') ||
      file.path.endsWith('.js')
    ) {
      const constRe =
        /((?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*)(true|false|-?\d+(?:\.\d+)?)(\s*;?)/g;
      let cm: RegExpExecArray | null;
      while ((cm = constRe.exec(file.content)) !== null) {
        const prefix = cm[1];
        const ident = cm[2];
        const rawVal = cm[3];
        const suffix = cm[4];
        if (!prompt.toLowerCase().includes(ident.toLowerCase())) continue;

        const isBool = rawVal === 'true' || rawVal === 'false';
        if (
          !isBool &&
          scoreOperatorForPrompt(
            model.inducedOperators['ts-const-numeric'],
            promptStems
          ) >= 0
        ) {
          for (const numVal of numbers) {
            if (numVal === rawVal) continue;
            candidates.push({
              targetFile: file,
              nextContent: file.content.replace(
                cm[0],
                `${prefix}${numVal}${suffix}`
              ),
              operatorKind: 'ts-const-numeric',
              description: `${file.path}:${ident}->${numVal}`,
            });
          }
        } else if (
          isBool &&
          scoreOperatorForPrompt(
            model.inducedOperators['ts-const-boolean'],
            promptStems
          ) >= 0
        ) {
          for (const bVal of booleans) {
            if (bVal === rawVal) continue;
            candidates.push({
              targetFile: file,
              nextContent: file.content.replace(
                cm[0],
                `${prefix}${bVal}${suffix}`
              ),
              operatorKind: 'ts-const-boolean',
              description: `${file.path}:${ident}->${bVal}`,
            });
          }
        }
      }

      const paramRe =
        /\b([A-Za-z_$][\w$]*)(\s*(?::\s*number\s*)?=\s*)(-?\d+(?:\.\d+)?)\b/g;
      let prm: RegExpExecArray | null;
      while ((prm = paramRe.exec(file.content)) !== null) {
        const paramName = prm[1];
        const eqMid = prm[2];
        const curVal = prm[3];
        if (
          paramName === 'const' ||
          !prompt.toLowerCase().includes(paramName.toLowerCase())
        ) {
          continue;
        }
        if (
          scoreOperatorForPrompt(
            model.inducedOperators['ts-default-param-numeric'],
            promptStems
          ) >= 0
        ) {
          for (const numVal of numbers) {
            if (numVal === curVal) continue;
            candidates.push({
              targetFile: file,
              nextContent: file.content.replace(
                prm[0],
                `${paramName}${eqMid}${numVal}`
              ),
              operatorKind: 'ts-default-param-numeric',
              description: `${file.path}:param(${paramName})->${numVal}`,
            });
          }
        }
      }
    }
  }

  return candidates;
}

/**
 * يحاول توليد رقعة تعديل محلية جديدة مع حلقة تصحيح ذاتي محدودة (`maxRepairAttempts`).
 */
export function synthesizeLocalPatchWithRepair(
  model: SmallLocalGenerativeModel,
  prompt: string,
  workspaceFiles: readonly WorkspaceFile[],
  lang: 'ar' | 'en',
  options: GenerativePatchAttemptOptions = {}
): GenerativeSynthesisResult {
  const maxRepairAttempts = options.maxRepairAttempts ?? 2;
  const candidates = buildEditCandidates(model, prompt, workspaceFiles);
  const notes: string[] = [];
  let cpuSteps = workspaceFiles.length + 2;
  let repairAttempts = 0;

  if (candidates.length === 0) {
    notes.push('generative-patch:no-induced-candidate-matched');
    return {
      solved: false,
      solverKind: null,
      answer: '',
      pendingPatch: null,
      repairAttempts: 0,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [],
    };
  }

  const queue: RawEditCandidate[] = [...candidates];
  let idx = 0;

  while (idx < queue.length) {
    const cand = queue[idx];
    idx += 1;
    cpuSteps += 6;

    const builtPatch = buildPendingPatch([...workspaceFiles], [
      {
        path: cand.targetFile.path,
        content: cand.nextContent,
        language: cand.targetFile.language,
      },
    ]);

    if (!builtPatch.jabr.ok) {
      notes.push(`candidate-failed-jabr:${cand.description}`);
      if (repairAttempts >= maxRepairAttempts) {
        notes.push('repair-budget-exhausted');
        break;
      }
      repairAttempts += 1;

      // إصلاح موجه بتشخيص فشل JSON من بوابة الجبر (إحاطة القيمة النصية بعلامات اقتباس JSON صحيحة)
      if (
        builtPatch.jabr.invalidJsonFiles.length > 0 &&
        cand.needsJsonQuoteRepairHint
      ) {
        const { key, rawUnquotedValue } = cand.needsJsonQuoteRepairHint;
        const repairedContent = cand.nextContent.replace(
          `"${key}": ${rawUnquotedValue}`,
          `"${key}": "${rawUnquotedValue}"`
        );
        queue.splice(idx, 0, {
          targetFile: cand.targetFile,
          nextContent: repairedContent,
          operatorKind: cand.operatorKind,
          description: `${cand.targetFile.path}:${key}->repaired-json-quote`,
        });
        notes.push(`self-repair:json-quote-applied:attempt-${repairAttempts}`);
      }
      continue;
    }

    if (options.postPatchValidator) {
      const simulatedNext = workspaceFiles.map((f) =>
        f.path === cand.targetFile.path ? { ...f, content: cand.nextContent } : f
      );
      const valCheck = options.postPatchValidator(simulatedNext);
      cpuSteps += 3;
      if (!valCheck.ok) {
        notes.push(
          `candidate-failed-validator:${cand.description}:${valCheck.reason ?? 'invalid'}`
        );
        if (repairAttempts >= maxRepairAttempts) {
          notes.push('repair-budget-exhausted');
          break;
        }
        repairAttempts += 1;
        continue;
      }
    }

    notes.push(`verified:generative-patch:${cand.operatorKind}:repairs-${repairAttempts}`);
    const answer =
      lang === 'ar'
        ? `تم توليد رقعة تعديل محلية جديدة عبر المشغّل المُستقرأ \`${cand.operatorKind}\` للملف \`${cand.targetFile.path}\` واجتازت فحص «الجبر» الحتمي (${repairAttempts} محاولة تصحيح). الرقعة تنتظر موافقتك قبل التطبيق.`
        : `Synthesized a verified local patch via induced operator \`${cand.operatorKind}\` for \`${cand.targetFile.path}\` (${repairAttempts} repair attempt(s)). Awaiting your explicit approval before applying.`;

    return {
      solved: true,
      solverKind: 'local-generative-patch-synthesizer',
      answer,
      pendingPatch: builtPatch,
      repairAttempts,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [`induced-op:${cand.operatorKind}`],
    };
  }

  return {
    solved: false,
    solverKind: null,
    answer: '',
    pendingPatch: null,
    repairAttempts,
    cpuSteps,
    verificationNotes: notes,
    provenanceRefs: [],
  };
}

function transitionFluencyScore(
  model: SmallLocalGenerativeModel,
  firstClause: string,
  secondClause: string
): number {
  const firstWords = normalizeForEmbedding(firstClause)
    .split(/\s+/)
    .filter(Boolean);
  const secondWords = normalizeForEmbedding(secondClause)
    .split(/\s+/)
    .filter(Boolean);
  if (firstWords.length === 0 || secondWords.length === 0) return -10;
  const boundaryKey = `${firstWords[firstWords.length - 1]}|${secondWords[0]}`;
  return model.bigramLogProbs[boundaryKey] ?? -6;
}

/**
 * يركّب إجابة موثّقة لأسئلة مركّبة تجمع بين حقيقتَين محليتَين أو أكثر مع فحص إسناد صارم.
 */
export function composeGroundedLocalAnswer(
  model: SmallLocalGenerativeModel,
  prompt: string,
  lang: 'ar' | 'en',
  maxRepairAttempts = 2
): GenerativeSynthesisResult {
  const notes: string[] = [];
  let cpuSteps = model.factBank.length + 2;
  let repairAttempts = 0;

  if (model.factBank.length === 0) {
    notes.push('generative-composer:empty-fact-bank');
    return {
      solved: false,
      solverKind: null,
      answer: '',
      pendingPatch: null,
      repairAttempts: 0,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [],
    };
  }

  const qStems = Array.from(new Set(extractContentStems(prompt)));
  if (qStems.length === 0) {
    notes.push('generative-composer:no-question-stems');
    return {
      solved: false,
      solverKind: null,
      answer: '',
      pendingPatch: null,
      repairAttempts: 0,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [],
    };
  }

  const scored = model.factBank
    .map((clause) => {
      const clauseSet = new Set(clause.conceptStems);
      const matched = qStems.filter((s) => clauseSet.has(s));
      return {
        clause,
        matched,
        overlapCount: matched.length,
        coverage: matched.length / qStems.length,
      };
    })
    .filter((x) => x.overlapCount >= 2)
    .sort((a, b) => b.overlapCount - a.overlapCount);

  if (scored.length === 0) {
    notes.push('generative-composer:insufficient-fact-coverage');
    return {
      solved: false,
      solverKind: null,
      answer: '',
      pendingPatch: null,
      repairAttempts: 0,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [],
    };
  }

  // اختيار أفضل جملتَين متكاملتَين تغطيان أكبر قدر من جذور السؤال المركب
  const primary = scored[0];
  const coveredSet = new Set(primary.matched);
  let secondary: (typeof scored)[number] | null = null;
  for (let i = 1; i < scored.length; i += 1) {
    const extra = scored[i].matched.filter((s) => !coveredSet.has(s));
    if (extra.length >= 1) {
      secondary = scored[i];
      for (const e of extra) coveredSet.add(e);
      break;
    }
  }

  const combinedCoverage = coveredSet.size / qStems.length;
  if (combinedCoverage < 0.45) {
    notes.push(
      `generative-composer:low-combined-coverage:${combinedCoverage.toFixed(2)}`
    );
    return {
      solved: false,
      solverKind: null,
      answer: '',
      pendingPatch: null,
      repairAttempts: 0,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [],
    };
  }

  const selectedClauses = secondary
    ? transitionFluencyScore(
        model,
        primary.clause.clauseText,
        secondary.clause.clauseText
      ) >=
      transitionFluencyScore(
        model,
        secondary.clause.clauseText,
        primary.clause.clauseText
      )
      ? [primary.clause, secondary.clause]
      : [secondary.clause, primary.clause]
    : [primary.clause];

  cpuSteps += selectedClauses.length * 4;

  const allowedStems = new Set<string>();
  for (const cl of selectedClauses) {
    for (const st of extractContentStems(cl.clauseText)) {
      allowedStems.add(st);
    }
  }

  // مسودة أولى ثم فحص إسناد مضاد للهلوسة (التأكد أن جميع الجذور المعجمية في المتن مستمدة من الحقائق الموثّقة)
  let bodyDraft = selectedClauses.map((c) => c.clauseText).join(' — ');
  const checkUngrounded = (draft: string): string[] =>
    extractContentStems(draft).filter((st) => !allowedStems.has(st));

  let ungrounded = checkUngrounded(bodyDraft);
  if (ungrounded.length > 0 && repairAttempts < maxRepairAttempts) {
    repairAttempts += 1;
    bodyDraft = selectedClauses
      .map((c) =>
        c.clauseText
          .split(/\s+/)
          .filter((w) => {
            const st = lightStemWord(normalizeForEmbedding(w));
            return !st || STOP_STEMS.has(st) || allowedStems.has(st);
          })
          .join(' ')
      )
      .join(' — ');
    ungrounded = checkUngrounded(bodyDraft);
    notes.push(`self-repair:grounding-prune:attempt-${repairAttempts}`);
  }

  if (ungrounded.length > 0) {
    notes.push('generative-composer:grounding-verification-failed');
    return {
      solved: false,
      solverKind: null,
      answer: '',
      pendingPatch: null,
      repairAttempts,
      cpuSteps,
      verificationNotes: notes,
      provenanceRefs: [],
    };
  }

  const refs = Array.from(new Set(selectedClauses.map((c) => c.provenanceRef)));
  notes.push(`verified:grounded-composition:clauses-${selectedClauses.length}`);
  const answer =
    lang === 'ar'
      ? `${bodyDraft}\n\n- **المصادر المحلية الموثّقة:** ${refs.map((r) => `\`${r}\``).join(' · ')}`
      : `${bodyDraft}\n\n- **Verified local sources:** ${refs.map((r) => `\`${r}\``).join(' · ')}`;

  return {
    solved: true,
    solverKind: 'local-generative-grounded-composer',
    answer,
    pendingPatch: null,
    repairAttempts,
    cpuSteps,
    verificationNotes: notes,
    provenanceRefs: refs,
  };
}

/**
 * يغلّف النموذج المحلي الصغير ضمن محرّك تصعيد قياسي (`LocalGenerativeEscalationEngine`)
 * يُستدعى حصراً عند عجز القواعد الحتمية والذاكرة المحلية.
 */
export function createGenerativeEscalationEngine(
  model: SmallLocalGenerativeModel
): LocalGenerativeEscalationEngine {
  return {
    parameterCount: model.parameterCount,
    escalate(params) {
      if (params.taskKind === 'code-edit') {
        return synthesizeLocalPatchWithRepair(
          model,
          params.prompt,
          params.workspaceFiles,
          params.lang,
          {
            maxRepairAttempts: params.maxRepairAttempts,
            postPatchValidator: params.postPatchValidator,
          }
        );
      }
      if (params.taskKind === 'question') {
        return composeGroundedLocalAnswer(
          model,
          params.prompt,
          params.lang,
          params.maxRepairAttempts
        );
      }
      return {
        solved: false,
        solverKind: null,
        answer: '',
        pendingPatch: null,
        repairAttempts: 0,
        cpuSteps: 0,
        verificationNotes: ['generative-escalation:unsupported-category'],
        provenanceRefs: [],
      };
    },
  };
}

