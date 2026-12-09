import { describe, expect, it } from 'vitest';
import {
  explainProofVerdict,
  validateExecutionProof,
  type ExecutionProof,
} from '@/lib/executionProof';

const VALID: ExecutionProof = {
  taskId: 'task-2026-12-09-001',
  goal: 'إصلاح fixture الاختبار حتى يمر verify_real وبوابات CI',
  planSteps: 3,
  toolResultsRefs: ['tools/verify_real.py --static-only --no-write', 'npm test'],
  acceptanceLinks: [
    {
      criterionId: 'criterion-1',
      evidenceRefs: ['verify_real exit=0', 'vitest 1520/1520'],
      status: 'pass',
    },
  ],
  residualRisks: [],
  unknownOutcome: false,
};

describe('validateExecutionProof', () => {
  it('PASS: كل الشروط مثبتة بلا مخاطر متبقية', () => {
    const res = validateExecutionProof(VALID);
    expect(res.ok).toBe(true);
    expect(res.verdict).toBe('PASS');
  });

  it('FAIL: unknownOutcome يُطيح بالمهمة مهما كانت بقية الحقول جيدة', () => {
    const res = validateExecutionProof({ ...VALID, unknownOutcome: true });
    expect(res.ok).toBe(false);
    expect(res.verdict).toBe('FAIL');
    expect(res.issues).toContain('unknown-outcome');
  });

  it('FAIL: شرط قبول بلا أدلة مرفوض لا مؤجّل', () => {
    const res = validateExecutionProof({
      ...VALID,
      acceptanceLinks: [{ criterionId: 'criterion-1', evidenceRefs: [], status: 'pass' }],
    });
    expect(res.ok).toBe(false);
    expect(res.verdict).toBe('FAIL');
    expect(res.issues).toContain('criterion-1-evidence-missing');
  });

  it('FAIL: دليل يحتوي سرًا (لا تنقية بل رفض)', () => {
    const fakeKey = 'sk-' + 'yyyyyyyyyyyyyyyyyyyyyyyyyy';
    const res = validateExecutionProof({
      ...VALID,
      acceptanceLinks: [
        { criterionId: 'criterion-1', evidenceRefs: [`استُخدم ${fakeKey}`], status: 'pass' },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.verdict).toBe('FAIL');
    expect(res.issues.some((issue) => issue.includes('contains-secret'))).toBe(true);
  });

  it('FAIL: taskId مشوّه', () => {
    const res = validateExecutionProof({ ...VALID, taskId: '!!' });
    expect(res.verdict).toBe('FAIL');
    expect(res.issues).toContain('task-id-malformed');
  });

  it('FAIL: planSteps غير صحيح', () => {
    const res = validateExecutionProof({ ...VALID, planSteps: 0 });
    expect(res.issues).toContain('plan-steps-must-be-positive-integer');
  });

  it('REVIEW: شروط مثبتة مع مخاطر متبقية', () => {
    const res = validateExecutionProof({ ...VALID, residualRisks: ['لم تُختبر إعادة النشر على الإنتاج'] });
    expect(res.ok).toBe(true);
    expect(res.verdict).toBe('REVIEW');
  });

  it('REVIEW: شرط غير مثبت (not-verified) لا يستحق PASS', () => {
    const res = validateExecutionProof({
      ...VALID,
      acceptanceLinks: [{ ...VALID.acceptanceLinks[0], status: 'not-verified' }],
    });
    expect(res.verdict).toBe('REVIEW');
  });

  it('REVIEW: للحقول المعطوبة غير القاسية — لا PASS صامت ولا FAIL قاسي', () => {
    const res = validateExecutionProof({ ...VALID, planSteps: 0, goal: 'قصير' });
    expect(res.ok).toBe(false);
    expect(res.verdict).toBe('REVIEW');
  });
});

describe('explainProofVerdict', () => {
  it('PASS نص صريح بالاعتماد', () => {
    const text = explainProofVerdict(validateExecutionProof(VALID));
    expect(text).toContain('PASS');
    expect(text).toContain('تُعتمد');
  });

  it('FAIL يسرد شروط الرفض القاسية', () => {
    const text = explainProofVerdict(validateExecutionProof({ ...VALID, unknownOutcome: true }));
    expect(text).toContain('FAIL');
    expect(text).toContain('unknown-outcome');
  });

  it('REVIEW يعلو على PASS تلقائيًا', () => {
    const text = explainProofVerdict(validateExecutionProof({ ...VALID, residualRisks: ['x'] }));
    expect(text).toContain('REVIEW');
  });
});
