import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TASK_BUDGET_UNITS,
  MAX_TASK_BUDGET_UNITS,
  estimateTaskCost,
  evaluateTaskBudget,
  resolveBudgetCap,
  summarizeSpend,
} from '@/lib/taskBudget';

/**
 * ميزانية المهمة: تقدير قبل التشغيل + سقف لكل مهمة + تلخيص الدفتر.
 * الأرقام حدود سلوك مثبتة هنا لا انطباعات: كل معامل وضع وكل قصّ سقف
 * له اختبار مقابل بسطر يُرى.
 */

describe('estimateTaskCost — تقدير قبل التشغيل', () => {
  it('المباشر: ألف رمز مقدّر = وحدة واحدة', () => {
    const est = estimateTaskCost({ prompt: 'x'.repeat(4_000), mode: 'direct' });
    expect(est.promptTokensEst).toBe(1_000);
    expect(est.estimatedUnits).toBe(1);
    expect(est.modeFactor).toBe(1);
    expect(est.basis).toContain('تقدير داخلي');
  });

  it('الوكيل: معامل الدورات يضرب التقدير في ثلاثة', () => {
    const est = estimateTaskCost({ prompt: 'x'.repeat(4_000), mode: 'agent' });
    expect(est.estimatedUnits).toBe(3);
  });

  it('المجلس: ستة أضعاف المباشر لنفس النص', () => {
    const est = estimateTaskCost({ prompt: 'x'.repeat(40_000), mode: 'council' });
    expect(est.promptTokensEst).toBe(10_000);
    expect(est.estimatedUnits).toBe(60);
  });

  it('الملفات تُحسب مع النص لا عليه', () => {
    const est = estimateTaskCost({
      prompt: '',
      files: [{ content: 'y'.repeat(8_000) }],
      mode: 'direct',
    });
    expect(est.filesTokensEst).toBe(2_000);
    expect(est.estimatedUnits).toBe(2);
  });

  it('الطلب الأصغر من وحدة يُقدّر بوحدة واحدة كحد أدنى', () => {
    const est = estimateTaskCost({ prompt: 'مرحبا', mode: 'direct' });
    expect(est.estimatedUnits).toBe(1);
  });

  it('حتمي: نفس المدخل يعطي نفس التقدير', () => {
    const input = { prompt: 'نص '.repeat(500), mode: 'battle' as const };
    expect(estimateTaskCost(input)).toEqual(estimateTaskCost(input));
  });
});

describe('resolveBudgetCap — حل السقف من مدخل غير موثوق', () => {
  it('الغياب ⟵ الافتراضي المعلن بلا قصّ', () => {
    expect(resolveBudgetCap(undefined)).toEqual({
      ok: true,
      capUnits: DEFAULT_TASK_BUDGET_UNITS,
      clamped: false,
      requested: null,
    });
    expect(resolveBudgetCap(null).ok).toBe(true);
  });

  it('رقم صالح ⟵ كما هو (والكسور تُقطع لا تُقرّب)', () => {
    expect(resolveBudgetCap(50)).toMatchObject({ ok: true, capUnits: 50, clamped: false });
    expect(resolveBudgetCap(7.9)).toMatchObject({ ok: true, capUnits: 7 });
  });

  it('فوق السقف الأقصى ⟵ يُقصّ ويُعلَن القصّ', () => {
    const r = resolveBudgetCap(99_999);
    expect(r).toMatchObject({ ok: true, capUnits: MAX_TASK_BUDGET_UNITS, clamped: true });
  });

  it('غير الصالح (نص/صفر/سالب/NaN) ⟵ مرفوض صراحة لا افتراضي صامت', () => {
    for (const bad of ['50', 0, -3, Number.NaN, true, {}, []]) {
      expect(resolveBudgetCap(bad).ok).toBe(false);
    }
  });
});

describe('evaluateTaskBudget — الحكم قبل الحرق', () => {
  it('داخل السقف ⟵ within بلا تجاوز', () => {
    expect(evaluateTaskBudget({ estimatedUnits: 60 }, 200)).toEqual({
      within: true,
      estimatedUnits: 60,
      capUnits: 200,
      overBy: 0,
    });
  });

  it('فوق السقف ⟵ التجاوز محسوبًا بالوحدة', () => {
    const v = evaluateTaskBudget({ estimatedUnits: 60 }, 50);
    expect(v.within).toBe(false);
    expect(v.overBy).toBe(10);
  });

  it('عند السقف تمامًا ⟵ داخل (الرفض لما فوقه فقط)', () => {
    expect(evaluateTaskBudget({ estimatedUnits: 50 }, 50).within).toBe(true);
  });
});

describe('summarizeSpend — تلخيص الدفتر', () => {
  it('يفصل المنفَّذ عن المحجوز عن الفاشل', () => {
    const summary = summarizeSpend([
      { kind: 'settled', units: 12 },
      { kind: 'settled', units: 3 },
      { kind: 'reserved', units: 40 },
      { kind: 'failed', units: 0 },
      { kind: 'failed', units: 99 },
    ]);
    expect(summary).toEqual({
      settledUnits: 15,
      reservedUnits: 40,
      failedCount: 2,
      settledCount: 2,
    });
  });

  it('الفارغ ⟵ أصفار صريحة', () => {
    expect(summarizeSpend([])).toEqual({
      settledUnits: 0,
      reservedUnits: 0,
      failedCount: 0,
      settledCount: 0,
    });
  });
});
