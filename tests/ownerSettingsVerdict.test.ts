import { describe, expect, it } from 'vitest';

// ملف .mjs: الاستيراد من مسار نسبي، والنوع مستنتَج تلقائياً.
import {
  discriminate,
  evaluateProductionEnvironment,
  summarize,
} from '../tools/ownerSettingsCheck.mjs';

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

describe('evaluateProductionEnvironment — حراسة بيئة النشر بفرع main', () => {
  it('يرفض بيئة Production المفتوحة لكل الفروع (deployment_branch_policy = null)', () => {
    const r = evaluateProductionEnvironment({
      ok: true,
      out: JSON.stringify({ name: 'Production', deployment_branch_policy: null }),
    });
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('deployment_branch_policy = null');
  });

  it('يقبل custom_branch_policies المقيدة بفرع main وحده', () => {
    const r = evaluateProductionEnvironment(
      {
        ok: true,
        out: JSON.stringify({
          name: 'Production',
          deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
        }),
      },
      {
        ok: true,
        out: JSON.stringify({ branch_policies: [{ name: 'main', type: 'branch' }] }),
      }
    );
    expect(r.pass).toBe(true);
    expect(r.detail).toContain('[main]');
  });

  it('يرفض custom_branch_policies إذا تضمنت فرعاً إضافياً غير main أو كانت فارغة', () => {
    const wide = evaluateProductionEnvironment(
      {
        ok: true,
        out: JSON.stringify({
          name: 'Production',
          deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
        }),
      },
      {
        ok: true,
        out: JSON.stringify({
          branch_policies: [{ name: 'main' }, { name: 'arena/*' }],
        }),
      }
    );
    expect(wide.pass).toBe(false);

    const empty = evaluateProductionEnvironment(
      {
        ok: true,
        out: JSON.stringify({
          name: 'Production',
          deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
        }),
      },
      { ok: true, out: JSON.stringify({ branch_policies: [] }) }
    );
    expect(empty.pass).toBe(false);
  });

  it('يقبل protected_branches = true حين تكون الفروع المحمية مفعّلة', () => {
    const r = evaluateProductionEnvironment({
      ok: true,
      out: JSON.stringify({
        name: 'Production',
        deployment_branch_policy: { protected_branches: true, custom_branch_policies: false },
      }),
    });
    expect(r.pass).toBe(true);
  });

  it('يرفض غياب بيئة Production (404) ويعيد UNVERIFIED (null) عند انقطاع القراءة (403)', () => {
    const missing = evaluateProductionEnvironment({ ok: false, out: 'gh: Not Found (HTTP 404)' });
    expect(missing.pass).toBe(false);

    const forbidden = evaluateProductionEnvironment({
      ok: false,
      out: 'gh: Resource not accessible by integration (HTTP 403)',
    });
    expect(forbidden.pass).toBeNull();
  });
});


describe('discriminate — ثلاثة نتائج للقراءة كما للسياسة', () => {
  // العطل المقيس في 2026-12-12: 403 على private-vulnerability-reporting كان
  // يُطبع [FAIL] «cannot read (403 …)» — أي أن الأداة تدّعي أن الإعداد مفقود
  // في اللحظة التي لم تنظر فيها. وهذا نفس العطب الذي أُصلح لبيئة Production
  // ولم يُعمَّم على البقية.
  const read = (ok: boolean, out: string) => ({ ok, out });

  it('قراءة ناجحة تُفسَّر بقيمة مقيسة', () => {
    const v = discriminate(read(true, '{"enabled":true}'), (b: { enabled: boolean }) => ({ pass: b.enabled === true, detail: 'enabled=true' }));
    expect(v).toMatchObject({ known: true, unread: false, pass: true });
  });

  it('403 ⟵ UNVERIFIED (known:false) لا FAIL', () => {
    const v = discriminate(read(false, 'gh: Resource not accessible by integration (HTTP 403)'), () => {
      throw new Error('interpret must not run without a body');
    });
    expect(v.known).toBe(false);
    expect(v.unread).toBe(true);
    expect(v.detail).toContain('cannot read');
  });

  it('404 ⟵ not available، ويُقال ذلك حرفيًا', () => {
    const v = discriminate(read(false, 'gh: Not Found (HTTP 404)'), () => ({ pass: true, detail: '' }));
    expect(v.known).toBe(false);
    expect(v.detail).toContain('not available');
  });

  it('جسم غير JSON ⟵ ❰لم يُقرأ❱ لا «لم يُفعَّل»', () => {
    const v = discriminate(read(true, '<html>rate limited</html>'), () => ({ pass: false, detail: 'x' }));
    expect(v.known).toBe(false);
    expect(v.detail).toContain('not JSON');
  });

  it('SUM: عنصر غير مقروء وشقيق سليم ⟵ رمز 2، لا 1 ولا 0', () => {
    const unreadable = discriminate(read(false, 'HTTP 403'), () => ({ pass: true, detail: '' }));
    const v = summarize([
      { name: 'a', pass: true, detail: '', fix: '' },
      { name: 'b', pass: unreadable.known ? false : null, detail: unreadable.detail, fix: '' },
    ]);
    expect(v.code).toBe(2);
    expect(v.line).toContain('could not be read');
  });
});
