import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDefaultLocalTierController, runBuiltinAgent } from '@/lib/agentEngine';
import { ALL_LOCAL_TASK_KINDS } from '@/lib/localLearningLoop';
import { trainSmallLocalGenerativeModel } from '@/lib/localSmallGenerative';
import {
  DEFAULT_GENERATIVE_RESOURCE_BUDGET,
  LocalTierController,
  compareThreeLocalTiersOnSuite,
  evaluateGenerativeTierPromotion,
  type ThreeTierComparisonReport,
} from '@/lib/localTaskCompletionBenchmark';
import {
  PHASE8_GENERATIVE_TRAINING_ITEMS,
  PHASE8_HOLDOUT_CASES,
  PHASE8_WORKSPACE_FILES,
  buildPhase8TrainedArtifacts,
} from './golden/localTaskCompletionCorpus';

const nodeRequire = createRequire(import.meta.url);

describe('Phase 8 — End-to-End Local Task Completion Benchmark, 3-Tier Comparison & Rollback', () => {
  it('Gate 1 — enforces a 60-case diverse holdout suite (12 per category) strictly isolated from all router, memory & generative training data', () => {
    expect(PHASE8_HOLDOUT_CASES).toHaveLength(60);

    const uniqueCaseIds = new Set(PHASE8_HOLDOUT_CASES.map((c) => c.caseId));
    const uniqueSourceGroups = new Set(
      PHASE8_HOLDOUT_CASES.map((c) => c.sourceGroup)
    );
    expect(uniqueCaseIds.size).toBe(60);
    expect(uniqueSourceGroups.size).toBe(60);

    for (const kind of ALL_LOCAL_TASK_KINDS) {
      const count = PHASE8_HOLDOUT_CASES.filter(
        (c) => c.expectedKind === kind
      ).length;
      expect(count).toBe(12);
    }

    const artifacts = buildPhase8TrainedArtifacts();
    const cleanComparison = compareThreeLocalTiersOnSuite({
      holdoutCases: PHASE8_HOLDOUT_CASES,
      routerTrainingExamples: artifacts.routerTrainingExamples,
      memory: artifacts.memory,
      specialist: artifacts.specialist,
      generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
      generativeModel: artifacts.generativeModel,
    });
    expect(cleanComparison.holdoutDisjointVerified).toBe(true);
    expect(cleanComparison.leakageFindings).toEqual([]);

    // Negative test: injecting a leaked holdout case sharing a generative training sourceGroup MUST reject
    const contaminatedComparison = compareThreeLocalTiersOnSuite({
      holdoutCases: [
        ...PHASE8_HOLDOUT_CASES,
        {
          caseId: 'leaked-case',
          sourceGroup: 'train:gen-db',
          expectedKind: 'code-edit',
          prompt: 'طلب مختلف في نفس مشروع التدريب',
          workspaceFiles: [],
          verifyEndToEnd: () => ({ completed: false, reason: 'leak-test' }),
        },
      ],
      routerTrainingExamples: artifacts.routerTrainingExamples,
      memory: artifacts.memory,
      specialist: artifacts.specialist,
      generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
      generativeModel: artifacts.generativeModel,
    });
    expect(contaminatedComparison.holdoutDisjointVerified).toBe(false);
    const leakedPromo = evaluateGenerativeTierPromotion(contaminatedComparison);
    expect(leakedPromo.verdict).toBe('reject');
    expect(leakedPromo.reasons).toContain('holdout-leakage-detected');
  });

  it('Gate 2 & 3 — measures end-to-end completion, repair attempts, latency & device memory across all 3 tiers under socket lockdown', () => {
    const netMod = nodeRequire('node:net') as typeof import('node:net');
    const tlsMod = nodeRequire('node:tls') as Record<string, unknown>;
    const httpMod = nodeRequire('node:http') as Record<string, unknown>;
    const httpsMod = nodeRequire('node:https') as Record<string, unknown>;
    const dnsMod = nodeRequire('node:dns') as Record<string, unknown>;

    const origSocket = netMod.Socket.prototype.connect;
    const origTls = tlsMod.connect;
    const origHttp = httpMod.request;
    const origHttps = httpsMod.request;
    const origDns = dnsMod.lookup;

    let socketAttempts = 0;
    const deny = (layer: string) => () => {
      socketAttempts += 1;
      throw new Error(`SOCKET_FORBIDDEN:${layer}`);
    };

    let comparison: ThreeTierComparisonReport;
    const artifacts = buildPhase8TrainedArtifacts();

    try {
      netMod.Socket.prototype.connect = deny(
        'net.connect'
      ) as typeof netMod.Socket.prototype.connect;
      tlsMod.connect = deny('tls.connect');
      httpMod.request = deny('http.request');
      httpsMod.request = deny('https.request');
      dnsMod.lookup = deny('dns.lookup');

      comparison = compareThreeLocalTiersOnSuite({
        holdoutCases: PHASE8_HOLDOUT_CASES,
        routerTrainingExamples: artifacts.routerTrainingExamples,
        memory: artifacts.memory,
        specialist: artifacts.specialist,
        generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
        generativeModel: artifacts.generativeModel,
        maxRepairAttempts: 2,
      });
    } finally {
      netMod.Socket.prototype.connect = origSocket;
      tlsMod.connect = origTls;
      httpMod.request = origHttp;
      httpsMod.request = origHttps;
      dnsMod.lookup = origDns;
    }

    expect(socketAttempts).toBe(0);

    const t1 = comparison.tiers['deterministic-rules'];
    const t2 = comparison.tiers['memory-retrieval'];
    const t3 = comparison.tiers['hybrid-small-generative'];

    // Strict end-to-end task completion progression: Rules < Memory/Retrieval < Hybrid Small Generative
    expect(t1.completionRate).toBeLessThan(t2.completionRate);
    expect(t2.completionRate).toBeLessThan(t3.completionRate);

    // Honest upper bound: complex multi-line refactors & out-of-corpus deep topics keep completion < 100%
    expect(t3.completionRate).toBeLessThan(1.0);
    expect(t3.completedCount).toBeGreaterThanOrEqual(45);

    // Escalation discipline: generative model invoked ONLY when needed (0 in Tier 1 & Tier 2, selective in Tier 3)
    expect(t1.generativeInvocationsCount).toBe(0);
    expect(t2.generativeInvocationsCount).toBe(0);
    expect(t3.generativeInvocationsCount).toBeGreaterThan(0);
    expect(t3.generativeInvocationsCount).toBeLessThan(30);
    expect(t3.perCategory.calculation.generativeInvocationsCount).toBe(0);
    expect(t3.perCategory['workspace-search'].generativeInvocationsCount).toBe(0);
    expect(t3.perCategory.other.generativeSolvedCount).toBe(0);
    expect(t3.generativeSolvedCount).toBe(7);

    // Self-repair attempts: verifies real multi-attempt repair rescued initially failing patches
    expect(t3.totalRepairAttempts).toBeGreaterThanOrEqual(2);
    expect(t3.repairedAndCompletedCount).toBeGreaterThanOrEqual(2);

    // Device resource measurement: memory footprint & CPU steps scale honestly across tiers
    expect(t1.meanCpuSteps).toBeLessThan(t2.meanCpuSteps);
    expect(t2.maxMemoryBytes).toBeLessThan(t3.maxMemoryBytes);
    expect(t3.p95DurationMs).toBeGreaterThanOrEqual(0);

    // Anti-cheating proof: an untrained (empty-corpus) generative model yields 0 parameters and 0 gain over Tier 2
    const emptyGenModel = trainSmallLocalGenerativeModel([], '0.0.0');
    expect(emptyGenModel.parameterCount).toBe(0);
    const emptyComparison = compareThreeLocalTiersOnSuite({
      holdoutCases: PHASE8_HOLDOUT_CASES,
      routerTrainingExamples: artifacts.routerTrainingExamples,
      memory: artifacts.memory,
      specialist: artifacts.specialist,
      generativeTrainingItems: [],
      generativeModel: emptyGenModel,
    });
    expect(
      emptyComparison.tiers['hybrid-small-generative'].completedCount
    ).toBe(emptyComparison.tiers['memory-retrieval'].completedCount);
    expect(evaluateGenerativeTierPromotion(emptyComparison).verdict).toBe(
      'reject'
    );
  });

  it('Gate 4A — enforces non-regression across all categories and resource budgets before promoting Tier 3', () => {
    const artifacts = buildPhase8TrainedArtifacts();
    const comparison = compareThreeLocalTiersOnSuite({
      holdoutCases: PHASE8_HOLDOUT_CASES,
      routerTrainingExamples: artifacts.routerTrainingExamples,
      memory: artifacts.memory,
      specialist: artifacts.specialist,
      generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
      generativeModel: artifacts.generativeModel,
    });

    const promo = evaluateGenerativeTierPromotion(
      comparison,
      DEFAULT_GENERATIVE_RESOURCE_BUDGET
    );
    expect(promo.verdict).toBe('promote');
    expect(promo.zeroCategoryRegression).toBe(true);
    expect(promo.regressedCaseIds).toEqual([]);
    expect(promo.newCasesSolvedIds.length).toBe(7);
    expect(promo.withinResourceBudget).toBe(true);

    // Negative check 1: Tight memory budget blocks promotion even when accuracy improves
    const tightMemPromo = evaluateGenerativeTierPromotion(comparison, {
      ...DEFAULT_GENERATIVE_RESOURCE_BUDGET,
      maxPeakMemoryBytes: 512,
    });
    expect(tightMemPromo.verdict).toBe('reject');
    expect(tightMemPromo.withinResourceBudget).toBe(false);
    expect(tightMemPromo.reasons).toContain('budget-exceeded:peak-memory');

    // Negative check 2: Simulated regression in a single non-target category ('other') blocks promotion
    const regressedSynthetic: ThreeTierComparisonReport = {
      ...comparison,
      tiers: {
        ...comparison.tiers,
        'hybrid-small-generative': {
          ...comparison.tiers['hybrid-small-generative'],
          perCategory: {
            ...comparison.tiers['hybrid-small-generative'].perCategory,
            other: {
              ...comparison.tiers['hybrid-small-generative'].perCategory.other,
              completedCount: 11,
              completionRate: Number((11 / 12).toFixed(4)),
            },
          },
        },
      },
    };
    const regressedPromo = evaluateGenerativeTierPromotion(regressedSynthetic);
    expect(regressedPromo.verdict).toBe('reject');
    expect(regressedPromo.zeroCategoryRegression).toBe(false);
  });

  it('Gate 4B — supports conditional promotion, runtime agentEngine integration, and instant rollback to the previous tier', () => {
    const artifacts = buildPhase8TrainedArtifacts();
    const comparison = compareThreeLocalTiersOnSuite({
      holdoutCases: PHASE8_HOLDOUT_CASES,
      routerTrainingExamples: artifacts.routerTrainingExamples,
      memory: artifacts.memory,
      specialist: artifacts.specialist,
      generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
      generativeModel: artifacts.generativeModel,
    });
    const validPromo = evaluateGenerativeTierPromotion(comparison);
    const rejectedPromo = evaluateGenerativeTierPromotion(comparison, {
      ...DEFAULT_GENERATIVE_RESOURCE_BUDGET,
      minNewCasesSolved: 999,
    });

    const controller = new LocalTierController({
      memory: artifacts.memory,
      specialist: artifacts.specialist,
    });
    expect(controller.getActiveTier()).toBe('memory-retrieval');

    // 1. Rejected promotion report CANNOT activate Tier 3
    const blockedAttempt = controller.promoteToGenerativeTier({
      promotionReport: rejectedPromo,
      generativeModel: artifacts.generativeModel,
    });
    expect(blockedAttempt.ok).toBe(false);
    expect(controller.getActiveTier()).toBe('memory-retrieval');

    // 2. Unseen edit fails in Tier 2 ('memory-retrieval')
    const unseenPrompt =
      'استبدل قيمة sessionIdleSec إلى 900 في src/sessionConfig.json';
    const beforePromoTurn = controller.executeTurn(
      unseenPrompt,
      PHASE8_WORKSPACE_FILES
    );
    expect(beforePromoTurn.status).toBe('local-limit-declared');

    // 3. Valid promotion activates 'hybrid-small-generative' and solves unseen edit without mutating files
    const promoted = controller.promoteToGenerativeTier({
      promotionReport: validPromo,
      generativeModel: artifacts.generativeModel,
    });
    expect(promoted.ok).toBe(true);
    expect(controller.getActiveTier()).toBe('hybrid-small-generative');

    const afterPromoTurn = controller.executeTurn(
      unseenPrompt,
      PHASE8_WORKSPACE_FILES
    );
    expect(afterPromoTurn.status).toBe('patch-awaiting-approval');
    expect(afterPromoTurn.requiresUserApproval).toBe(true);
    expect(afterPromoTurn.pendingPatch?.jabr.ok).toBe(true);

    // 4. Instant manual rollback restores 'memory-retrieval' immediately
    const rb = controller.rollbackToPreviousTier('operator-rollback-drill');
    expect(rb.rolledBackFrom).toBe('hybrid-small-generative');
    expect(rb.activeTier).toBe('memory-retrieval');
    expect(controller.getActiveTier()).toBe('memory-retrieval');

    const afterRollbackTurn = controller.executeTurn(
      unseenPrompt,
      PHASE8_WORKSPACE_FILES
    );
    expect(afterRollbackTurn.status).toBe('local-limit-declared');
    expect(afterRollbackTurn.generativeModelInvoked).toBe(false);

    // 5. Verify live runBuiltinAgent integration + clean rollback restoration on singleton controller
    const globalCtrl = getDefaultLocalTierController();
    try {
      globalCtrl.configureMemoryTier(artifacts.memory, artifacts.specialist);
      globalCtrl.promoteToGenerativeTier({
        promotionReport: validPromo,
        generativeModel: artifacts.generativeModel,
      });

      const agentTurn = runBuiltinAgent(
        unseenPrompt,
        'ar',
        'agent',
        'auto',
        [],
        [...PHASE8_WORKSPACE_FILES]
      );
      expect(agentTurn.updatedFiles).toEqual([]);
      expect(agentTurn.proposedPatch?.entries[0].path).toBe(
        'src/sessionConfig.json'
      );
      expect(agentTurn.localLearningReceipt?.executionTierUsed).toBe(
        'hybrid-small-generative'
      );
    } finally {
      // Restore singleton controller to default conservative state ('deterministic-rules')
      globalCtrl.rollbackToPreviousTier('test-cleanup-to-memory');
      globalCtrl.rollbackToPreviousTier('test-cleanup-to-deterministic');
      expect(globalCtrl.getActiveTier()).toBe('deterministic-rules');
    }
  });

  it('Gate 5 — verifies docs/evidence/phase8-local-completion-report.json matches live benchmark execution without drift', () => {
    const saved = JSON.parse(
      readFileSync(
        resolve(
          process.cwd(),
          'docs/evidence/phase8-local-completion-report.json'
        ),
        'utf8'
      )
    ) as {
      holdoutSuiteSize: number;
      holdoutDisjointVerified: boolean;
      tiers: Record<
        string,
        {
          completedCount: number;
          completionRate: number;
          totalRepairAttempts: number;
          repairedAndCompletedCount: number;
          generativeSolvedCount: number;
        }
      >;
      promotion: {
        verdict: string;
        newCasesSolvedIds: string[];
        regressedCaseIds: string[];
        zeroCategoryRegression: boolean;
      };
    };

    const artifacts = buildPhase8TrainedArtifacts();
    const live = compareThreeLocalTiersOnSuite({
      holdoutCases: PHASE8_HOLDOUT_CASES,
      routerTrainingExamples: artifacts.routerTrainingExamples,
      memory: artifacts.memory,
      specialist: artifacts.specialist,
      generativeTrainingItems: PHASE8_GENERATIVE_TRAINING_ITEMS,
      generativeModel: artifacts.generativeModel,
    });
    const promo = evaluateGenerativeTierPromotion(live);

    expect(saved.holdoutSuiteSize).toBe(live.totalHoldoutCases);
    expect(saved.holdoutDisjointVerified).toBe(live.holdoutDisjointVerified);
    for (const tierName of [
      'deterministic-rules',
      'memory-retrieval',
      'hybrid-small-generative',
    ] as const) {
      expect(saved.tiers[tierName].completedCount).toBe(
        live.tiers[tierName].completedCount
      );
      expect(saved.tiers[tierName].completionRate).toBe(
        live.tiers[tierName].completionRate
      );
      expect(saved.tiers[tierName].totalRepairAttempts).toBe(
        live.tiers[tierName].totalRepairAttempts
      );
      expect(saved.tiers[tierName].repairedAndCompletedCount).toBe(
        live.tiers[tierName].repairedAndCompletedCount
      );
      expect(saved.tiers[tierName].generativeSolvedCount).toBe(
        live.tiers[tierName].generativeSolvedCount
      );
    }
    expect(saved.promotion.verdict).toBe(promo.verdict);
    expect(saved.promotion.newCasesSolvedIds).toEqual(promo.newCasesSolvedIds);
    expect(saved.promotion.regressedCaseIds).toEqual(promo.regressedCaseIds);
    expect(saved.promotion.zeroCategoryRegression).toBe(
      promo.zeroCategoryRegression
    );
  });
});
