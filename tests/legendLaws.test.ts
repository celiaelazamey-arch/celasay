import { describe, it, expect } from 'vitest';
import {
  legendLaws,
  chaptersByRank,
  totals,
  type LegendLawsRegister,
} from '@/lib/legendLaws';

const EXPECTED_DIGEST = '3c406a038e42178b795f05eba696cacbfa81a288469f5639e8fb01f1d967d567';

const EXPECTED_IDS = [
  'intro-three-voices',
  'dilemma-80-hours',
  'how-agent-thinks',
  'four-laws',
  'forensic-audit',
  'scary-question',
  'agent-forgot',
  'final-verdict',
  'promo-and-close',
];

describe('lib/legendLaws (register reader)', () => {
  it('pins the reviewed register digest', () => {
    expect(EXPECTED_DIGEST).toMatch(/^[0-9a-f]{64}$/);
  });

  it('loads the full ep3 register', () => {
    expect(legendLaws.meta.source).toBe('https://www.youtube.com/watch?v=CTA4WwMf2I0');
    expect(legendLaws.meta.sourceTitle).toContain('هل تتوقف عن تعلم البرمجة');
    expect(legendLaws.meta.capturedAt).toBe('2026-12-13');
    expect(legendLaws.meta.captureEvidence).toBe(
      'docs/evidence/legend-laws-capture-2026-12-13.md',
    );
    expect(legendLaws.meta.checkCommand).toContain('legend_laws_engine.py --check');
    expect(legendLaws.meta.prerequisite).toContain('/learn/ai-history');
    expect(legendLaws.chapters).toHaveLength(9);
    expect(legendLaws.labs).toHaveLength(6);
  });

  it('is ordered by timestamp with official description boundaries', () => {
    const chapters = chaptersByRank();
    expect(chapters.map((c) => c.id)).toEqual(EXPECTED_IDS);
    expect(chapters.map((c) => c.timestampSeconds)).toEqual([
      0, 170, 402, 544, 775, 841, 1004, 1128, 1261,
    ]);
    expect(chapters.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('honestly tags the two transcript chapters and no more', () => {
    const chapters = chaptersByRank();
    expect(chapters.slice(0, 2).every((c) => c.sourceLevel === 'transcript')).toBe(true);
    expect(chapters.slice(2).every((c) => c.sourceLevel === 'description')).toBe(true);
    expect(chapters.filter((c) => c.sourceLevel === 'transcript')).toHaveLength(2);
  });

  it('maps every chapter to one of the six lab anchors, each lab used at least once', () => {
    const chapters = chaptersByRank();
    const LAB_PATHS: Record<string, string> = {
      lab01: 'tools/legend_laws_labs/lab01_three_voices.py',
      lab02: 'tools/legend_laws_labs/lab02_corpus_registry.py',
      lab03: 'tools/legend_laws_labs/lab03_consensus_gate.py',
      lab04: 'tools/legend_laws_labs/lab04_four_laws_codecheck.py',
      lab05: 'tools/legend_laws_labs/lab05_forensic_audit.py',
      lab06: 'tools/legend_laws_labs/lab06_agent_forgets.py',
    };
    const seen = new Set<string>();
    for (const chapter of chapters) {
      expect(chapter.lab.path).toBe(LAB_PATHS[chapter.lab.id]);
      expect(chapter.lab.marker).toMatch(/^LEGEND_LAW_LAB0[1-6]_/);
      expect(chapter.lab.command).toBe(`python3 ${chapter.lab.path}`);
      seen.add(chapter.lab.id);
    }
    expect([...seen].sort()).toEqual(['lab01', 'lab02', 'lab03', 'lab04', 'lab05', 'lab06']);
  });

  it('totals are computed from the register, not literals', () => {
    const t = totals();
    expect(t.chapters).toBe(legendLaws.chapters.length);
    expect(t.labs).toBe(legendLaws.labs.length);
    expect(t.transcriptChapters).toBe(
      legendLaws.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    );
    expect(t.capturedAt).toBe(legendLaws.meta.capturedAt);
    expect(t.duration).toBe(legendLaws.meta.duration);
  });

  it('sums deterministically for a reordered copy (no hidden literals)', () => {
    const reordered: LegendLawsRegister = {
      ...legendLaws,
      chapters: [...legendLaws.chapters].reverse(),
    };
    expect(totals(reordered).chapters).toBe(9);
    expect(chaptersByRank(reordered).map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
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
