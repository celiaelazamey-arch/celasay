/**
 * G1 — ذاكرة الأمثلة الموثّقة القابلة للتدقيق (`VerifiedExemplarMemory`).
 * مستخرجة حرفيًا من `localLearningLoop.ts` (واجهة إعادة التصدير تبقى هناك).
 */

import { scanTextForSensitiveLeakage } from '@/lib/localLearningGuards';
import {
  computeLocalEmbedding,
  cosineSimilarity,
  lightStemWord,
  normalizeForEmbedding,
} from '@/lib/semanticMemory';
import type {
  LocalTaskKind,
  RecalledExemplarMatch,
  VerifiedTaskExemplar,
} from '@/lib/localLearningTypes';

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
