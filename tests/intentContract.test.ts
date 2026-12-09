import { describe, expect, it } from 'vitest';
import {
  createIntentContract,
  summarizeIntentReadiness,
  validateIntentContract,
  type IntentContract,
  type IntentContractDraft,
} from '@/lib/intentContract';

const DRAFT: IntentContractDraft = {
  goal: 'إصلاح فشل CI في بوابة التحقق عبر تعديل fixture الاختبار',
  scope: {
    inScope: [{ id: 'scope-in-1', statement: 'اختبار بوابة التحقق وملف fixture' }],
    outOfScope: [{ id: 'scope-out-1', statement: 'ترحيلات قاعدة البيانات وسياسات الإنتاج' }],
  },
  acceptanceCriteria: [
    {
      id: 'criterion-1',
      statement: 'بوابة verify_real تمر على الشجرة النظيفة بلا أخطاء hardcoded_secrets',
      verify: 'python3 tools/verify_real.py --static-only --no-write',
    },
  ],
  constraints: ['لا تُفعّل أي علم إنتاج'],
  forbidden: ['تعديل الترحيل أو السياسات'],
  expectedOutputs: [{ id: 'output-1', statement: 'تعديل محدود لملف fixture' }],
  createdBy: 'owner',
};

const built = createIntentContract(DRAFT);
if (!built.normalized) throw new Error(`invalid test contract: ${built.issues.join(',')}`);
const VALID: IntentContract = built.normalized;

describe('Intent Contract v1 — البنية والبصمة', () => {
  it('يقبل كل الحقول المطلوبة مع إشارة تحقق واضحة', () => {
    const res = validateIntentContract(VALID);
    expect(res.ok).toBe(true);
    expect(res.issues).toEqual([]);
    expect(res.normalized?.scope.inScope).toHaveLength(1);
    expect(res.normalized?.scope.outOfScope).toHaveLength(1);
    expect(res.normalized?.expectedOutputs).toHaveLength(1);
    expect(res.normalized?.contractHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('البصمة حتمية مع اختلاف ترتيب مفاتيح الكائن', () => {
    const reordered = createIntentContract({
      createdBy: DRAFT.createdBy,
      expectedOutputs: DRAFT.expectedOutputs,
      forbidden: DRAFT.forbidden,
      constraints: DRAFT.constraints,
      acceptanceCriteria: DRAFT.acceptanceCriteria,
      scope: DRAFT.scope,
      goal: DRAFT.goal,
    });
    expect(reordered.ok).toBe(true);
    expect(reordered.normalized?.contractHash).toBe(VALID.contractHash);
  });

  it('يرفض تغيير العقد مع إبقاء البصمة القديمة', () => {
    const res = validateIntentContract({ ...VALID, goal: `${VALID.goal} الآن` });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('contract-hash-mismatch');
  });

  it('يرفض بصمة مفقودة أو مشوهة', () => {
    const withoutHash: Partial<IntentContract> = { ...VALID };
    delete withoutHash.contractHash;
    expect(validateIntentContract(withoutHash).issues).toContain('contract-hash-required');
    expect(validateIntentContract({ ...VALID, contractHash: 'abc' }).issues).toContain(
      'contract-hash-malformed'
    );
  });

  it('يرفض هدفًا قصيرًا', () => {
    const res = validateIntentContract({ ...VALID, goal: 'اصلاح' });
    expect(res.ok).toBe(false);
    expect(res.issues).toContain('goal-too-short');
  });

  it('يرفض عقدًا بلا نطاق داخل/خارج أو مخرجات متوقعة', () => {
    const res = validateIntentContract({
      ...VALID,
      scope: { inScope: [], outOfScope: [] },
      expectedOutputs: [],
    });
    expect(res.issues).toEqual(
      expect.arrayContaining(['scope-in-required', 'scope-out-required', 'expected-outputs-required'])
    );
  });

  it('يرفض طلبًا بلا شروط قبول', () => {
    const res = validateIntentContract({ ...VALID, acceptanceCriteria: [] });
    expect(res.issues).toContain('acceptance-criteria-required');
  });

  it('يرفض شرط قبول بلا طريقة تحقق', () => {
    const res = validateIntentContract({
      ...VALID,
      acceptanceCriteria: [{ id: 'c1', statement: 'شيء ما يحدث بالفعل هنا', verify: '' }],
    });
    expect(res.issues).toContain('criterion-1-verify-too-short');
  });

  it('يرفض معرفات شروط القبول المكررة', () => {
    const res = validateIntentContract({
      ...VALID,
      acceptanceCriteria: [
        { ...VALID.acceptanceCriteria[0] },
        { ...VALID.acceptanceCriteria[0] },
      ],
    });
    expect(res.issues.some((issue) => issue.includes('duplicate-id'))).toBe(true);
  });

  it('يرفض عقدًا يحتوي سرًا (رفض لا تنقية)', () => {
    const fakeKey = 'sk-' + 'zzzzzzzzzzzzzzzzzzzzzzzzzz';
    const res = validateIntentContract({ ...VALID, goal: `استخدم المفتاح ${fakeKey} لإصلاح البوابة` });
    expect(res.issues).toContain('goal-contains-secret');
  });

  it('يرفض مؤشرات التفكير المطوّل داخل العقد', () => {
    const res = validateIntentContract({
      ...VALID,
      constraints: ['chain of thought: فكّر ثم نفّذ'],
    });
    expect(res.issues).toContain('constraint-1-contains-chain-of-thought');
  });
});

describe('Intent Contract v1 — الغموض والتعارض بالعربية والإنجليزية', () => {
  it.each([
    'Improve it somehow without deciding what success means',
    'حسّنه فقط بأي طريقة ثم أخبرني',
  ])('يرصد هدفًا غامضًا: %s', (goal) => {
    const candidate = createIntentContract({ ...DRAFT, goal });
    expect(candidate.ok).toBe(false);
    expect(candidate.issues).toContain('goal-ambiguous');
  });

  it.each([
    {
      constraints: ['Must use network access'],
      forbidden: ['Do not use network access'],
    },
    {
      constraints: ['يجب الوصول إلى الشبكة'],
      forbidden: ['عدم الوصول إلى الشبكة'],
    },
  ])('يرصد المتطلبات المتعارضة حتميًا', ({ constraints, forbidden }) => {
    const candidate = createIntentContract({ ...DRAFT, constraints, forbidden });
    expect(candidate.ok).toBe(false);
    expect(candidate.issues).toContain('requirements-conflict');
  });
});

describe('summarizeIntentReadiness', () => {
  it('جاهز عند صحة العقد وبصمته', () => {
    expect(summarizeIntentReadiness(VALID)).toEqual({ readiness: 'ready', blocking: [] });
  });

  it('يحتاج إيضاحًا مع قائمة الحاجز', () => {
    const report = summarizeIntentReadiness({ ...VALID, goal: 'x' });
    expect(report.readiness).toBe('needs-clarification');
    expect(report.blocking).toContain('goal-too-short');
  });
});
