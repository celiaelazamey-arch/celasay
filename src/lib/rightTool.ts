import registerJson from '@/data/rightTool.json';

/**
 * طبقة الوصول لسجل حلقة «وفّر 5 سنين من عمرك كانت هتضيع مع الأدوات
 * الخطأ» (أحمد ممدوح) — طبقتان معلنتان:
 *
 * 1. «ما تقوله الحلقة» (chapters): فصول بترتيب أجندة النقاط الخمس
 *    المعلنة، وكل فصل موسوم بمستوى مصدره لأن النص المفرّغ المُسترجَع
 *    ينقطع في منتصف جملة Claude. الحلقة لم تنشر فصولًا زمنية، لذا
 *    حقول الطابع الزمني null بالتصميم وبوابة المحرك ترفض أي ختم مُخترع.
 * 2. «المختبر الحي» (lab): مختبر بايثون قياسي في
 *    tools/right_tool_labs/ — وبوابة
 *    `python3 tools/right_tool_engine.py --check` تثبت مرساته.
 *
 * المصدر الوحيد للحقيقة: src/data/rightTool.json (من لقطة
 * docs/evidence/ahmed-mamdoh-right-tool-capture-2026-12-13.md).
 */

export type RightToolSourceLevel = 'transcript' | 'description' | 'background';

export interface RightToolLab {
  id: string;
  labelAr: string;
  path: string;
  marker: string;
  command: string;
  proves: string;
}

export interface RightToolChapter {
  id: string;
  rank: number;
  /** الحلقة لم تنشر فصولًا زمنية — null بالتصميم، لا رقم مُخترع. */
  timestampLabel: string | null;
  timestampSeconds: number | null;
  titleAr: string;
  titleEn: string;
  sourceLevel: RightToolSourceLevel;
  sourceLevelAr: string;
  videoSays: string;
  secret: string;
  limit: string;
  lab: RightToolLab;
}

export interface RightToolRegister {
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
  chapters: RightToolChapter[];
  labs: RightToolLab[];
}

export const rightTool = registerJson as unknown as RightToolRegister;

/** الفصول بترتيب أجندة الحلقة — تُقرأ من السجل لا من ثابت مكتوب. */
export function chaptersByRank(register: RightToolRegister = rightTool): RightToolChapter[] {
  return [...register.chapters].sort((a, b) => a.rank - b.rank);
}

export interface RightToolTotals {
  chapters: number;
  labs: number;
  transcriptChapters: number;
  capturedAt: string;
  duration: string;
}

export function totals(register: RightToolRegister = rightTool): RightToolTotals {
  return {
    chapters: register.chapters.length,
    labs: register.labs.length,
    transcriptChapters: register.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    capturedAt: register.meta.capturedAt,
    duration: register.meta.duration,
  };
}
