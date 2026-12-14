import registerJson from '@/data/aiRoadmap.json';

/**
 * طبقة الوصول لسجل حلقة «إزاي تبدأ في الذكاء الاصطناعي وتبقى
 * AI Engineer؟ | Roadmap 2026» (IT Dose) — طبقتان معلنتان:
 *
 * 1. «ما تقوله الحلقة» (chapters): فصول بفواصل وصف رسمية، وكل فصل موسوم
 *    بمستوى مصدره لأن النص المفرّغ المُستَرجَع ينقطع عند فصل
 *    المستخدم/المهندس (04:11).
 * 2. «المختبر الحي» (lab): مختبر بايثون قياسي في
 *    tools/ai_roadmap_labs/ — وبوابة
 *    `python3 tools/ai_roadmap_engine.py --check` تثبت مرساته.
 *
 * المصدر الوحيد للحقيقة: src/data/aiRoadmap.json (من لقطة
 * docs/evidence/it-dose-ai-roadmap-capture-2026-12-13.md).
 */

export type AiRoadmapSourceLevel = 'transcript' | 'description' | 'background';

export interface AiRoadmapLab {
  id: string;
  labelAr: string;
  path: string;
  marker: string;
  command: string;
  proves: string;
}

export interface AiRoadmapChapter {
  id: string;
  rank: number;
  timestampLabel: string;
  timestampSeconds: number;
  titleAr: string;
  titleEn: string;
  sourceLevel: AiRoadmapSourceLevel;
  sourceLevelAr: string;
  videoSays: string;
  secret: string;
  limit: string;
  lab: AiRoadmapLab;
}

export interface AiRoadmapRegister {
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
  chapters: AiRoadmapChapter[];
  labs: AiRoadmapLab[];
}

export const aiRoadmap = registerJson as unknown as AiRoadmapRegister;

/** الفصول بترتيب الحلقة الزمني — تُقرأ من السجل لا من ثابت مكتوب. */
export function chaptersByRank(register: AiRoadmapRegister = aiRoadmap): AiRoadmapChapter[] {
  return [...register.chapters].sort((a, b) => a.rank - b.rank);
}

export interface AiRoadmapTotals {
  chapters: number;
  labs: number;
  transcriptChapters: number;
  capturedAt: string;
  duration: string;
}

export function totals(register: AiRoadmapRegister = aiRoadmap): AiRoadmapTotals {
  return {
    chapters: register.chapters.length,
    labs: register.labs.length,
    transcriptChapters: register.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    capturedAt: register.meta.capturedAt,
    duration: register.meta.duration,
  };
}
