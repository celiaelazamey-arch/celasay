import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { minutesBetween, median, summarize, renderReport, MINUTE_MS } from '../tools/cycleTime.mjs';
import { buildBody, pickOpenPr, prTitle, MAX_FILES_SHOWN, MAX_TITLE } from '../tools/openPr.mjs';

/**
 * أدوات «آخر ميل» في الأنبوب — منطق نقي فقط: لا شبكة، لا `gh`، لا git.
 *
 * السبب: `docs/LAZY-MILLIONAIRE-EXECUTION-PLAN-AR.md` §4 يجعل من زمن الدورة
 * رقمًا يُبنى عليه قرار. رقم يُحسب في أداة بلا اختبار هو رقم سيُصحَّح لاحقًا
 * إما بالخطأ أو بالصمت. وهذه الحرّاس تثبّت ثلاثة أشياء بالتحديد:
 *   1. التخطي معلَن (سجلّ بلا `mergedAt` أو بزمن سالب لا يختفي من الحساب)،
 *   2. الوسيط صحيح عند العدّ الزوجي، لا «أقرب قيمة»,
 *   3. جسم الطلب المولَّد لا يدّعي أنه شغّل بوابة.
 */

const pull = (number, createdAt, mergedAt) => ({ number, createdAt, mergedAt });

describe('cycleTime: الزمن حسابًا', () => {
  it('minutesBetween يحوّل الفارق إلى دقائق', () => {
    assert.equal(
      minutesBetween('2026-12-22T08:14:42Z', '2026-12-22T08:25:04Z'),
      622 / (MINUTE_MS / 1000)
    );
    assert.equal(minutesBetween('2026-12-26T00:00:00Z', '2026-12-26T01:00:00Z'), 60);
  });

  it('minutesBetween يُرجع null لطابع زمني غير صالح بدل صفر كاذب', () => {
    assert.equal(minutesBetween('ليس-تاريخًا', '2026-12-26T00:00:00Z'), null);
    assert.equal(minutesBetween('2026-12-26T00:00:00Z', undefined), null);
  });

  it('الوسيط لقائمة فردية هو الوسط', () => {
    assert.equal(median([6, 6, 7, 8, 9, 10, 24]), 8);
  });

  it('الوسيط لقائمة زوجية هو متوسط الوسطين لا أحدهما', () => {
    assert.equal(median([9, 10, 24, 25]), 17);
    assert.equal(median([9, 10, 24, 25, 100, 200]), 24.5);
  });

  it('الوسيط لقائمة فارغة null لا صفر', () => {
    assert.equal(median([]), null);
  });
});

describe('cycleTime: summarize يُعلن ثقوبه', () => {
  it('يستثني غير المدمج ويحصيه في skipped', () => {
    const summary = summarize([
      pull(1, '2026-12-26T00:00:00Z', '2026-12-26T00:10:00Z'),
      pull(2, '2026-12-26T00:00:00Z', null),
      pull(3, '2026-12-26T00:00:00Z', undefined),
    ]);
    assert.equal(summary.count, 1);
    assert.equal(summary.skipped, 2);
    assert.equal(summary.medianMinutes, 10);
  });

  it('يستثني المدة غير الموجبة (انحراف ساعة) بدل احتسابها صفرًا', () => {
    const summary = summarize([
      pull(4, '2026-12-26T01:00:00Z', '2026-12-26T00:00:00Z'),
      pull(5, '2026-12-26T01:00:00Z', '2026-12-26T01:00:00Z'),
      pull(6, '2026-12-26T00:00:00Z', '2026-12-26T00:30:00Z'),
    ]);
    assert.equal(summary.count, 1);
    assert.equal(summary.skipped, 2);
    assert.equal(summary.minutesMinimum ?? summary.medianMinutes, 30);
  });

  it('مدخل فارغ يعطي أصفارًا صريحة لا استثناءً', () => {
    const summary = summarize([]);
    assert.deepEqual(
      { count: summary.count, median: summary.medianMinutes, mean: summary.meanMinutes, max: summary.maxMinutes },
      { count: 0, median: null, mean: null, max: null }
    );
    assert.equal(summary.slowest.length, 0);
  });

  it('slowest مرتبة تنازليًا والأطول يطابق maxMinutes', () => {
    const summary = summarize([
      pull(1, '2026-12-26T00:00:00Z', '2026-12-26T00:06:00Z'),
      pull(2, '2026-12-26T00:00:00Z', '2026-12-26T06:35:00Z'),
      pull(3, '2026-12-26T00:00:00Z', '2026-12-26T00:24:00Z'),
    ]);
    assert.equal(summary.slowest[0].number, 2);
    assert.equal(summary.slowest[0].minutes, summary.maxMinutes);
    assert.ok(summary.slowest[0].minutes > summary.slowest[1].minutes);
  });

  it('ساعة البداية تُقرأ بتوقيت UTC كما هي', () => {
    const summary = summarize([pull(7, '2026-12-24T02:51:00Z', '2026-12-24T09:26:00Z')]);
    assert.equal(summary.slowest[0].startUtcHour, 2);
    assert.equal(summary.slowest[0].minutes, 395);
  });

  it('التقرير يذكر العدد والوسيط ولا يدّعي سرعة عند الفراغ', () => {
    const filled = renderReport(
      summarize([pull(1, '2026-12-26T00:00:00Z', '2026-12-26T00:24:00Z')])
    );
    assert.match(filled, /1 طلبًا مدمجًا/);
    assert.match(filled, /الوسيط: 24/);
    assert.match(renderReport(summarize([])), /لا ادّعاء بسرعة/);
  });
});

