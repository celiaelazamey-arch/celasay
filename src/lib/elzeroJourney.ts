import registerJson from '@/data/elzeroJourney.json';

/**
 * طبقة الوصول لسجل حلقة «رحلة النجاح في البرمجة بدون شهادة مع أسامة
 * الزيرو | بودكاست بترولي» (إذاعة مختلف) — طبقتان معلنتان:
 *
 * 1. «ما تقوله الحلقة» (chapters): 20 فصلًا بفواصل وصف رسمية، وكل فصل
 *    موسوم بمستوى مصدره لأن النص المفرّغ المُسترجَع ينقطع في منتصف
 *    جملة عن المستثمر السعودي.
 * 2. «المختبر الحي» (lab): مختبر بايثون قياسي في
 *    tools/elzero_journey_labs/ — وبوابة
 *    `python3 tools/elzero_journey_engine.py --check` تثبت مرساته.
 *
 * المصدر الوحيد للحقيقة: src/data/elzeroJourney.json (من لقطة
 * docs/evidence/elzero-journey-capture-2026-12-13.md).
 */

export type ElzeroJourneySourceLevel = 'transcript' | 'description' | 'background';

export interface ElzeroJourneyLab {
  id: string;
  labelAr: string;
  path: string;
  marker: string;
  command: string;
  proves: string;
}

export interface ElzeroJourneyChapter {
  id: string;
  rank: number;
  timestampLabel: string;
  timestampSeconds: number;
  titleAr: string;
  titleEn: string;
  sourceLevel: ElzeroJourneySourceLevel;
  sourceLevelAr: string;
  videoSays: string;
  secret: string;
  limit: string;
  lab: ElzeroJourneyLab;
}

export interface ElzeroJourneyRegister {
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
  chapters: ElzeroJourneyChapter[];
  labs: ElzeroJourneyLab[];
}

export const elzeroJourney = registerJson as unknown as ElzeroJourneyRegister;

/** الفصول بترتيب الحلقة الزمني — تُقرأ من السجل لا من ثابت مكتوب. */
export function chaptersByRank(register: ElzeroJourneyRegister = elzeroJourney): ElzeroJourneyChapter[] {
  return [...register.chapters].sort((a, b) => a.rank - b.rank);
}

export interface ElzeroJourneyTotals {
  chapters: number;
  labs: number;
  transcriptChapters: number;
  capturedAt: string;
  duration: string;
}

export function totals(register: ElzeroJourneyRegister = elzeroJourney): ElzeroJourneyTotals {
  return {
    chapters: register.chapters.length,
    labs: register.labs.length,
    transcriptChapters: register.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    capturedAt: register.meta.capturedAt,
    duration: register.meta.duration,
  };
}
