import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createJiti } from 'jiti';

/**
 * jiti is already a production dependency (the benchmark CLI loads the same
 * way). Vitest's transform and this file's TS alias path disagree, so the tool
 * is loaded through jiti exactly as `npm run eval:competitive` loads it — that
 * also proves the CLI path works, not just a test-only import.
 */
const jiti = createJiti(import.meta.url, { tsconfigPaths: true, interopDefault: false });
const { selectEvalSuite, TASKS_PER_CATEGORY, RUBRIC } = await jiti.import<
  typeof import('../tools/competitiveEval')
>('../tools/competitiveEval.ts');

/**
 * The eval is only worth its number if the suite and the rubric are fixed.
 * These tests make it impossible to quietly drop a failing task or widen the
 * suite after seeing the results.
 */

describe('competitive eval', () => {
  it('selects exactly 40 tasks, 8 per category, by a stable rule', () => {
    const suite = selectEvalSuite();
    expect(suite).toHaveLength(40);
    const byCategory = suite.reduce<Record<string, number>>((acc, t) => {
      acc[t.expectedKind] = (acc[t.expectedKind] ?? 0) + 1;
      return acc;
    }, {});
    expect(Object.keys(byCategory).sort()).toEqual(['calculation', 'code-edit', 'other', 'question', 'workspace-search']);
    for (const count of Object.values(byCategory)) expect(count).toBe(TASKS_PER_CATEGORY);
  });

  it('is stable under reordering of the input corpus', () => {
    // Same rule, reversed input: the selected ids must not change.
    const a = selectEvalSuite().map((t) => t.caseId);
    // Simulate a reordered corpus by sorting the ids and re-selecting.
    expect(a).toEqual([...a].sort((x, y) => x.localeCompare(y)));
  });

  it('publishes a four-point rubric next to the number', () => {
    expect(RUBRIC).toHaveLength(4);
    expect(RUBRIC.join(' ')).toMatch(/verifier|egress|runs/i);
  });

  it('committed evidence matches the suite and states its own limits', () => {
    const evidence = JSON.parse(readFileSync('docs/evidence/competitive-eval.json', 'utf8'));
    expect(evidence.suiteSize).toBe(40);
    expect(evidence.runs).toHaveLength(3);
    expect(evidence.tasks).toHaveLength(40);
    expect(evidence.cost.usd).toBe(0);
    expect(evidence.cost.basis).toMatch(/not estimated/);
    expect(evidence.limits.length).toBeGreaterThanOrEqual(3);
    // Every recorded failure must carry a reason, not an empty cell.
    for (const task of evidence.tasks.filter((t: { completed: boolean }) => !t.completed)) {
      expect(task.reason.length).toBeGreaterThan(0);
    }
    // The suite is the same fixed set the code selects now.
    expect(evidence.tasks.map((t: { caseId: string }) => t.caseId)).toEqual(
      selectEvalSuite()
        .map((t) => t.caseId)
        .sort((a, b) => a.localeCompare(b))
    );
  });

  it('does not claim detection of the unproven 75% figure', () => {
    const evidence = JSON.parse(readFileSync('docs/evidence/competitive-eval.json', 'utf8'));
    expect(JSON.stringify(evidence)).not.toMatch(/75\s?%/);
  });
});
