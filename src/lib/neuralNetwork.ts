import registerJson from '@/data/neuralNetwork.json';

/**
 * طبقة الوصول لسجل الحلقة الثالثة «الشبكة العصبية» (الغندور/وايدبوت) —
 * طبقتان معلنتان:
 *
 * 1. «ما تقوله الحلقة» (chapters): فصول بفواصل وصف رسمية، وكل فصل موسوم
 *    بمستوى مصدره لأن النص المفرّغ المُستَرجَع ينقطع عند الذكاء الفائق.
 * 2. «المختبر الحي» (lab): مختبر بايثون قياسي في
 *    tools/neural_network_labs/ — وبوابة
 *    `python3 tools/neural_network_engine.py --check` تثبت مرساته.
 *
 * متطلب قبلي معلن: مسار الجزء الأول /learn/ai-history.
 * المصدر الوحيد للحقيقة: src/data/neuralNetwork.json (من لقطة
 * docs/evidence/gandour-neural-network-capture-2026-12-13.md).
 */

export type NeuralSourceLevel = 'transcript' | 'description' | 'background';

export interface NeuralLab {
  id: string;
  labelAr: string;
  path: string;
  marker: string;
  command: string;
  proves: string;
}

export interface NeuralChapter {
  id: string;
  rank: number;
  timestampLabel: string;
  timestampSeconds: number;
  titleAr: string;
  titleEn: string;
  sourceLevel: NeuralSourceLevel;
  sourceLevelAr: string;
  videoSays: string;
  secret: string;
  limit: string;
  lab: NeuralLab;
}

export interface NeuralNetworkRegister {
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
  chapters: NeuralChapter[];
  labs: NeuralLab[];
}

export const neuralNetwork = registerJson as unknown as NeuralNetworkRegister;

/** الفصول بترتيب الحلقة الزمني — تُقرأ من السجل لا من ثابت مكتوب. */
export function chaptersByRank(register: NeuralNetworkRegister = neuralNetwork): NeuralChapter[] {
  return [...register.chapters].sort((a, b) => a.rank - b.rank);
}

export interface NeuralTotals {
  chapters: number;
  labs: number;
  transcriptChapters: number;
  capturedAt: string;
  duration: string;
}

export function totals(register: NeuralNetworkRegister = neuralNetwork): NeuralTotals {
  return {
    chapters: register.chapters.length,
    labs: register.labs.length,
    transcriptChapters: register.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    capturedAt: register.meta.capturedAt,
    duration: register.meta.duration,
  };
}
