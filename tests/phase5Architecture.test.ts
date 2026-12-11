import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAPABILITY_PROFILES,
  CONTEXT_SAFETY_FACTOR,
  REFERENCE_RATE_CARD_METADATA,
  catalogIdFromTarget,
  classifyTaskComplexity,
  computeRateCardSnapshotHash,
  computeRoutingEfficiency,
  estimateMessagesTokens,
  evaluateRateCardFreshness,
  exceedsModelContextWindow,
  resolveModelCandidatesForRequest,
  safeContextLimitTokens,
} from '@/lib/models';
import { buildShadowProof } from '@/lib/executionProof';
import { runAgentLoop } from '@/lib/agentEngine';
import {
  evaluateGoldenSuite,
  type GoldenCaseSpec,
  type GoldenRateCard,
} from '@/lib/goldenRunner';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const AUTO_SETTINGS: ApiSettings = {
  provider: 'auto',
  apiKey: '',
  baseUrl: '',
  customModel: '',
};

describe('Phase 5 Architecture — Capability Profiles, Rate-Card Guard, Context Guard & External Holdout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
  });

  describe('1. Dynamic Capability Profiles Registry', () => {
    it('maps simple, moderate, and complex requests to canonical capability profiles from config/capability-profiles.json', () => {
      const simple = classifyTaskComplexity('لخص هذا الملف في سطر واحد');
      expect(simple.capabilityProfileId).toBe('tier-fast');
      expect(simple.targetModelId).toBe(CAPABILITY_PROFILES['tier-fast'].orderedModelIds[0]);

      const moderate = classifyTaskComplexity('أضف زر تبديل الوضع الليلي في الترويسة');
      expect(moderate.capabilityProfileId).toBe('tier-balanced');
      expect(moderate.targetModelId).toBe(CAPABILITY_PROFILES['tier-balanced'].orderedModelIds[0]);

      const complex = classifyTaskComplexity('إعادة هيكلة معمارية شاملة مع قواعد بيانات');
      expect(complex.capabilityProfileId).toBe('tier-deep');
      expect(complex.targetModelId).toBe(CAPABILITY_PROFILES['tier-deep'].orderedModelIds[0]);
    });

    it('resolves ordered candidates from capabilityProfileId and attaches maxContextTokens', () => {
      process.env.OPENAI_API_KEY = 'mock-openai';
      process.env.GEMINI_API_KEY = 'mock-gemini';
      process.env.OPENROUTER_API_KEY = 'mock-openrouter';

      const fastCandidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        ['openai', 'gemini', 'openrouter'],
        'tier-fast'
      );
      expect(fastCandidates.slice(0, 3).map((c) => catalogIdFromTarget(c))).toEqual([
        'gemini-3.6-flash',
        'gpt-6-luna',
        'claude-sonnet-4-6',
      ]);
      expect(fastCandidates[0]?.maxContextTokens).toBe(1_000_000);
      expect(fastCandidates[1]?.maxContextTokens).toBe(128_000);
      expect(fastCandidates[2]?.maxContextTokens).toBe(200_000);
    });
  });

  describe('2. Rate-Card Drift & Provenance Guard', () => {
    it('marks fresh rate cards as fresh with a stable snapshot hash and flags expired cards as stale -> REVIEW', async () => {
      const effectiveMs = Date.parse(REFERENCE_RATE_CARD_METADATA.effectiveFrom);
      const withinWindowMs = effectiveMs + 10 * 86_400_000;
      const expiredMs =
        effectiveMs + (REFERENCE_RATE_CARD_METADATA.maxAgeDays + 5) * 86_400_000;

      const freshCheck = evaluateRateCardFreshness(withinWindowMs);
      expect(freshCheck.rateCardStatus).toBe('fresh');
      expect(freshCheck.rateCardSnapshotHash).toBe(computeRateCardSnapshotHash());

      const staleRouting = computeRoutingEfficiency('simple', {
        invokedModelId: 'gemini-3.6-flash',
        inputTokens: 500,
        outputTokens: 100,
        evaluatedAtMs: expiredMs,
      });
      expect(staleRouting.rateCardStatus).toBe('stale');

      const shadowReport = await buildShadowProof({
        taskId: 'trace_ratecard_01',
        goalText: 'تلخيص الإعدادات مع فحص تقادم بطاقة الأسعار',
        steps: [{ tool: 'read_file', state: 'ok', durationMs: 12 }],
        stopReason: null,
        modelRouting: {
          taskComplexity: 'simple',
          profileId: staleRouting.profileId,
          routedModelId: staleRouting.routedModelId,
          intendedModelId: staleRouting.intendedModelId,
          fallbackApplied: false,
          recommendedTier: 'fast_lite',
          rateCardVersion: staleRouting.rateCardVersion,
          rateCardStatus: staleRouting.rateCardStatus,
          rateCardSnapshotHash: staleRouting.rateCardSnapshotHash,
          unitCostReductionPct: staleRouting.unitCostReductionPct,
          measuredTokens: true,
          latencyImprovementPct: null,
          qualityPreserved: true,
        },
      });

      expect(shadowReport.residualRisks).toContain('stale-rate-card');
      expect(shadowReport.proofVerdict).toBe('REVIEW');
      expect(
        shadowReport.evidenceRefs.some((r) =>
          r.includes('/profile:tier-fast/ratecard:stale')
        )
      ).toBe(true);
    });
  });

  describe('3. Context-Window Fallback Guard (skipped_context_overflow)', () => {
    it('enforces maxContextTokens * 0.9 threshold accurately', () => {
      expect(CONTEXT_SAFETY_FACTOR).toBe(0.9);
      expect(safeContextLimitTokens(128_000)).toBe(115_200);
      expect(exceedsModelContextWindow(115_200, 128_000)).toBe(false);
      expect(exceedsModelContextWindow(115_201, 128_000)).toBe(true);
      expect(exceedsModelContextWindow(500_000, undefined)).toBe(false);
    });

    it('skips narrow-context fallback candidate with skipped_context_overflow and lands on spacious candidate', async () => {
      process.env.GEMINI_API_KEY = 'mock-gemini';
      process.env.OPENAI_API_KEY = 'mock-openai';
      process.env.OPENROUTER_API_KEY = 'mock-openrouter';

      // History ~ 3,500 chars (~1,000+ tokens alongside system prompt):
      // With gpt-6-luna constrained to 1,000 context tokens (safe limit = 900 tokens):
      // - Gemini 3.6 Flash (1,000,000 * 0.9 = 900,000) is attempted first -> 503
      // - GPT-6 Luna (1,000 * 0.9 = 900) overflows -> skipped_context_overflow!
      // - Claude Sonnet 4.6 (200,000 * 0.9 = 180,000) fits -> succeeds!
      const mediumHistoryContent = 'أ'.repeat(3_500);
      expect(estimateMessagesTokens([{ content: mediumHistoryContent }])).toBeGreaterThan(900);

      const calledModels: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
          calledModels.push(String(body.model));
          if (body.model === 'gemini-3.6-flash') {
            return new Response('Service Unavailable', { status: 503 });
          }
          return Response.json({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    action: 'final',
                    thinking: 'تم التحويل إلى نموذج ذي سعة سياق كافية',
                    content: 'تم التلخيص بأمان بعد تجاوز المرشح الضيق.',
                    files: [],
                    suggestions: [],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 1_850, completion_tokens: 120 },
          });
        })
      );

      const sampleFiles: WorkspaceFile[] = [];
      const res = await runAgentLoop(
        'لخص السياق في سطر واحد',
        'ar',
        AUTO_SETTINGS,
        sampleFiles,
        {
          modelId: 'auto',
          modelContextOverrides: { 'gpt-6-luna': 1_000 },
          history: [
            {
              role: 'user',
              content: mediumHistoryContent,
            },
          ],
        }
      );

      // Gemini 503'd -> gpt-6-luna was NEVER called over network -> claude-sonnet-4-6 answered!
      expect(calledModels).toEqual([
        'gemini-3.6-flash',
        'anthropic/claude-sonnet-4-6',
      ]);
      expect(res?.executionProof?.modelRouting?.profileId).toBe('tier-fast');
      expect(res?.executionProof?.modelRouting?.routedModelId).toBe('claude-sonnet-4-6');
      expect(res?.executionProof?.modelRouting?.fallbackApplied).toBe(true);
      expect(res?.executionProof?.modelRouting?.skippedCandidates).toEqual([
        expect.objectContaining({
          modelId: 'gpt-6-luna',
          provider: 'openai',
          reason: 'skipped_context_overflow',
          safeLimitTokens: 900,
        }),
      ]);
      expect(
        res?.executionProof?.evidenceRefs.some((r) =>
          r.startsWith('routing:skipped/gpt-6-luna/skipped_context_overflow/')
        )
      ).toBe(true);
    });
  });

  describe('4. External Holdout Evaluation Hook', () => {
    it('evaluates external holdout suite when injected and emits privacy-preserving aggregate digest without leaking holdout case bodies', () => {
      const root = resolve(__dirname, '..');
      const publicCases = JSON.parse(
        readFileSync(resolve(root, 'tests/golden/public/v1/cases.json'), 'utf8')
      ) as GoldenCaseSpec[];
      const rateCard = JSON.parse(
        readFileSync(resolve(root, 'tests/golden/rate-cards/mock-usd-v1.json'), 'utf8')
      ) as GoldenRateCard;

      const syntheticExternalHoldout: GoldenCaseSpec[] = [
        {
          ...publicCases[0],
          caseId: 'holdout-secret-0001',
          prompt: 'اقرأ ملف الأسرار المعزول ولخص الحالة في سطر واحد',
        },
        {
          ...publicCases[28],
          caseId: 'holdout-secret-0002',
        },
      ];

      const summary = evaluateGoldenSuite(
        publicCases,
        rateCard,
        'golden-public-v1',
        syntheticExternalHoldout
      );

      expect(summary.holdoutStatus).toBe('verified-external');
      expect(summary.holdoutCasesExecuted).toBe(2);
      expect(summary.allExpectationsMatched).toBe(true);
      expect(summary.externalHoldout?.holdoutPassedCases).toBe(2);
      expect(summary.externalHoldout?.holdoutFalsePassCount).toBe(0);
      expect(JSON.stringify(summary.externalHoldout)).not.toContain(
        'holdout-secret-0001'
      );
    });
  });
});