describe('openPr: جسم الطلب المولَّد لا يشهد بما لم يُشغّله', () => {
  const base = {
    branch: 'arena/e981c1bc-celasay',
    base: 'main',
    commits: [
      { sha: 'abc1234', subject: 'أول التزام' },
      { sha: 'def5678', subject: 'آخر التزام' },
    ],
    files: ['src/lib/a.ts'],
    diffstat: ' src/lib/a.ts | 2 +-',
  };

  it('يذكر الفرع والأساس والعدد', () => {
    const body = buildBody(base);
    assert.match(body, /arena\/e981c1bc-celasay/);
    assert.match(body, /`main`/);
    assert.match(body, /2 التزامًا/);
    assert.match(body, /آخر التزام/);
  });

  it('يقصّ قائمة الملفات ويعلن الباقي صراحةً', () => {
    const files = Array.from({ length: MAX_FILES_SHOWN + 5 }, (_, i) => `src/lib/f${i}.ts`);
    const body = buildBody({ ...base, files });
    assert.match(body, /و5 ملفًا أخرى/);
    assert.equal(body.match(/^- `src\/lib\/f\d+\.ts`$/gm).length, MAX_FILES_SHOWN);
  });

  it('ينصّ أنه لا يدّعي تشغيل بوابة', () => {
    assert.match(buildBody(base), /لا يدّعي هذا الجسم تشغيل بوابة/);
  });

  it('العنوان يقصّ إلى الحد ويضع علامة القص', () => {
    const long = 'ع'.repeat(MAX_TITLE + 20);
    const title = prTitle(long);
    assert.equal(title.length, MAX_TITLE);
    assert.ok(title.endsWith('…'));
    assert.equal(prTitle('  عنوان عادي  '), 'عنوان عادي');
  });
});

describe('openPr: الطلب المدمج ليس طلبًا قائمًا', () => {
  // الإصدار الأول استخدم `gh pr view <branch>`، وهي تُرجع آخر طلب للفرع حتى لو
  // كان MERGED؛ فطبع #309 المدمج وامتنع عن فتح التالي (قياس 2026-12-26).
  it('قائمة فارغة تعني «لا طلب مفتوح» لا خطأ', () => {
    assert.equal(pickOpenPr('[]'), null);
  });

  it('يقرأ أول طلب مفتوح ويعيد رقمه ورابطه', () => {
    const raw = JSON.stringify([{ number: 310, url: 'https://github.com/o/r/pull/310' }]);
    assert.deepEqual(pickOpenPr(raw), {
      number: 310,
      url: 'https://github.com/o/r/pull/310',
    });
  });

  it('مدخل تالف أو غير مصفوفة يُرجع null بدل استثناء', () => {
    assert.equal(pickOpenPr('ليس JSON'), null);
    assert.equal(pickOpenPr('{"url":"x"}'), null);
    assert.equal(pickOpenPr('[{"number":1}]'), null);
  });
});
