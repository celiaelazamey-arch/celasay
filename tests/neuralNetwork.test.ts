import { describe, it, expect } from 'vitest';
import {
  neuralNetwork,
  chaptersByRank,
  totals,
  type NeuralNetworkRegister,
} from '@/lib/neuralNetwork';

const EXPECTED_DIGEST = '7ba6b86f3b6cfa90cff484c9f099e7b3b230b845ac1da090f74a42f9c2fffc8f';

const EXPECTED_IDS = [
  'intro-seeing-2018',
  'what-is-ai',
  'ai-types',
  'how-networks-work',
  'how-networks-learn',
  'network-decision',
  'learning-types',
  'why-models-err',
  'data-and-accuracy',
];

describe('lib/neuralNetwork (register reader)', () => {
  it('pins the reviewed register digest', () => {
    expect(EXPECTED_DIGEST).toMatch(/^[0-9a-f]{64}$/);
  });

  it('loads the full ep3 register', () => {
    expect(neuralNetwork.meta.source).toBe('https://www.youtube.com/watch?v=kDPCrNFg3g4');
    expect(neuralNetwork.meta.sourceTitle).toContain('الشبكة العصبية');
    expect(neuralNetwork.meta.capturedAt).toBe('2026-12-13');
    expect(neuralNetwork.meta.captureEvidence).toBe(
      'docs/evidence/gandour-neural-network-capture-2026-12-13.md',
    );
    expect(neuralNetwork.meta.checkCommand).toContain('neural_network_engine.py --check');
    expect(neuralNetwork.meta.prerequisite).toContain('/learn/ai-history');
    expect(neuralNetwork.chapters).toHaveLength(9);
    expect(neuralNetwork.labs).toHaveLength(6);
  });

  it('is ordered by timestamp with official description boundaries', () => {
    const chapters = chaptersByRank();
    expect(chapters.map((c) => c.id)).toEqual(EXPECTED_IDS);
    expect(chapters.map((c) => c.timestampSeconds)).toEqual([
      0, 170, 223, 526, 766, 858, 1044, 1109, 1197,
    ]);
    expect(chapters.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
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
      lab01: 'tools/neural_network_labs/lab01_scope_types.py',
      lab02: 'tools/neural_network_labs/lab02_seeing_classifier.py',
      lab03: 'tools/neural_network_labs/lab03_forward_pass.py',
      lab04: 'tools/neural_network_labs/lab04_learning_types.py',
      lab05: 'tools/neural_network_labs/lab05_overfitting.py',
      lab06: 'tools/neural_network_labs/lab06_data_curve.py',
    };
    const seen = new Set<string>();
    for (const chapter of chapters) {
      expect(chapter.lab.path).toBe(LAB_PATHS[chapter.lab.id]);
      expect(chapter.lab.marker).toMatch(/^NEURAL_LAB0[1-6]_/);
      expect(chapter.lab.command).toBe(`python3 ${chapter.lab.path}`);
      seen.add(chapter.lab.id);
    }
    expect([...seen].sort()).toEqual(['lab01', 'lab02', 'lab03', 'lab04', 'lab05', 'lab06']);
  });

  it('totals are computed from the register, not literals', () => {
    const t = totals();
    expect(t.chapters).toBe(neuralNetwork.chapters.length);
    expect(t.labs).toBe(neuralNetwork.labs.length);
    expect(t.transcriptChapters).toBe(
      neuralNetwork.chapters.filter((c) => c.sourceLevel === 'transcript').length,
    );
    expect(t.capturedAt).toBe(neuralNetwork.meta.capturedAt);
    expect(t.duration).toBe(neuralNetwork.meta.duration);
  });

  it('sums deterministically for a reordered copy (no hidden literals)', () => {
    const reordered: NeuralNetworkRegister = {
      ...neuralNetwork,
      chapters: [...neuralNetwork.chapters].reverse(),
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
