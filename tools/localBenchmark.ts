import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ALL_LOCAL_TASK_KINDS, runWithNetworkEgressBlocked } from '@/lib/localLearningLoop';
import {
  ALL_EXECUTION_TIERS,
  compareThreeLocalTiersOnSuite,
  evaluateGenerativeTierPromotion,
  type SingleCaseTierOutcome,
} from '@/lib/localTaskCompletionBenchmark';
import {
  PHASE8_GENERATIVE_TRAINING_ITEMS,
  PHASE8_HOLDOUT_CASES,
  buildPhase8TrainedArtifacts,
} from '../tests/golden/localTaskCompletionCorpus';

const suite = 'phase-8-local-end-to-end-completion';
const editCases = PHASE8_HOLDOUT_CASES.filter((c) => c.expectedKind === 'code-edit').length;
// Fingerprint the inputs, not functions (whose source depends on the TS loader).
const holdoutInputsSha256 = createHash('sha256')
  .update(JSON.stringify(PHASE8_HOLDOUT_CASES))
  .digest('hex');

function runOnce() {
  const { result, blockedAttempts } = runWithNetworkEgressBlocked(() => {
    const artifacts = buildPhase8TrainedArtifacts();
    const comparison = compareThreeLocalTiersOnSuite({
      ...artifacts,
      holdoutCases: PHASE8_HOLDOUT_CASES,
      generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
      maxRepairAttempts: 2,
    });
    return { comparison, model: artifacts.generativeModel };
  });
  const { comparison } = result;
  assert.equal(blockedAttempts, 0, 'Network access attempted during local training');
  assert(comparison.holdoutDisjointVerified, 'Holdout isolation failed');
  assert.equal(comparison.totalHoldoutCases, PHASE8_HOLDOUT_CASES.length);
  for (const tier of ALL_EXECUTION_TIERS) {
    const run = comparison.tiers[tier];
    assert.equal(run.blockedEgressAttempts, 0, `Network access attempted: ${tier}`);
    assert.equal(run.outcomes.length, comparison.totalHoldoutCases);
    assert(
      run.outcomes.every(
        (o, i) =>
          o.workspaceUnmutated &&
          o.caseId === PHASE8_HOLDOUT_CASES[i].caseId &&
          o.expectedKind === PHASE8_HOLDOUT_CASES[i].expectedKind &&
          Number.isFinite(o.durationMs) &&
          o.durationMs >= 0
      ),
      `Invalid outcome: ${tier}`
    );
  }
  return result;
}

function pick<T, K extends keyof T>(source: T, ...keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Pick<T, K>;
}

// Preserve the Phase 8 evidence format. No clocks, prompts or model weights in Git.
function snapshot({ comparison, model }: ReturnType<typeof runOnce>) {
  const common = ['totalCases', 'completedCount', 'completionRate', 'totalRepairAttempts'] as const;
  const generation = ['generativeInvocationsCount', 'generativeSolvedCount'] as const;
  const tiers = Object.fromEntries(
    ALL_EXECUTION_TIERS.map((tier) => {
      const row = comparison.tiers[tier];
      return [
        tier,
        {
          ...pick(
            row,
            'tier',
            ...common,
            'meanRepairAttempts',
            'repairedAndCompletedCount',
            'meanCpuSteps',
            'meanMemoryBytes',
            'maxMemoryBytes',
            ...generation,
            'blockedEgressAttempts'
          ),
          perCategory: Object.fromEntries(
            ALL_LOCAL_TASK_KINDS.map((kind) => [
              kind,
              pick(
                row.perCategory[kind],
                ...common,
                'repairedAndCompletedCount',
                'meanCpuSteps',
                'maxMemoryBytes',
                ...generation
              ),
            ])
          ),
        },
      ];
    })
  );
  return {
    schemaVersion: 1,
    phase: suite,
    generativeModelMetadata: pick(
      model,
      'version',
      'architecture',
      'notLargePretrainedLlm',
      'trainedFromItemCount',
      'parameterCount'
    ),
    holdoutSuiteSize: comparison.totalHoldoutCases,
    holdoutDisjointVerified: comparison.holdoutDisjointVerified,
    holdoutInputsSha256,
    tiers,
    promotion: pick(
      evaluateGenerativeTierPromotion(comparison),
      'verdict',
      'tier1CompletionRate',
      'tier2CompletionRate',
      'tier3CompletionRate',
      'completionDeltaVsTier2',
      'newCasesSolvedIds',
      'regressedCaseIds',
      'zeroCategoryRegression',
      'categoryDeltasVsTier2',
      'rollbackAvailable'
    ),
  };
}

