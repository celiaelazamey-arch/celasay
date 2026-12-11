import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  catalogIdFromTarget,
  classifyTaskComplexity,
  computeRoutingEfficiency,
  resolveModelCandidatesForRequest,
} from '../src/lib/models';
import { runAgentLoop } from '../src/lib/agentEngine';
import type { ApiSettings, WorkspaceFile } from '../src/types/arena';

const AUTO_SETTINGS: ApiSettings = {
  provider: 'auto',
  apiKey: '',
  baseUrl: '',
  customModel: '',
};

describe('Smart Model Routing & Honest Telemetry (Stage 4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
  });

  describe('classifyTaskComplexity', () => {
    it('classifies lightweight queries and lookups as simple tier', () => {
      const samples = [
        'اقرأ ولخص إعدادات التكوين في سطر واحد',
        'ما هو المفتاح الافتراضي في الملف؟',
        'لخص التقرير المرفق',
        'read the config.json file and summarize',
        'translate this sentence to Arabic',
      ];

      for (const prompt of samples) {
        const result = classifyTaskComplexity(prompt);
        expect(result.complexity).toBe('simple');
        expect(result.recommendedTier).toBe('fast_lite');
        expect(result.targetModelId).toBe('gemini-3.6-flash');
      }
    });

    it('classifies architectural, multi-file and security tasks as complex reasoning tier', () => {
      const complexSamples = [
        'أعد بناء الهيكلية المعمارية للنظام بالكامل مع إضافة مصادقة متعددة وقواعد بيانات',
        'Full-stack architecture refactoring with database migration and security audit',
        'إصلاح كود شامل وحل تعارضات الحلقات المتعددة في مسارات الترحيل',
        'Design multi-step deployment pipeline with distributed transaction isolation',
      ];

      for (const prompt of complexSamples) {
        const result = classifyTaskComplexity(prompt);
        expect(result.complexity).toBe('complex');
        expect(result.recommendedTier).toBe('reasoning_frontier');
        expect(result.targetModelId).toBe('claude-sonnet-5-5');
      }
    });

    it('triggers complex tier when filesCount >= 5 regardless of prompt wording', () => {
      const result = classifyTaskComplexity('اقرأ فقط', { filesCount: 6 });
      expect(result.complexity).toBe('complex');
      expect(result.targetModelId).toBe('claude-sonnet-5-5');
    });

    it('prioritizes complex triggers over simple words (Zero Degradation Quality Guard)', () => {
      const mixedPrompt = 'اقرأ الكود المعماري وقواعد البيانات ونفذ ترحيل أمني شامل';
      const result = classifyTaskComplexity(mixedPrompt);
      expect(result.complexity).toBe('complex');
      expect(result.recommendedTier).toBe('reasoning_frontier');
      expect(result.targetModelId).toBe('claude-sonnet-5-5');
    });

    it('falls back to moderate tier for standard coding requests', () => {
      const prompt = 'أضف زر تبديل الثيم في ترويسة التطبيق';
      const result = classifyTaskComplexity(prompt);
      expect(result.complexity).toBe('moderate');
      expect(result.recommendedTier).toBe('balanced');
      expect(result.targetModelId).toBe('gpt-6-luna');
    });
  });

  describe('resolveModelCandidatesForRequest & catalogIdFromTarget', () => {
    it('prioritizes gemini-3.6-flash when preferredCatalogModelId is simple tier and GEMINI_API_KEY exists', () => {
      process.env.OPENAI_API_KEY = 'mock-openai';
      process.env.GEMINI_API_KEY = 'mock-gemini';
      const candidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        ['openai', 'gemini', 'openrouter'],
        'gemini-3.6-flash'
      );
      expect(candidates[0]?.provider).toBe('gemini');
      expect(catalogIdFromTarget(candidates[0]!)).toBe('gemini-3.6-flash');
    });

    it('falls back honestly to gpt-6-luna when only OPENAI_API_KEY exists', () => {
      process.env.OPENAI_API_KEY = 'mock-openai';
      const candidates = resolveModelCandidatesForRequest(
        'auto',
        AUTO_SETTINGS,
        ['openai', 'gemini', 'openrouter'],
        'gemini-3.6-flash'
      );
      expect(candidates).toHaveLength(1);
      expect(catalogIdFromTarget(candidates[0]!)).toBe('gpt-6-luna');
    });
  });

  describe('computeRoutingEfficiency (Honest Telemetry)', () => {
    it('never fabricates latency improvement without a measured baseline and flags unmeasured tokens', () => {
      const efficiency = computeRoutingEfficiency('simple', {
        invokedModelId: 'gemini-3.6-flash',
      });
      expect(efficiency.taskComplexity).toBe('simple');
      expect(efficiency.intendedModelId).toBe('gemini-3.6-flash');
      expect(efficiency.routedModelId).toBe('gemini-3.6-flash');
      expect(efficiency.fallbackApplied).toBe(false);
      expect(efficiency.measuredTokens).toBe(false);
      expect(efficiency.latencyImprovementPct).toBeNull();
      expect(efficiency.unitCostReductionPct).toBeGreaterThanOrEqual(80);
      expect(efficiency.qualityPreserved).toBe(true);
    });

    it('computes exact integer micro-USD savings and latency delta when telemetry is measured', () => {
      const efficiency = computeRoutingEfficiency('simple', {
        invokedModelId: 'gemini-3.6-flash',
        inputTokens: 1000,
        outputTokens: 250,
        observedDurationMs: 140,
        baselineDurationMs: 400,
      });
      expect(efficiency.measuredTokens).toBe(true);
      expect(efficiency.estimatedCostMicroUsd).toBe(800);
      expect(efficiency.baselineCostMicroUsd).toBe(6750);
      expect(efficiency.unitCostReductionPct).toBe(88);
      expect(efficiency.latencyImprovementPct).toBe(65);
    });

    it('flags fallbackApplied=true and qualityPreserved=false when complex tier degrades to non-frontier model', () => {
      const degraded = computeRoutingEfficiency('complex', {
        invokedModelId: 'gpt-6-luna',
      });
      expect(degraded.intendedModelId).toBe('claude-sonnet-5-5');
      expect(degraded.routedModelId).toBe('gpt-6-luna');
      expect(degraded.fallbackApplied).toBe(true);
      expect(degraded.qualityPreserved).toBe(false);
    });
  });

  describe('runAgentLoop end-to-end invoked model alignment', () => {
    const sampleFiles: WorkspaceFile[] = [
      {
        path: 'config.json',
        content: '{"theme":"dark"}',
        originalContent: '{"theme":"dark"}',
        language: 'json',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    ];

    it('actually invokes Gemini endpoint for simple prompt when GEMINI_API_KEY is configured', async () => {
      process.env.OPENAI_API_KEY = 'mock-openai';
      process.env.GEMINI_API_KEY = 'mock-gemini';

      const calledUrls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          calledUrls.push(String(input));
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      action: 'final',
                      thinking: 'قراءة سريعة',
                      content: 'الثيم الافتراضي داكن.',
                      files: [],
                      suggestions: [],
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 500, completion_tokens: 100 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        })
      );

      const res = await runAgentLoop(
        'اقرأ ولخص إعدادات التكوين في سطر واحد',
        'ar',
        AUTO_SETTINGS,
        sampleFiles,
        { modelId: 'auto' }
      );

      expect(res).not.toBeNull();
      expect(new URL(calledUrls[0]!).hostname).toBe('generativelanguage.googleapis.com');
      expect(res?.executionProof?.modelRouting?.routedModelId).toBe('gemini-3.6-flash');
      expect(res?.executionProof?.modelRouting?.fallbackApplied).toBe(false);
      expect(res?.executionProof?.modelRouting?.measuredTokens).toBe(true);
    });

    it('honestly reports routedModelId=gpt-6-luna and fallbackApplied=true when only OPENAI_API_KEY exists', async () => {
      process.env.OPENAI_API_KEY = 'mock-openai';

      const calledUrls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          calledUrls.push(String(input));
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      action: 'final',
                      thinking: 'قراءة سريعة',
                      content: 'الثيم الافتراضي داكن.',
                      files: [],
                      suggestions: [],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        })
      );

      const res = await runAgentLoop(
        'اقرأ ولخص إعدادات التكوين في سطر واحد',
        'ar',
        AUTO_SETTINGS,
        sampleFiles,
        { modelId: 'auto' }
      );

      expect(res).not.toBeNull();
      expect(new URL(calledUrls[0]!).hostname).toBe('api.openai.com');
      expect(res?.executionProof?.modelRouting?.intendedModelId).toBe('gemini-3.6-flash');
      expect(res?.executionProof?.modelRouting?.routedModelId).toBe('gpt-6-luna');
      expect(res?.executionProof?.modelRouting?.fallbackApplied).toBe(true);
      expect(res?.executionProof?.modelRouting?.measuredTokens).toBe(false);
    });
  });
});
