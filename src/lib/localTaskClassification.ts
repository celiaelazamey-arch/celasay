/**
 * G1 — تصنيف المهمة محليًا مع رجوع صريح عند انخفاض الثقة، واستخراج
 * التعبير الحسابي. مستخرجة حرفيًا من `localLearningLoop.ts`.
 */

import { toWesternDigits } from '@/lib/cells/arabicNormalizer';
import { computeLocalEmbedding, cosineSimilarity } from '@/lib/semanticMemory';
import {
  ALL_LOCAL_TASK_KINDS,
  type LocalSpecialistClassifier,
  type LocalTaskKind,
  type TaskClassificationDecision,
} from '@/lib/localLearningTypes';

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