export type BenchmarkSnapshot = ReturnType<typeof snapshot>;

function latency(rows: SingleCaseTierOutcome[]) {
  const times = rows.map((o) => o.durationMs).sort((a, b) => a - b);
  const samples = times.length;
  assert(samples > 0, 'Missing latency samples');
  return {
    samples,
    meanMs: Number((times.reduce((sum, n) => sum + n, 0) / samples).toFixed(4)),
    p50Ms: times[Math.ceil(samples * 0.5) - 1],
    p95Ms: times[Math.ceil(samples * 0.95) - 1],
  };
}

export function measureLocalBenchmark(warmups = 3, rounds = 30) {
  assert(Number.isInteger(warmups) && warmups >= 0, 'Invalid warmup count');
  assert(Number.isInteger(rounds) && rounds > 0, 'Invalid round count');
  for (let i = 0; i < warmups; i++) runOnce();
  const runs = Array.from({ length: rounds }, runOnce);
  const current = snapshot(runs[0]);
  const timings = Object.fromEntries(
    ALL_EXECUTION_TIERS.map((tier) => {
      const outcomes = runs.map((run) => run.comparison.tiers[tier].outcomes);
      // Repetitions improve the timing sample size, not the quality denominator.
      const decisions = outcomes.map((rows) => rows.map((o) => [o.completed, o.repairAttempts]));
      for (const round of decisions.slice(1)) {
        assert.deepEqual(round, decisions[0], `Non-deterministic results: ${tier}`);
      }
      const all = outcomes.flat();
      return [
        tier,
        {
          overall: latency(all),
          'code-edit': latency(all.filter((o) => o.expectedKind === 'code-edit')),
        },
      ];
    })
  );
  return { current, timings, warmups, rounds };
}

function validateScores(data: BenchmarkSnapshot, label: 'baseline' | 'measurement') {
  assert(
    data?.schemaVersion === 1 &&
      data.phase === suite &&
      data.holdoutDisjointVerified === true &&
      data.holdoutSuiteSize === PHASE8_HOLDOUT_CASES.length,
    `Invalid ${label} or incompatible suite`
  );
  // The original Phase 8 evidence predates the input digest. New snapshots include it.
  if (label === 'measurement' || data.holdoutInputsSha256 !== undefined) {
    assert.equal(data.holdoutInputsSha256, holdoutInputsSha256, `${label}: holdout inputs changed`);
  }
  assert(
    data.tiers && Object.keys(data.tiers).length === ALL_EXECUTION_TIERS.length,
    `${label}: incompatible tiers`
  );
  for (const tier of ALL_EXECUTION_TIERS) {
    const row = data.tiers[tier];
    assert(row?.tier === tier && row.blockedEgressAttempts === 0, `${label}: invalid tier ${tier}`);
    for (const [score, size] of [
      [row, data.holdoutSuiteSize],
      [row.perCategory?.['code-edit'], editCases],
    ] as const) {
      assert(
        size > 0 &&
          score?.totalCases === size &&
          Number.isInteger(score.completedCount) &&
          score.completedCount >= 0 &&
          score.completedCount <= size &&
          score.completionRate === Number((score.completedCount / size).toFixed(4)),
        `${label}: invalid count or rate for ${tier} (${size} cases)`
      );
    }
  }
}

export function compareBenchmark(baseline: BenchmarkSnapshot, current: BenchmarkSnapshot) {
  validateScores(baseline, 'baseline');
  validateScores(current, 'measurement');
  const rows = ALL_EXECUTION_TIERS.flatMap((tier) => {
    const before = baseline.tiers[tier];
    const after = current.tiers[tier];
    return (['overall', 'code-edit'] as const).map((metric) => {
      const a = metric === 'overall' ? before : before.perCategory[metric];
      const b = metric === 'overall' ? after : after.perCategory[metric];
      // Same cases on both sides: compare integer counts, never rounded percentages.
      const delta = b.completedCount - a.completedCount;
      return {
        tier,
        metric,
        totalCases: b.totalCases,
        before: a.completedCount,
        after: b.completedCount,
        beforeRate: a.completionRate,
        afterRate: b.completionRate,
        deltaPercentagePoints: Number(((100 * delta) / b.totalCases).toFixed(2)),
        regressed: delta < 0,
      };
    });
  });
  return { passed: rows.every((row) => !row.regressed), rows };
}
