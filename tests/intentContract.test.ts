import { describe, expect, it } from 'vitest';
import {
  summarizeIntentReadiness,
  validateIntentContract,
  type IntentContract,
} from '@/lib/intentContract';

const VALID: IntentContract = {
  goal: 'إصلاح فشل CI في بوابة التحقق عبر تعديل fixture الاختبار',
  acceptanceCriteria: [
    {
      id: 'criterion-1',
      statement: 'بوابة verify_real تمر على الشجرة النظيفة بلا أخطاء hardcoded_secrets',
      verify: 'python3 tools/verify_real.py --static-only --no-write',
    },
  ],
  constraints: ['لا تُفعّل أي علم إنتاج'],
  forbidden: ['لا تعدّل الترحيل أو السياسات'],
  createdBy: 'owner',
};

describe('validateIntentContract', () => {
  it('يقبل عقدًا صحيحًا بـإشارة تحقق واضحة', () => {
    const res = validateIntentContract(VALID);
    expect(res.ok).toBe(true);
    expect(res.issues).toEqual([]);
    expect(res.normalized?.acceptanceCriteria).toHaveLength(1);
  });

  it('يرفض هدفًا قصيرًا', () => {
    const res = validateIntentContract({ ...VALID, goal: 'اصلاح' });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('goal-too-short');
  });

  it('يرفض طلبًا بلا شروط قبول', () => {
    const res = validateIntentContract({ ...VALID, acceptanceCriteria: [] });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('acceptance-criteria-required');
  });

  it('يرفض شرط قبول بلا إشارة تحقق', () => {
    const res = validateIntentContract({
      ...VALID,
      acceptanceCriteria: [{ id: 'c1', statement: 'شيء ما يحدث بالفعل هنا', verify: '' }],
    });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('criterion-1-verify-too-short');
  });

  it('يرفض معرفات مكررة', () => {
    const res = validateIntentContract({
      ...VALID,
      acceptanceCriteria: [
        { ...VALID.acceptanceCriteria[0] },
        { ...VALID.acceptanceCriteria[0] },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.issues.some((issue) => issue.includes('duplicate-id'))).toBe(true);
  });

  it('يرفض عقدًا يحتوي سرًا (لا تنقية بل رفض)', () => {
    const fakeKey = 'sk-' + 'zzzzzzzzzzzzzzzzzzzzzzzzzz';
    const res = validateIntentContract({ ...VALID, goal: `استخدم المفتاح ${fakeKey} لإصلاح البوابة` });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('goal-contains-secret');
  });

  it('يرفض مؤشرات التفكير المطوّل داخل العقد', () => {
    const res = validateIntentContract({
      ...VALID,
      constraints: ['chain of thought: فكّر ثم نفّذ'],
    });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('constraint-1-contains-chain-of-thought');
  });
});

describe('summarizeIntentReadiness', () => {
  it('جاهز عند صحة العقد', () => {
    expect(summarizeIntentReadiness(VALID)).toEqual({ readiness: 'ready', blocking: [] });
  });

  it('يحتاج إيضاحًا مع قائمة الحاجز', () => {
    const report = summarizeIntentReadiness({ ...VALID, goal: 'x' });
    expect(report.readiness).toBe('needs-clarification');
    expect(report.blocking).toContain('goal-too-short');
  });
});
