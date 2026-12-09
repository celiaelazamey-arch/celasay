import { describe, expect, it } from 'vitest';
import {
  classifyClaim,
  escalateToHuman,
  mayAssertAsFact,
  requiresHumanGate,
  worstOf,
  STALE_AFTER_DAYS,
} from '@/lib/uncertainty';

describe('classifyClaim', () => {
  it('اختبار أو فحص حتمي حديث = confirmed', () => {
    expect(classifyClaim({ sourceType: 'test-result', ageDays: 1 })).toBe('confirmed');
    expect(classifyClaim({ sourceType: 'deterministic-check', ageDays: 0 })).toBe('confirmed');
  });

  it('مراجعة بشرية صريحة = confirmed', () => {
    expect(classifyClaim({ sourceType: 'human-review', verifiedByHuman: true })).toBe('confirmed');
  });

  it('مخرج نموذج أو ملاحظة أداة وحدهما = inferred', () => {
    expect(classifyClaim({ sourceType: 'model-output', ageDays: 0 })).toBe('inferred');
    expect(classifyClaim({ sourceType: 'tool-observation', ageDays: 0 })).toBe('inferred');
  });

  it('مصدر حتمي مجهول العمر يُخفَّض إلى stale (لا تأكيد صامت)', () => {
    expect(classifyClaim({ sourceType: 'signed-doc' })).toBe('stale');
  });

  it('مصدر هرم يتجاوز STALE_AFTER_DAYS = stale', () => {
    expect(classifyClaim({ sourceType: 'test-result', ageDays: STALE_AFTER_DAYS + 1 })).toBe('stale');
  });

  it('لا مصدر = unavailable', () => {
    expect(classifyClaim({ sourceType: 'none' })).toBe('unavailable');
    expect(classifyClaim(null)).toBe('unavailable');
    expect(classifyClaim(undefined)).toBe('unavailable');
  });
});

describe('worstOf', () => {
  it('يأخذ الأسوأ لا المتوسط', () => {
    expect(worstOf(['confirmed', 'inferred', 'confirmed'])).toBe('inferred');
    expect(worstOf(['confirmed', 'needs_human'])).toBe('needs_human');
  });

  it('مجموعة فارغة = unavailable', () => {
    expect(worstOf([])).toBe('unavailable');
  });
});

describe('mayAssertAsFact', () => {
  it('لا يُثبت النجاح إلا إذا كانت كل الأدلة confirmed', () => {
    expect(mayAssertAsFact(['confirmed', 'confirmed'])).toBe(true);
    expect(mayAssertAsFact(['confirmed', 'inferred'])).toBe(false);
    expect(mayAssertAsFact([])).toBe(false);
  });
});

describe('requiresHumanGate', () => {
  it('يلزم البوابة عند needs_human فقط', () => {
    expect(requiresHumanGate(['needs_human'])).toBe(true);
    expect(requiresHumanGate(['confirmed', 'inferred'])).toBe(false);
  });
});

describe('escalateToHuman', () => {
  it('يحمل السبب ويوسم الادعاء needs_human', () => {
    expect(escalateToHuman('يتطلب اعتماد المالك')).toEqual({
      tag: 'needs_human',
      reason: 'يتطلب اعتماد المالك',
    });
  });

  it('سبب فارغ يُستبدل بنص صادق لا بسكوت', () => {
    expect(escalateToHuman('   ').reason).toBe('سبب غير محدد');
  });
});
