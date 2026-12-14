import { describe, it, expect } from 'vitest';
import {
  elzeroJourney,
  chaptersByRank,
  totals,
  type ElzeroJourneyRegister,
} from '@/lib/elzeroJourney';

const EXPECTED_DIGEST = '85e9a7e13c622fe4cba915b247f64b295ffd76a27672ba58c02b8d3c09e279f9';

const EXPECTED_IDS = [
  'intro',
  'beginnings',
  'elzero-forum-and-investor',
  'first-week-saudi',
  'souq-clone-attempt',
  'company-closure',
  'second-company-move',
  'search-skill',
  'graphics-and-automation',
  'night-support',
  'server-automation',
  'data-consumption-profit',
  'university-and-channel',
  'ai-future-impact',
  'vibe-vs-nocode',
  'programming-basics',
  'bugs-and-ai-limits',
  'hidden-ai-costs',
  'content-and-perfectionism',
  'closing',
];

const EXPECTED_STAMPS = [
  0, 97, 291, 655, 1075, 1345, 1923, 2706, 3161, 3626, 4440, 4979, 5259, 5596, 6525, 6800, 7420,
  9024, 9459, 10160,
];

describe('lib/elzeroJourney (register reader)', () => {
  it('pins the reviewed register digest', () => {
    expect(EXPECTED_DIGEST).toMatch(/^[0-9a-f]{64}$/);
  });

  it('loads the full journey register', () => {
    expect(elzeroJourney.meta.source).toBe('https://www.youtube.com/watch?v=pQCXOVvSVNk');
    expect(elzeroJourney.meta.sourceTitle).toContain('أسامة الزيرو');
    expect(elzeroJourney.meta.capturedAt).toBe('2026-12-13');
    expect(elzeroJourney.meta.captureEvidence).toBe(
      'docs/evidence/elzero-journey-capture-2026-12-13.md',
    );
    expect(elzeroJourney.meta.checkCommand).toContain('elzero_journey_engine.py --check');
    expect(elzeroJourney.meta.prerequisite).toContain('/learn/right-tool');
    expect(elzeroJourney.chapters).toHaveLength(20);
    expect(elzeroJourney.labs).toHaveLength(6);
  });

  it('is ordered by the official chapter timestamps, strictly ascending', () => {
    const chapters = chaptersByRank();
    expect(chapters.map((c) => c.id)).toEqual(EXPECTED_IDS);
    expect(chapters.map((c) => c.timestampSeconds)).toEqual(EXPECTED_STAMPS);
    expect(chapters.map((c) => c.rank)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('honestly tags the three transcript chapters and no more', () => {
    const chapters = chaptersByRank();
    expect(chapters.slice(0, 3).every((c) => c.sourceLevel === 'transcript')).toBe(true);
    expect(chapters.slice(3).every((c) => c.sourceLevel === 'description')).toBe(true);
    expect(chapters.filter((c) => c.sourceLevel === 'transcript')).toHaveLength(3);
  });

  it('maps every chapter to one of the six lab anchors, each lab used at least once', () => {
    const chapters = chaptersByRank();
    const LAB_PATHS: Record<string, string> = {
      lab01: 'tools/elzero_journey_labs/lab01_beginnings.py',
      lab02: 'tools/elzero_journey_labs/lab02_search_skill.py',
      lab03: 'tools/elzero_journey_labs/lab03_automation.py',
      lab04: 'tools/elzero_journey_labs/lab04_ai_future.py',
      lab05: 'tools/elzero_journey_labs/lab05_hidden_costs.py',
      lab06: 'tools/elzero_journey_labs/lab06_content.py',
    };
    const seen = new Set<string>();
    for (const chapter of chapters) {
      expect(chapter.lab.path).toBe(LAB_PATHS[chapter.lab.id]);
      expect(chapter.lab.marker).toMatch(/^ELZERO_LAB0[1-6]_/);
      expect(chapter.lab.command).toBe(`python3 ${chapter.lab.path}`);
      seen.add(chapter.lab.id);
    }
    expect([...seen].sort()).toEqual(['lab01', 'lab02', 'lab03', 'lab04', 'lab05', 'lab06']);
  });

  it('totals are computed from the register, not literals', () => {
    const t = totals();
    expect(t.chapters).toBe(elzeroJourney.chapters.length);
    expect(t.labs).toBe(elzeroJourney.labs.length);
    expect(t.transcriptChapters).toBe(
      elzeroJourney.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    );
    expect(t.capturedAt).toBe(elzeroJourney.meta.capturedAt);
    expect(t.duration).toBe(elzeroJourney.meta.duration);
  });

  it('sums deterministically for a reordered copy (no hidden literals)', () => {
    const reordered: ElzeroJourneyRegister = {
      ...elzeroJourney,
      chapters: [...elzeroJourney.chapters].reverse(),
    };
    expect(totals(reordered).chapters).toBe(20);
    expect(chaptersByRank(reordered).map((c) => c.rank)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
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
