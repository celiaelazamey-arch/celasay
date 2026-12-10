import { describe, expect, it } from 'vitest';
import {
  classifyTaskComplexity,
  computeRoutingEfficiency,
} from '../src/lib/models';

describe('Smart Model Routing & Token-to-Outcome Efficiency (Gate 3)', () => {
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
      // Even if it says "اقرأ", the presence of architectural/migration terms guarantees frontier reasoning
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

  describe('computeRoutingEfficiency (Benchmark Verification)', () => {
    it('proves >= 40% token savings and >= 30% speed boost for simple tier', () => {
      const efficiency = computeRoutingEfficiency('simple');
      expect(efficiency.taskComplexity).toBe('simple');
      expect(efficiency.routedModelId).toBe('gemini-3.6-flash');
      expect(efficiency.baselineModelId).toBe('claude-sonnet-5-5');
      expect(efficiency.tokenSavingsPct).toBeGreaterThanOrEqual(40);
      expect(efficiency.latencyImprovementPct).toBeGreaterThanOrEqual(30);
      expect(efficiency.qualityPreserved).toBe(true);
    });

    it('proves zero quality degradation for complex tier by maintaining frontier model', () => {
      const efficiency = computeRoutingEfficiency('complex');
      expect(efficiency.taskComplexity).toBe('complex');
      expect(efficiency.routedModelId).toBe('claude-sonnet-5-5');
      expect(efficiency.baselineModelId).toBe('claude-sonnet-5-5');
      expect(efficiency.qualityPreserved).toBe(true);
    });
  });
});
