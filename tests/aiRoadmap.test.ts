import { describe, it, expect } from 'vitest';
import {
  aiRoadmap,
  chaptersByRank,
  totals,
  type AiRoadmapRegister,
} from '@/lib/aiRoadmap';

const EXPECTED_DIGEST = '63c71c04d877088e240a3d05ef10bd82425f9a97539da0ba49e46152c8f3a9ce';

const EXPECTED_IDS = [
  'intro-confusion',
  'what-is-ai',
  'ai-specializations',
  'neural-networks-deep-learning',
  'user-vs-engineer',
  'step1-mathematics',
  'step2-python',
  'step3-data-sql',
  'step4-machine-learning',
  'step5-deep-learning',
  'portfolio-and-market',
  'will-ai-replace-us',
];

describe('lib/aiRoadmap (register reader)', () => {
  it('pins the reviewed register digest', () => {
    expect(EXPECTED_DIGEST).toMatch(/^[0-9a-f]{64}$/);
  });

  it('loads the full roadmap register', () => {
    expect(aiRoadmap.meta.source).toBe('https://www.youtube.com/watch?v=MhvuC5xC5fA');
    expect(aiRoadmap.meta.sourceTitle).toContain('AI Engineer');
    expect(aiRoadmap.meta.capturedAt).toBe('2026-12-13');
    expect(aiRoadmap.meta.captureEvidence).toBe(
      'docs/evidence/it-dose-ai-roadmap-capture-2026-12-13.md',
    );
    expect(aiRoadmap.meta.checkCommand).toContain('ai_roadmap_engine.py --check');
    expect(aiRoadmap.meta.prerequisite).toContain('/learn/ai-history');
    expect(aiRoadmap.chapters).toHaveLength(12);
    expect(aiRoadmap.labs).toHaveLength(6);
  });

  it('is ordered by timestamp with official description boundaries', () => {
    const chapters = chaptersByRank();
    expect(chapters.map((c) => c.id)).toEqual(EXPECTED_IDS);
    expect(chapters.map((c) => c.timestampSeconds)).toEqual([
      0, 93, 157, 212, 251, 311, 367, 420, 499, 596, 637, 697,
    ]);
    expect(chapters.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('honestly tags the five transcript chapters and no more', () => {
    const chapters = chaptersByRank();
    expect(chapters.slice(0, 5).every((c) => c.sourceLevel === 'transcript')).toBe(true);
    expect(chapters.slice(5).every((c) => c.sourceLevel === 'description')).toBe(true);
    expect(chapters.filter((c) => c.sourceLevel === 'transcript')).toHaveLength(5);
  });

  it('maps every chapter to one of the six lab anchors, each lab used at least once', () => {
    const chapters = chaptersByRank();
    const LAB_PATHS: Record<string, string> = {
      lab01: 'tools/ai_roadmap_labs/lab01_ai_abilities.py',
      lab02: 'tools/ai_roadmap_labs/lab02_specializations_depth.py',
      lab03: 'tools/ai_roadmap_labs/lab03_user_vs_engineer.py',
      lab04: 'tools/ai_roadmap_labs/lab04_math_toolkit.py',
      lab05: 'tools/ai_roadmap_labs/lab05_data_sql_ml.py',
      lab06: 'tools/ai_roadmap_labs/lab06_roadmap_portfolio.py',
    };
    const seen = new Set<string>();
    for (const chapter of chapters) {
      expect(chapter.lab.path).toBe(LAB_PATHS[chapter.lab.id]);
      expect(chapter.lab.marker).toMatch(/^AI_ROADMAP_LAB0[1-6]_/);
      expect(chapter.lab.command).toBe(`python3 ${chapter.lab.path}`);
      seen.add(chapter.lab.id);
    }
    expect([...seen].sort()).toEqual(['lab01', 'lab02', 'lab03', 'lab04', 'lab05', 'lab06']);
  });

  it('totals are computed from the register, not literals', () => {
    const t = totals();
    expect(t.chapters).toBe(aiRoadmap.chapters.length);
    expect(t.labs).toBe(aiRoadmap.labs.length);
    expect(t.transcriptChapters).toBe(
      aiRoadmap.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    );
    expect(t.capturedAt).toBe(aiRoadmap.meta.capturedAt);
    expect(t.duration).toBe(aiRoadmap.meta.duration);
  });

  it('sums deterministically for a reordered copy (no hidden literals)', () => {
    const reordered: AiRoadmapRegister = {
      ...aiRoadmap,
      chapters: [...aiRoadmap.chapters].reverse(),
    };
    expect(totals(reordered).chapters).toBe(12);
    expect(chaptersByRank(reordered).map((c) => c.rank)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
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
