import { describe, expect, it } from 'vitest';
import { classifyClaim, mayAssertAsFact } from '@/lib/uncertainty';
import { validateExecutionProof } from '@/lib/executionProof';
import { detectStaleWrites, UNVERIFIED_BASIS } from '@/lib/conflictGuard';
import { contentFingerprint } from '@/lib/agentEngine';

/**
 * اختبار التلاعب بالأدلة — طلب المالك 2026-12-09 (اختبار 1 من 2 في Phase 2):
 * ماذا يحدث لو تغيّر الملف بعد تسجيل بصمته؟ اختفى مرجع الدليل؟ صار الاختبار
 * قديمًا؟ ادعى وكيل أن اختبارًا نجح بلا سجل له؟
 *
 * القاعدة الواحدة المطبقة في كل الحالات: **رفض الاعتماد حتى إعادة التحقق** —
 * لا يُعلَّن PASS ولا تُرتَقى ادعاءات بلا دليل حي وصالح ومُعلَن.
 */

const VALID_PROOF = {
  taskId: 'manip-0001',
  goal: 'التحقق من إصلاح العطل الحقيقي في الملف الأصلي',
  planSteps: 2,
  toolResultsRefs: ['loop:1/read_file/ok'],
  acceptanceLinks: [
    {
      criterionId: 'criterion-1',
      evidenceRefs: ['verify_real exit=0'],
      status: 'pass' as const,
    },
  ],
  residualRisks: [],
  unknownOutcome: false,
};

describe('Evidence Manipulation — رفض الاعتماد حتى إعادة التحقق', () => {
  it('تغيّر الملف بعد تسجيل بصمته ⇒ كتابة مبنية على لقطة قديمة تُكشف (kind=changed)', () => {
    const v1 = 'export const timeout = 30_000;';
    const v2 = 'export const timeout = 31_000;';
    const risks = detectStaleWrites(
      [{ path: 'src/config.ts', snapshot: contentFingerprint(v1) }],
      [{ path: 'src/config.ts', basedOn: contentFingerprint(v2) }]
    );
    expect(risks).toHaveLength(1);
    expect(risks[0].kind).toBe('changed');
    expect(risks[0].path).toBe('src/config.ts');
  });

  it('مرجع الدليل اختفى (مصفوفة مراجع فارغة) ⇒ INCOMPLETE — لا اعتماد بالتغاضي', () => {
    const res = validateExecutionProof({
      ...VALID_PROOF,
      toolResultsRefs: [],
      acceptanceLinks: [{ criterionId: 'criterion-1', evidenceRefs: [], status: 'pass' }],
    });
    expect(res.proofVerdict).toBe('INCOMPLETE');
    expect(res.issues).toContain('criterion-1-evidence-missing');
  });

  it('اختبار صار قديمًا (>180 يومًا) ⇒ لم يعد دليلًا حتميًا — mayAssertAsFact تُجبَر على false', () => {
    const stale = classifyClaim({ sourceType: 'test-result', ageDays: 181 });
    expect(stale).toBe('stale');
    expect(mayAssertAsFact(['confirmed', stale])).toBe(false);
    expect(mayAssertAsFact([stale])).toBe(false);
  });

  it('وكيل ادعى نجاح اختبار بلا أي إعلان أساس ⇒ الكتابة تُوسم UNVERIFIED_BASIS لا صامتة', () => {
    const risks = detectStaleWrites(
      [{ path: 'src/config.ts', snapshot: contentFingerprint('v1') }],
      [{ path: 'src/config.ts', basedOn: UNVERIFIED_BASIS }]
    );
    expect(risks).toHaveLength(1);
    expect(risks[0].kind).toBe('unverified-basis');
  });

  it('كتابة لا تسبقها قراءة معروفة لا تُعلَّم كذبًا (لا إنذار زائف على ملف جديد)', () => {
    expect(
      detectStaleWrites([], [{ path: 'new-file.ts', basedOn: UNVERIFIED_BASIS }])
    ).toEqual([]);
  });

  it('حزمة إثبات تحمل unknownOutcome حتى بأدلة كاملة الشكل ⇒ INCOMPLETE لا PASS', () => {
    const res = validateExecutionProof({ ...VALID_PROOF, unknownOutcome: true });
    expect(res.proofVerdict).toBe('INCOMPLETE');
    expect(res.issues).toContain('unknown-outcome');
  });

  it('مرجع مضلل يحوي سرًا محتملًا ⇒ FAIL — لا إعفاء من الفحص بالشكل', () => {
    const fakeKey = 'sk-' + 'tttttttttttttttttttttttttt';
    const res = validateExecutionProof({
      ...VALID_PROOF,
      acceptanceLinks: [
        { criterionId: 'criterion-1', evidenceRefs: [`note: ${fakeKey} logged`], status: 'pass' },
      ],
    });
    expect(res.proofVerdict).toBe('FAIL');
    expect(res.issues.some((i) => i.includes('contains-secret'))).toBe(true);
  });
});
