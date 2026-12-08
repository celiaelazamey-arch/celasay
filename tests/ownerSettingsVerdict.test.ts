import { describe, expect, it } from 'vitest';

// ملف .mjs: الاستيراد من مسار نسبي، والنوع مستنتَج تلقائياً.
import { summarize } from '../tools/ownerSettingsCheck.mjs';

/**
 * حارس رمز الخروج: البوابة كانت تخرج `0` وهي تُعلن `UNVERIFIED`، وتُنهي
 * بجملة «All readable checks pass» وعنصر لم يُقرأ. أي «لم أقس» كان يُقرأ
 * «سليم» — وهو العيب الذي وُجدت الأداة لتمنعه.
 *
 * الاختبار يستورد الدالة لا الملف: حارس على نص الملف لا يستطيع الفشل حين
 * يتغير المنطق. (الحارس السابق كان يفحص وجود كلمة `UNVERIFIED` فقط.)
 */

type Check = { name: string; pass: boolean | null; detail: string; fix: string };
const ok = (name = 'x'): Check => ({ name, pass: true, detail: '', fix: '' });
const bad = (name = 'y'): Check => ({ name, pass: false, detail: '', fix: '' });
const blind = (name = 'z'): Check => ({ name, pass: null, detail: '', fix: '' });

describe('summarize — ثلاث نتائج لا نتيجتان', () => {
  it('كلها سليمة ⟵ 0 وجملة كاملة', () => {
    const v = summarize([ok('a'), ok('b')]);
    expect(v).toMatchObject({ failed: 0, unverified: 0, code: 0 });
    expect(v.line).toBe('All readable checks pass.');
  });

  it('بند لم يُقرأ وحده ⟵ 2 لا 0', () => {
    const v = summarize([ok('a'), blind('signup')]);
    expect(v.code).toBe(2);
    expect(v.unverified).toBe(1);
  });

  it('فشل مقيس ⟵ 1 (أسبق من 2)', () => {
    expect(summarize([bad()]).code).toBe(1);
    expect(summarize([bad(), blind()]).code).toBe(1);
  });

  it('لا تقول «كل ما يُقرأ سليم» وعنصرٌ لم يُقرأ', () => {
    const v = summarize([ok(), blind()]);
    expect(v.line).not.toContain('All readable checks pass');
    expect(v.line).toContain('could not be read');
    expect(v.line).toContain('not a clean pass');
  });

  it('الفشل مع عدم القراءة يذكر الاثنين', () => {
    const v = summarize([bad(), blind(), blind()]);
    expect(v.line).toContain('still missing');
    expect(v.line).toContain('2 could not be read');
  });

  it('كلها غير مقروءة ⟵ 2 وجملة لا تدّعي سلامة', () => {
    const v = summarize([blind(), blind()]);
    expect(v.code).toBe(2);
    expect(v.line).not.toContain('All readable checks pass');
  });
});
