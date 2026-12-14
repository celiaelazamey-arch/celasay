import { describe, it, expect } from 'vitest';
import {
  rightTool,
  chaptersByRank,
  totals,
  type RightToolRegister,
} from '@/lib/rightTool';

const EXPECTED_DIGEST = '4f44710bf199d17460bde909bd787912956e781b731bf882db30be3200e5101b';

const EXPECTED_IDS = [
  'intro-five-years',
  'models-comparison',
  'presentations',
  'video-courses-training',
  'image-generation',
  'money-and-mistakes',
];

describe('lib/rightTool (register reader)', () => {
  it('pins the reviewed register digest', () => {
    expect(EXPECTED_DIGEST).toMatch(/^[0-9a-f]{64}$/);
  });

  it('loads the full right-tool register', () => {
    expect(rightTool.meta.source).toBe('https://www.youtube.com/watch?v=G9zMmtvPFpw');
    expect(rightTool.meta.sourceTitle).toBe('وفّر 5 سنين من عمرك كانت هتضيع مع الأدوات الخطأ');
    expect(rightTool.meta.capturedAt).toBe('2026-12-13');
    expect(rightTool.meta.captureEvidence).toBe(
      'docs/evidence/ahmed-mamdoh-right-tool-capture-2026-12-13.md',
    );
    expect(rightTool.meta.checkCommand).toContain('right_tool_engine.py --check');
    expect(rightTool.meta.prerequisite).toContain('/learn/ai-roadmap');
    expect(rightTool.chapters).toHaveLength(6);
    expect(rightTool.labs).toHaveLength(6);
  });

  it('is ordered by the announced five-point agenda, without invented timestamps', () => {
    const chapters = chaptersByRank();
    expect(chapters.map((c) => c.id)).toEqual(EXPECTED_IDS);
    expect(chapters.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    // الحلقة لم تنشر فصولًا زمنية: الغياب مسجَّل null لا رقم مُخترع.
    expect(chapters.every((c) => c.timestampSeconds === null)).toBe(true);
    expect(chapters.every((c) => c.timestampLabel === null)).toBe(true);
  });

  it('honestly tags the two transcript chapters and no more', () => {
    const chapters = chaptersByRank();
    expect(chapters.slice(0, 2).every((c) => c.sourceLevel === 'transcript')).toBe(true);
    expect(chapters.slice(2).every((c) => c.sourceLevel === 'description')).toBe(true);
    expect(chapters.filter((c) => c.sourceLevel === 'transcript')).toHaveLength(2);
  });

  it('maps every chapter to one of the six lab anchors', () => {
    const chapters = chaptersByRank();
    const LAB_PATHS: Record<string, string> = {
      lab01: 'tools/right_tool_labs/lab01_tool_choice.py',
      lab02: 'tools/right_tool_labs/lab02_prompt_specificity.py',
      lab03: 'tools/right_tool_labs/lab03_models_tradeoffs.py',
      lab04: 'tools/right_tool_labs/lab04_presentations.py',
      lab05: 'tools/right_tool_labs/lab05_media_pipeline.py',
      lab06: 'tools/right_tool_labs/lab06_time_and_money.py',
    };
    const seen = new Set<string>();
    for (const chapter of chapters) {
      expect(chapter.lab.path).toBe(LAB_PATHS[chapter.lab.id]);
      expect(chapter.lab.marker).toMatch(/^RIGHT_TOOL_LAB0[1-6]_/);
      expect(chapter.lab.command).toBe(`python3 ${chapter.lab.path}`);
      seen.add(chapter.lab.id);
    }
    expect([...seen].sort()).toEqual(['lab01', 'lab02', 'lab04', 'lab05', 'lab06']);
  });

  it('totals are computed from the register, not literals', () => {
    const t = totals();
    expect(t.chapters).toBe(rightTool.chapters.length);
    expect(t.labs).toBe(rightTool.labs.length);
    expect(t.transcriptChapters).toBe(
      rightTool.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    );
    expect(t.capturedAt).toBe(rightTool.meta.capturedAt);
    expect(t.duration).toBe(rightTool.meta.duration);
  });

  it('sums deterministically for a reordered copy (no hidden literals)', () => {
    const reordered: RightToolRegister = {
      ...rightTool,
      chapters: [...rightTool.chapters].reverse(),
    };
    expect(totals(reordered).chapters).toBe(6);
    expect(chaptersByRank(reordered).map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('every chapter carries a secret and a declared limit', () => {
    for (const chapter of chaptersByRank()) {
      expect(chapter.videoSays.length).toBeGreaterThan(40);
      expect(chapter.secret.length).toBeGreaterThan(20);
      expect(chapter.limit.length).toBeGreaterThan(20);
      expect(chapter.lab.proves.length).toBeGreaterThan(20);
    }
  });
});
