import registerJson from '@/data/legendsMirror.json';

/**
 * طبقة الوصول لسجل «مرآة العظماء» — طبقتان معلنَتَان لا مخلوطتان:
 *
 * 1. «كما نشره المقال» (publishedClaims): ادعاءات مقال codingmirror حرفيًا بما
 *    فيها ما هو محل نظر تحريري — تُقرأ بتاريخها 2021 ولا تُصحَّح في البيانات.
 * 2. «تطبيقنا الهندسي» (lesson): درس مُستخرَج اجتهاديًا، مربوط بملف حقيقي في
 *    هذه الشجرة وعلامة نصّية فيه — والبوابة `python3 tools/legends_mirror.py
 *    --check` تفشل إن انحرف أحدهما (مطبَّق / جزئي / غائب كما في theories_gate).
 *
 * المصدر الوحيد للحقيقة: src/data/legendsMirror.json (يُبنى من لقطة المقال
 * الملتزَمة `docs/evidence/codingmirror-legends-capture-2026-12-13.md`).
 */

export interface LessonAnchor {
  path: string;
  marker: string;
}

export interface LegendLesson {
  principle: string;
  application: string;
  anchor: LessonAnchor;
}

export interface Legend {
  id: string;
  rank: number;
  nameAr: string;
  nameEn: string;
  publishedClaims: string[];
  sourceUrl: string;
  lesson: LegendLesson;
}

export interface LegendsRegister {
  meta: {
    source: string;
    sourceTitle: string;
    sourcePublished: string;
    capturedAt: string;
    captureEvidence: string;
    generatedBy: string;
    updateCommand: string;
    checkCommand: string;
    scope: string;
    correctionsNote: string;
  };
  legends: Legend[];
}

export const legendsMirror = registerJson as unknown as LegendsRegister;

/** العظماء بترتيب المقال 1..12 — يُقرأ من السجل لا من ثابت مكتوب. */
export function legendsByRank(register: LegendsRegister = legendsMirror): Legend[] {
  return [...register.legends].sort((a, b) => a.rank - b.rank);
}

export interface LegendsTotals {
  legends: number;
  lessons: number;
  anchors: number;
  capturedAt: string;
  sourcePublished: string;
}

export function totals(register: LegendsRegister = legendsMirror): LegendsTotals {
  return {
    legends: register.legends.length,
    lessons: register.legends.filter((l) => l.lesson.principle.trim() !== '').length,
    anchors: register.legends.filter((l) => l.lesson.anchor.path.trim() !== '').length,
    capturedAt: register.meta.capturedAt,
    sourcePublished: register.meta.sourcePublished,
  };
}
