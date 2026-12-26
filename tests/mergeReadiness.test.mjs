import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyChecks, diagnose, latestPerName, renderReport } from '../tools/mergeReadiness.mjs';

/**
 * حكم «لماذا لا يُدمج؟» — منطق نقي، بلا شبكة ولا `gh`.
 *
 * السبب: كل قرار دمج في هذه الجلسة كُتب بالنثر ثم انقلب. القاعدة تحمل
 * `require_extra_approval_for_unattributed_changes: true`، ونسبة الالتزامات
 * وحدها لم تفتح الباب (قياس 2026-12-26). هذه الحرّاس تثبّت الفرق بين ثلاثة
 * عوائق لا تُخلط: التزام غير منسوب · فحص غير جاهز · موافقة مفقودة.
 */

const ok = { passed: 3, pending: 0, failed: 0 };
const base = {
  author: 'owner',
  viewer: 'owner',
  commits: [{ login: 'owner' }, { login: 'owner' }],
  reviews: [{ login: 'reviewer', state: 'APPROVED' }],
  checks: ok,
  mergeStateStatus: 'CLEAN',
};

describe('diagnose: أربعة أحكام لا تختلط', () => {
  it('منسوب + موافقة خارجية + فحوص خضراء ⇒ ready وأمر الدمج', () => {
    const result = diagnose(base);
    assert.equal(result.verdict, 'ready');
    assert.match(result.nextAction, /gh pr merge/);
    assert.equal(result.facts.unattributed, 0);
    assert.equal(result.facts.foreignApprovals, 1);
  });

  it('التزام واحد بلا حساب يسبق كل شيء آخر — حتى مع موافقة', () => {
    const result = diagnose({
      ...base,
      commits: [{ login: 'owner' }, { login: null }],
    });
    assert.equal(result.verdict, 'blocked:attribution');
    assert.match(result.nextAction, /أعِد نسبة/);
    assert.equal(result.facts.unattributed, 1);
  });

  it('فحص فاشل يمنع الدمج ولو وُجدت موافقة — ولا تجاوز على فحص أمني', () => {
    const result = diagnose({ ...base, checks: { passed: 7, pending: 0, failed: 1 } });
    assert.equal(result.verdict, 'blocked:checks-failed');
    assert.match(result.nextAction, /أصلح الفحص/);
  });

  it('فحص معلّق لا يُحكم معه بشيء', () => {
    const result = diagnose({ ...base, checks: { passed: 7, pending: 2, failed: 0 } });
    assert.equal(result.verdict, 'blocked:checks-pending');
  });
});

describe('diagnose: الموافقة الذاتية ممتنعة، وتُميَّز عن الموافقة الغائبة', () => {
  it('المستخدم هو المؤلّف ⇒ blocked:approval-self والحكم يذكر الامتناع', () => {
    const result = diagnose({ ...base, reviews: [] });
    assert.equal(result.verdict, 'blocked:approval-self');
    assert.equal(result.facts.selfApprovalImpossible, true);
    assert.match(result.nextAction, /هوية ثانية/);
  });

  it('المستخدم ليس المؤلّف ⇒ blocked:approval بلا ادّعاء امتناع', () => {
    const result = diagnose({ ...base, viewer: 'someone-else', reviews: [] });
    assert.equal(result.verdict, 'blocked:approval');
    assert.equal(result.facts.selfApprovalImpossible, false);
    assert.match(result.nextAction, /مراجع لديه صلاحية الكتابة/);
  });

  it('الموافقة الذاتية لا تُحتسب موافقةً خارجية', () => {
    const result = diagnose({ ...base, reviews: [{ login: 'owner', state: 'APPROVED' }] });
    assert.equal(result.facts.approvals, 1);
    assert.equal(result.facts.foreignApprovals, 0);
    assert.equal(result.verdict, 'blocked:approval-self');
  });
});

describe('مدخلات ناقصة لا تُسقط الأداة', () => {
  it('مدخل فارغ لا يرمي ويعطي حكمًا مع سبب', () => {
    const result = diagnose({});
    assert.equal(result.facts.commits, 0);
    assert.ok(result.reasons.length > 0);
    assert.ok(result.verdict.startsWith('blocked:') || result.verdict === 'ready');
  });

  it('التقرير يذكر الحكم والعوائق والخطوة التالية', () => {
    const text = renderReport(diagnose({ ...base, reviews: [] }), 310);
    assert.match(text, /الطلب #310/);
    assert.match(text, /blocked:approval-self/);
    assert.match(text, /العوائق:/);
    assert.match(text, /الخطوة التالية:/);
  });
});

describe('الفحوص المكرّرة: الأحدث لكل اسم هو الحكم', () => {
  // GitHub يعيد كل محاولة لكل فحص: إعادة تشغيل واحدة = سطران لـ`verify (24)`،
  // أحدهما فاشل قديم. العدّ الخام قال «3 فاشلة» وأحدث ما جرى كان فحصًا جاريًا
  // (قياس 2026-12-26 على #310).
  it('يُبقي آخر محاولة لكل اسم بحسبcompletedAt', () => {
    const rollup = [
      { name: 'verify (24)', conclusion: 'FAILURE', completedAt: '2026-12-26T01:30:00Z' },
      { name: 'verify (24)', conclusion: 'SUCCESS', completedAt: '2026-12-26T01:45:00Z' },
    ];
    const latest = latestPerName(rollup);
    assert.equal(latest.length, 1);
    assert.equal(latest[0].conclusion, 'SUCCESS');
  });

  it('بلا طوابع زمنية: الأخير في المصفوفة يفوز', () => {
    const rollup = [
      { name: 'e2e', state: 'FAILURE' },
      { name: 'e2e', state: 'SUCCESS' },
    ];
    assert.equal(latestPerName(rollup)[0].state, 'SUCCESS');
  });

  it('التصنيف ثلاثي ولا يخلط المجهول بناجح', () => {
    const counts = classifyChecks([
      { name: 'a', conclusion: 'SUCCESS' },
      { name: 'b', conclusion: 'SKIPPED' },
      { name: 'c', conclusion: 'FAILURE' },
      { name: 'd', status: 'IN_PROGRESS', conclusion: null },
    ]);
    assert.deepEqual(counts, { passed: 2, pending: 1, failed: 1 });
  });

  it('rollup فارغ ⇒ أصفار لا استثناء', () => {
    assert.deepEqual(classifyChecks([]), { passed: 0, pending: 0, failed: 0 });
  });
});

describe('ربط السطر الأخير: من هو المستخدم؟', () => {
  // `gh api user --jq .login` يُخرج اسمًا خامًا لا JSON. أول ربط مرّره إلى
  // JSON.parse فصار `viewer` فارغًا واختفت جملة «الموافقة الذاتية ممتنعة»
  // (قياس 2026-12-26 على #310). هذه الحراسة تثبّت أن فقدان الاسم لا يقلب الحكم
  // إلى ادّعاء «يمكنك الموافقة بنفسك».
  it('اسم مستخدم مفقود لا يدّعي إمكان الموافقة الذاتية', () => {
    const result = diagnose({ ...base, viewer: '', reviews: [] });
    assert.equal(result.facts.selfApprovalImpossible, false);
    assert.match(result.nextAction, /مراجع لديه صلاحية الكتابة/);
  });
});
