import registerJson from '@/data/legendLaws.json';

/**
 * طبقة الوصول لسجل حلقة «هل تتوقف عن تعلم البرمجة؟» (أساطير البرمجة
 * والقوانين الأربعة) — طبقتان معلنتان:
 *
 * 1. «ما تقوله الحلقة» (chapters): فصول بفواصل وصف رسمية، وكل فصل موسوم
 *    بمستوى مصدره لأن النص المفرّغ المُستَرجَع ينقطع في فصل الـ80 ساعة.
 * 2. «المختبر الحي» (lab): مختبر بايثون قياسي في
 *    tools/legend_laws_labs/ — وبوابة
 *    `python3 tools/legend_laws_engine.py --check` تثبت مرساته.
 *
 * المصدر الوحيد للحقيقة: src/data/legendLaws.json (من لقطة
 * docs/evidence/legend-laws-capture-2026-12-13.md).
 */

export type LegendLawSourceLevel = 'transcript' | 'description' | 'background';

export interface LegendLawLab {
  id: string;
  labelAr: string;
  path: string;
  marker: string;
  command: string;
  proves: string;
}

export interface LegendLawChapter {
  id: string;
  rank: number;
  timestampLabel: string;
  timestampSeconds: number;
  titleAr: string;
  titleEn: string;
  sourceLevel: LegendLawSourceLevel;
  sourceLevelAr: string;
  videoSays: string;
  secret: string;
  limit: string;
  lab: LegendLawLab;
}

export interface LegendLawsRegister {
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
    prerequisite: string;
    scope: string;
  };
  chapters: LegendLawChapter[];
  labs: LegendLawLab[];
}

export const legendLaws = registerJson as unknown as LegendLawsRegister;

/** الفصول بترتيب الحلقة الزمني — تُقرأ من السجل لا من ثابت مكتوب. */
export function chaptersByRank(register: LegendLawsRegister = legendLaws): LegendLawChapter[] {
  return [...register.chapters].sort((a, b) => a.rank - b.rank);
}

export interface LegendLawTotals {
  chapters: number;
  labs: number;
  transcriptChapters: number;
  capturedAt: string;
  duration: string;
}

export function totals(register: LegendLawsRegister = legendLaws): LegendLawTotals {
  return {
    chapters: register.chapters.length,
    labs: register.labs.length,
    transcriptChapters: register.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    capturedAt: register.meta.capturedAt,
    duration: register.meta.duration,
  };
}
