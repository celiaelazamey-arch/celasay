import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLedgerFromObservations,
  classifyAdaptiveTaskConstraints,
  evaluateAdaptiveSplitExperiment,
  filterEligibleAdaptiveCandidates,
  getEmpiricalRoutingLedgerSnapshot,
  planAdaptiveRouting,
  resetEmpiricalRoutingLedger,
  scoreEligibleAdaptiveCandidates,
  type EmpiricalOutcomeObservation,
  type UnseenAdaptiveEvalTask,
} from '@/lib/adaptiveRouter';
import { resolveModelCandidatesForRequest } from '@/lib/models';
import { runAgentLoop } from '@/lib/agentEngine';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

const AUTO_SETTINGS: ApiSettings = {
  provider: 'auto',
  apiKey: '',
  baseUrl: '',
  customModel: '',
};

afterEach(() => {
  resetEmpiricalRoutingLedger();
  vi.unstubAllGlobals();
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
});

function seedAllProviders(): void {
  process.env.GEMINI_API_KEY = 'mock-gemini';
  process.env.OPENAI_API_KEY = 'mock-openai';
  process.env.OPENROUTER_API_KEY = 'mock-openrouter';
}

describe('Phase 6 — Measured Adaptive Model Routing', () => {
  describe('1. Task Classification & Hard Constraint Filtering', () => {
    it('classifies task categories and excludes candidates violating context, tool-loop, or JSON constraints before ranking', () => {
      seedAllProviders();
      const candidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        undefined,
        'tier-balanced'
      );

      const constraints = classifyAdaptiveTaskConstraints(
        'Perform a security audit on auth routes and fix token validation',
        {
          filesCount: 2,
          estimatedInputTokens: 120_000,
          requiresToolLoop: true,
          requiresStructuredJson: true,
        }
      );
      expect(constraints.taskCategory).toBe('verification-audit');

      // gpt-6-luna (128k * 0.9 = 115.2k) overflows 120k;
      // override claude-sonnet-4-6 to lack tool support -> only gemini-3.6-flash remains eligible!
      const { eligible, excluded } = filterEligibleAdaptiveCandidates(
        candidates,
        constraints,
        {
          'claude-sonnet-4-6': { supportsToolLoop: false },
        }
      );

      expect(excluded).toEqual([
        {
          modelId: 'gpt-6-luna',
          provider: 'openai',
          reason: 'excluded_context_overflow',
        },
        {
          modelId: 'claude-sonnet-4-6',
          provider: 'openrouter',
          reason: 'excluded_missing_tool_support',
        },
        {
          modelId: 'gpt-6-luna',
          provider: 'openrouter',
          reason: 'excluded_context_overflow',
        },
      ]);
      expect(eligible.map((c) => c.upstreamModel)).toEqual(['gemini-3.6-flash']);
    });
  });

  describe('2. Empirical Scoring & Honest Baseline Cost Delta Accounting', () => {
    it('ranks qualified models by measured passRate, failureRate, micro-USD cost, and latency, returning null savings when baseline is unmeasured', () => {
      seedAllProviders();
      const candidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        undefined,
        'tier-fast'
      );

      // Without baseline observations, measuredCostDeltaPctVsBaseline MUST be null (never fabricated)
      const observationsNoBaseline: EmpiricalOutcomeObservation[] = Array.from(
        { length: 6 },
        (_, idx) => ({
          calibrationCaseId: `cal-fast-gpt-${idx}`,
          complexity: 'simple',
          taskCategory: 'qa-brief',
          modelId: 'gpt-6-luna',
          provider: 'openai',
          passed: true,
          failed: false,
          costMicroUsd: 1_200,
          latencyMs: 320,
        })
      );
      const ledgerNoBaseline = buildLedgerFromObservations(observationsNoBaseline);
      const scoredNoBaseline = scoreEligibleAdaptiveCandidates(
        candidates,
        'simple',
        ledgerNoBaseline
      );
      expect(scoredNoBaseline[0].modelId).toBe('gpt-6-luna');
      expect(scoredNoBaseline[0].qualified).toBe(true);
      expect(scoredNoBaseline[0].measuredCostDeltaPctVsBaseline).toBeNull();

      // With explicit measured baseline (claude-sonnet-5-5 = 6,000 micro-USD), delta = (6000 - 1200)/6000 = 80%
      const withBaselineObs: EmpiricalOutcomeObservation[] = [
        ...observationsNoBaseline,
        ...Array.from({ length: 6 }, (_, idx) => ({
          calibrationCaseId: `cal-fast-gemini-${idx}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'gemini-3.6-flash',
          provider: 'gemini',
          passed: idx < 4, // passRate = 4/6 = 0.6667 < 0.85 quality floor!
          failed: false,
          costMicroUsd: 500,
          latencyMs: 210,
        })),
        ...Array.from({ length: 6 }, (_, idx) => ({
          calibrationCaseId: `cal-fast-base-${idx}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'claude-sonnet-5-5',
          provider: 'openrouter',
          passed: true,
          failed: false,
          costMicroUsd: 6_000,
          latencyMs: 950,
        })),
      ];
      const ledgerWithBaseline = buildLedgerFromObservations(withBaselineObs);
      const scored = scoreEligibleAdaptiveCandidates(
        candidates,
        'simple',
        ledgerWithBaseline
      );

      expect(scored[0].modelId).toBe('gpt-6-luna');
      expect(scored[0].measuredCostDeltaPctVsBaseline).toBe(80);
      const geminiScore = scored.find((s) => s.modelId === 'gemini-3.6-flash');
      expect(geminiScore?.qualified).toBe(false);
      expect(geminiScore?.disqualificationReason).toBe('quality-floor-unmet');
    });
  });

  describe('3. Shadow Mode Default in runAgentLoop', () => {
    it('computes shadow divergence without altering static invocation path and records actual invoked model & provider', async () => {
      seedAllProviders();
      // Calibration ledger favors gpt-6-luna on simple tasks, while static tier-fast starts with gemini-3.6-flash
      const ledger = buildLedgerFromObservations([
        ...Array.from({ length: 6 }, (_, i) => ({
          calibrationCaseId: `s-gpt-${i}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'gpt-6-luna',
          provider: 'openai',
          passed: true,
          failed: false,
          costMicroUsd: 1_100,
          latencyMs: 290,
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          calibrationCaseId: `s-gem-${i}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'gemini-3.6-flash',
          provider: 'gemini',
          passed: i < 5, // 5/6 = 0.8333 < 0.85 quality floor
          failed: false,
          costMicroUsd: 450,
          latencyMs: 200,
        })),
      ]);

      const calledModels: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
          calledModels.push(String(body.model));
          return Response.json({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    action: 'final',
                    thinking: 'تنفيذ عبر المسار الثابت مع تسجيل قرار الظل',
                    content: 'تمت الإجابة بنجاح.',
                    files: [],
                    suggestions: [],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 400, completion_tokens: 80 },
          });
        })
      );

      const sampleFiles: WorkspaceFile[] = [];
      const res = await runAgentLoop(
        'اشرح معنى الجبر في سطرين',
        'ar',
        AUTO_SETTINGS,
        sampleFiles,
        {
          modelId: 'auto',
          empiricalLedger: ledger, // default policy is mode: 'shadow'
        }
      );

      // Static path (gemini-3.6-flash) STILL executed, while shadow recorded gpt-6-luna divergence!
      expect(calledModels).toEqual(['gemini-3.6-flash']);
      const ar = res?.executionProof?.modelRouting?.adaptiveRouting;
      expect(ar?.mode).toBe('shadow');
      expect(ar?.staticPrimaryModelId).toBe('gemini-3.6-flash');
      expect(ar?.shadowSelectedModelId).toBe('gpt-6-luna');
      expect(ar?.invokedModelId).toBe('gemini-3.6-flash');
      expect(ar?.invokedProvider).toBe('gemini');
      expect(ar?.decisionStatus).toBe('shadow-diverges-from-static');
      expect(
        res?.executionProof?.evidenceRefs.some((ref) =>
          ref.includes(
            'routing:adaptive/shadow/shadow-diverges-from-static/pick:gpt-6-luna/invoked:gemini-3.6-flash@gemini'
          )
        )
      ).toBe(true);

      // Live outcome was also recorded into the in-memory ledger without PII
      const liveSnapshot = getEmpiricalRoutingLedgerSnapshot();
      expect(liveSnapshot.buckets['simple::gemini-3.6-flash']?.samples).toBe(1);
    });
  });

  describe('4. Scoped Canary Rollout & Automatic Static Fallback', () => {
    it('promotes qualified model on canary-scoped simple tasks and automatically falls back on provider 503 or sparse data', async () => {
      seedAllProviders();
      const richSimpleLedger = buildLedgerFromObservations(
        Array.from({ length: 6 }, (_, i) => ({
          calibrationCaseId: `c-gpt-${i}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'gpt-6-luna',
          provider: 'openai',
          passed: true,
          failed: false,
          costMicroUsd: 1_050,
          latencyMs: 260,
        }))
      );

      // Case A: Canary promotes gpt-6-luna first; when OpenAI returns 503, it falls back automatically to static gemini-3.6-flash!
      const calledModelsFailover: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
          calledModelsFailover.push(String(body.model));
          if (body.model === 'gpt-6-luna') {
            return new Response('Upstream overloaded', { status: 503 });
          }
          return Response.json({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    action: 'final',
                    thinking: 'رجوع تلقائي للمسار الثابت بعد فشل مزوّد الكناري',
                    content: 'تم التعافي عبر المسار الثابت.',
                    files: [],
                    suggestions: [],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 350, completion_tokens: 70 },
          });
        })
      );

      const failoverRes = await runAgentLoop(
        'ما معنى الجبر؟',
        'ar',
        AUTO_SETTINGS,
        [],
        {
          modelId: 'auto',
          empiricalLedger: richSimpleLedger,
          adaptivePolicy: {
            mode: 'canary',
            canaryComplexities: ['simple'],
          },
        }
      );

      expect(calledModelsFailover).toEqual(['gpt-6-luna', 'gemini-3.6-flash']);
      expect(
        failoverRes?.executionProof?.modelRouting?.adaptiveRouting?.decisionStatus
      ).toBe('canary-fallback-to-static');
      expect(
        failoverRes?.executionProof?.modelRouting?.adaptiveRouting?.fallbackReason
      ).toBe('upstream-provider-failover');
      expect(
        failoverRes?.executionProof?.modelRouting?.adaptiveRouting?.invokedModelId
      ).toBe('gemini-3.6-flash');

      // Case B: Out-of-scope complexity ('complex') stays on static tier-deep even in canary mode
      const complexCandidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        undefined,
        'tier-deep'
      );
      const complexPlan = planAdaptiveRouting({
        candidates: complexCandidates,
        constraints: {
          complexity: 'complex',
          profileId: 'tier-deep',
          taskCategory: 'verification-audit',
          estimatedInputTokens: 8_000,
          requiresToolLoop: true,
          requiresStructuredJson: true,
        },
        ledger: richSimpleLedger,
        policy: { mode: 'canary', canaryComplexities: ['simple'] },
      });
      expect(complexPlan.preExecutionFallbackReason).toBe('out-of-canary-scope');
      expect(complexPlan.orderedTargets[0].upstreamModel).toContain(
        'claude-sonnet-5-5'
      );

      // Case C: Sparse data (< minSamplesPerModel) automatically stays on static order
      const sparseLedger = buildLedgerFromObservations([
        {
          calibrationCaseId: 'sparse-1',
          complexity: 'simple',
          taskCategory: 'qa-brief',
          modelId: 'gpt-6-luna',
          provider: 'openai',
          passed: true,
          failed: false,
          costMicroUsd: 900,
          latencyMs: 200,
        },
      ]);
      const fastCandidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        undefined,
        'tier-fast'
      );
      const sparsePlan = planAdaptiveRouting({
        candidates: fastCandidates,
        constraints: {
          complexity: 'simple',
          profileId: 'tier-fast',
          taskCategory: 'qa-brief',
          estimatedInputTokens: 400,
          requiresToolLoop: true,
          requiresStructuredJson: true,
        },
        ledger: sparseLedger,
        policy: { mode: 'canary', canaryComplexities: ['simple'] },
      });
      expect(sparsePlan.preExecutionFallbackReason).toBe('insufficient-samples');
      expect(sparsePlan.orderedTargets[0].upstreamModel).toBe('gemini-3.6-flash');
    });
  });

  describe('5. Strict Calibration vs Holdout Split Disjointness & Claim Guard', () => {
    it('rejects overlapping calibration/eval case IDs and blocks live-superiority claims on synthetic replay', () => {
      seedAllProviders();
      const candidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        undefined,
        'tier-fast'
      );

      const calibration: EmpiricalOutcomeObservation[] = [
        ...Array.from({ length: 6 }, (_, i) => ({
          calibrationCaseId: `dev-case-${i}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'gpt-6-luna',
          provider: 'openai',
          passed: true,
          failed: false,
          costMicroUsd: 1_100,
          latencyMs: 280,
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          calibrationCaseId: `dev-case-${i}`,
          complexity: 'simple' as const,
          taskCategory: 'qa-brief' as const,
          modelId: 'gemini-3.6-flash',
          provider: 'gemini',
          passed: i < 4, // 67% pass rate on dev split
          failed: false,
          costMicroUsd: 420,
          latencyMs: 190,
        })),
      ];

      const unseenHoldout: UnseenAdaptiveEvalTask[] = [
        {
          evalCaseId: 'holdout-unseen-1',
          prompt: 'لخص مفهوم المقابلة في جملتين',
          estimatedInputTokens: 600,
          requiresToolLoop: true,
          requiresStructuredJson: true,
          outcomesByModel: {
            'gemini-3.6-flash': {
              passed: false,
              failed: false,
              costMicroUsd: 430,
              latencyMs: 200,
            },
            'gpt-6-luna': {
              passed: true,
              failed: false,
              costMicroUsd: 1_120,
              latencyMs: 275,
            },
          },
        },
        {
          evalCaseId: 'holdout-unseen-2',
          prompt: 'أعط مثالاً موجزاً على الرد إلى الأصول',
          estimatedInputTokens: 550,
          requiresToolLoop: true,
          requiresStructuredJson: true,
          outcomesByModel: {
            'gemini-3.6-flash': {
              passed: true,
              failed: false,
              costMicroUsd: 410,
              latencyMs: 195,
            },
            'gpt-6-luna': {
              passed: true,
              failed: false,
              costMicroUsd: 1_080,
              latencyMs: 265,
            },
          },
        },
      ];

      // 5a. Data leakage (dev-case-0 reused inside eval) MUST invalidate the experiment immediately!
      const leakedReport = evaluateAdaptiveSplitExperiment({
        calibrationObservations: calibration,
        unseenEvaluationTasks: [
          ...unseenHoldout,
          { ...unseenHoldout[0], evalCaseId: 'dev-case-0' },
        ],
        availableCandidates: candidates,
        evidenceSource: 'external-holdout-telemetry',
      });
      expect(leakedReport.disjointVerified).toBe(false);
      expect(leakedReport.leakageCaseIds).toEqual(['dev-case-0']);
      expect(leakedReport.claimPermitted).toBe(false);
      expect(leakedReport.liveSuperiorityClaimPermitted).toBe(false);

      // 5b. Disjoint synthetic replay allows internal comparison but FORBIDS liveSuperiorityClaimPermitted!
      const syntheticReport = evaluateAdaptiveSplitExperiment({
        calibrationObservations: calibration,
        unseenEvaluationTasks: unseenHoldout,
        availableCandidates: candidates,
        evidenceSource: 'deterministic-synthetic-replay',
      });
      expect(syntheticReport.disjointVerified).toBe(true);
      expect(syntheticReport.staticPassRate).toBe(0.5);
      expect(syntheticReport.adaptivePassRate).toBe(1);
      expect(syntheticReport.claimPermitted).toBe(true);
      expect(syntheticReport.liveSuperiorityClaimPermitted).toBe(false);

      // 5c. Disjoint external-holdout-telemetry permits bounded empirical claim on measured dimensions
      const externalHoldoutReport = evaluateAdaptiveSplitExperiment({
        calibrationObservations: calibration,
        unseenEvaluationTasks: unseenHoldout,
        availableCandidates: candidates,
        evidenceSource: 'external-holdout-telemetry',
      });
      expect(externalHoldoutReport.disjointVerified).toBe(true);
      expect(externalHoldoutReport.adaptivePassRate).toBeGreaterThan(
        externalHoldoutReport.staticPassRate
      );
      expect(externalHoldoutReport.liveSuperiorityClaimPermitted).toBe(true);
    });
  });
});
