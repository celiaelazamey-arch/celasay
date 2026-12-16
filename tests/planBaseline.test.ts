import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = resolve(ROOT, 'docs/evidence/plan-baseline-2026-12-16.json');
const CHECKER_PATH = resolve(ROOT, 'tools/planBaseline.mjs');

function loadBaseline() {
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
    source: { branch: string; commit: string; worktreeBeforeCapture: string };
    verification: {
      unitTests: { testFiles: number; testsPassed: number; testsFailed: number };
      fullGate: {
        stepsPassed: number;
        stepsTotal: number;
        steps: { number: number; name: string; status: string }[];
      };
    };
    readinessScore: {
      total: number;
      max: number;
      items: { id: string; value: number }[];
    };
    repositoryStats: {
      filesTotal: number;
      testsFiles: number;
      vitestSpecs: number;
      pythonTests: number;
      apiRoutes: number;
      protectedRoutes: number;
    };
  };
}

describe('wave-1 plan baseline evidence', () => {
  it('the pinned snapshot passes its byte-for-byte check without writing', () => {
    const before = readFileSync(BASELINE_PATH, 'utf8');
    const result = spawnSync(process.execPath, [CHECKER_PATH, '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 10_000,
    });
    const after = readFileSync(BASELINE_PATH, 'utf8');

    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).toContain('PASS — snapshot is byte-for-byte current');
    expect(after).toBe(before);
  });

  it('identifies the clean source tree and reports runtime test results', () => {
    const baseline = loadBaseline();

    expect(baseline.source).toEqual({
      branch: 'arena/0e567545-celasay',
      commit: 'ddeb4ae85f5f3b1338cbb54797cf764d913264f6',
      worktreeBeforeCapture: 'clean',
      note: 'Captured before adding this baseline generator, report, and test.',
    });
    expect(baseline.verification.unitTests).toMatchObject({
      testFiles: 198,
      testsPassed: 2862,
      testsFailed: 0,
    });
  });

  it('lists every passing full-gate step and keeps static/runtime test counts distinct', () => {
    const baseline = loadBaseline();

    expect(baseline.verification.fullGate.steps).toHaveLength(29);
    expect(baseline.verification.fullGate.steps.map((step) => step.number)).toEqual(
      Array.from({ length: 29 }, (_, index) => index + 1)
    );
    expect(baseline.verification.fullGate.steps.every((step) => step.status === 'PASS')).toBe(true);
    expect(baseline.verification.fullGate.stepsPassed).toBe(29);
    expect(baseline.verification.fullGate.stepsTotal).toBe(29);

    const staticReadinessCount = baseline.readinessScore.items.find((item) => item.id === 'tests')?.value;
    expect(staticReadinessCount).toBe(2080);
    expect(staticReadinessCount).not.toBe(baseline.verification.unitTests.testsPassed);
    expect(baseline.readinessScore).toMatchObject({ total: 8, max: 8 });
    expect(baseline.repositoryStats).toMatchObject({
      filesTotal: 806,
      testsFiles: 256,
      vitestSpecs: 204,
      pythonTests: 39,
      apiRoutes: 41,
      protectedRoutes: 34,
    });
  });
});
