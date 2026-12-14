import registerJson from '@/data/aiHistory.json';

/**
 * طبقة الوصول لسجل مسار «كيف بدأ الذكاء الاصطناعي؟» — طبقتان معلنَتَان:
 *
 * 1. «ما يقوله الفيديو» (eras): عصور الوثائقي بترتيبها، وكل عصر موسوم
 *    بمستوى مصدره (transcript / description / background) لأن النص
 *    المفرّغ المُستَرجَع ينقطع عند ELIZA (1966).
 * 2. «المختبر الحي» (lab): مختبر بايثون قياسي لكل عصر في
 *    tools/ai_history_labs/ — وبوابة `python3 tools/ai_history_engine.py
 *    --check` تفشل إن غاب ملفه أو علامته.
 *
 * المصدر الوحيد للحقيقة: src/data/aiHistory.json (يُبنى من لقطة الفيديو
 * الملتزَمة docs/evidence/afterzero-ai-history-capture-2026-12-13.md).
 */

export type AiHistorySourceLevel = 'transcript' | 'description' | 'background';

export interface AiHistoryLab {
  id: string;
  labelAr: string;
  path: string;
  marker: string;
  command: string;
  proves: string;
}

export interface AiHistoryEra {
  id: string;
  rank: number;
  yearLabel: string;
  yearSort: number;
  titleAr: string;
  titleEn: string;
  sourceLevel: AiHistorySourceLevel;
  sourceLevelAr: string;
  videoSays: string;
  secret: string;
  limit: string;
  lab: AiHistoryLab;
}

export interface AiHistoryRegister {
  meta: {
    source: string;
    sourceTitle: string;
    channel: string;
    uploadedAt: string;
    duration: string;
    capturedAt: string;
    captureEvidence: string;
    generatedBy: string;
    checkCommand: string;
    updateNote: string;
    transcriptCoverage: string;
    scope: string;
  };
  eras: AiHistoryEra[];
  labs: AiHistoryLab[];
}

export const aiHistory = registerJson as unknown as AiHistoryRegister;

/** العصور بترتيب الفيديو — تُقرأ من السجل لا من ثابت مكتوب. */
export function erasByRank(register: AiHistoryRegister = aiHistory): AiHistoryEra[] {
  return [...register.eras].sort((a, b) => a.rank - b.rank);
}

export interface AiHistoryTotals {
  eras: number;
  labs: number;
  transcriptEras: number;
  capturedAt: string;
  duration: string;
}

export function totals(register: AiHistoryRegister = aiHistory): AiHistoryTotals {
  return {
    eras: register.eras.length,
    labs: register.labs.length,
    transcriptEras: register.eras.filter((e) => e.sourceLevel === 'transcript').length,
    capturedAt: register.meta.capturedAt,
    duration: register.meta.duration,
  };
}
