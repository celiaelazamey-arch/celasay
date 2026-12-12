import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_EXECUTION_TIERS } from '@/lib/localTaskCompletionBenchmark';
import {
  compareBenchmark,
  measureLocalBenchmark,
  type BenchmarkSnapshot,
} from '../tools/localBenchmark';

const saved = readFileSync('docs/evidence/phase8-local-completion-report.json', 'utf8');
const baseline: BenchmarkSnapshot = JSON.parse(saved);

function adjust(
  score: { completedCount: number; completionRate: number; totalCases: number },
  delta: number
) {
  score.completedCount += delta;
  score.completionRate = Number((score.completedCount / score.totalCases).toFixed(4));
}

describe('CELIA local benchmark regression gate', () => {
  it('reproduces the reviewed baseline; warmups and repetitions do not inflate the quality scores', () => {
    const { current, timings } = measureLocalBenchmark(1, 2);
    expect(JSON.stringify(current, null, 2) + '\n').toBe(saved);
    const result = compareBenchmark(baseline, current);
    expect(result.passed).toBe(true);
    expect(result.rows).toHaveLength(6);
    expect(result.rows.every((row) => row.deltaPercentagePoints === 0)).toBe(true);
    for (const tier of ALL_EXECUTION_TIERS) {
      expect(timings[tier].overall.samples).toBe(120);
      expect(timings[tier]['code-edit'].samples).toBe(24);
      expect(timings[tier].overall.p95Ms).toBeGreaterThanOrEqual(timings[tier].overall.p50Ms);
    }
  });

  it('gates overall completion independently for every tier and allows improvements', () => {
    for (const tier of ALL_EXECUTION_TIERS) {
      const lower = structuredClone(baseline);
      adjust(lower.tiers[tier], -1);
      const result = compareBenchmark(baseline, lower);
      expect(result.passed).toBe(false);
      expect(result.rows.filter((row) => row.regressed)).toEqual([
        expect.objectContaining({ tier, metric: 'overall', deltaPercentagePoints: -1.67 }),
      ]);
      expect(compareBenchmark(lower, baseline).passed).toBe(true);
    }
  });

  it('does not let a higher overall score mask one fewer successful edit', () => {
    const current = structuredClone(baseline);
    const tier = 'hybrid-small-generative';
    adjust(current.tiers[tier], 1);
    adjust(current.tiers[tier].perCategory['code-edit'], -1);
    const result = compareBenchmark(baseline, current);
    expect(result.passed).toBe(false);
    expect(result.rows.filter((row) => row.regressed)).toEqual([
      expect.objectContaining({ tier, metric: 'code-edit', deltaPercentagePoints: -8.33 }),
    ]);
  });

  it('refuses incompatible inputs, invalid rates, missing tiers and unsafe runs', () => {
    const bad = () => structuredClone(baseline);
    const wrongSize = bad();
    wrongSize.tiers['memory-retrieval'].perCategory['code-edit'].totalCases--;
    const badRate = bad();
    badRate.tiers['deterministic-rules'].completionRate = 1;
    const network = bad();
    network.tiers['hybrid-small-generative'].blockedEgressAttempts = 1;
    for (const invalid of [
      wrongSize,
      badRate,
      network,
      { ...baseline, tiers: {} },
      { ...baseline, holdoutInputsSha256: 'different' },
      { ...baseline, holdoutDisjointVerified: false },
    ]) {
      expect(() => compareBenchmark(invalid, baseline)).toThrow();
      expect(() => compareBenchmark(baseline, invalid)).toThrow();
    }
  });

  it(
    'CLI saves a real failed comparison without overwriting its reference or reusing stale results',
    { timeout: 30_000 },
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'celia-benchmark-'));
      const run = (file: string) =>
        spawnSync(process.execPath, [resolve('tools/benchmark.mjs'), '--baseline', file], {
          cwd: dir,
          encoding: 'utf8',
        });
      try {
        const reference = join(dir, 'before.json');
        const stronger = structuredClone(baseline);
        adjust(stronger.tiers['memory-retrieval'].perCategory['code-edit'], 1);
        writeFileSync(reference, JSON.stringify(stronger));
        const failed = run(reference);
        expect(failed.status, failed.stderr).toBe(1);
        expect(failed.stdout).toContain('REGRESSION memory-retrieval code-edit');
        expect(readFileSync(reference, 'utf8')).toBe(JSON.stringify(stronger));
        const report = join(dir, 'benchmark-results/report.json');
        const current = join(dir, 'benchmark-results/current.json');
        expect(readFileSync(current, 'utf8')).toBe(saved);
        expect(JSON.parse(readFileSync(report, 'utf8'))).toMatchObject({
          passed: false,
          warmups: 3,
          rounds: 30,
          timings: {
            'memory-retrieval': { overall: { samples: 1800 }, 'code-edit': { samples: 360 } },
          },
        });
        const missing = run('missing.json');
        expect(missing.status).toBe(2);
        expect(existsSync(report)).toBe(false);
        expect(existsSync(current)).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  );
});
