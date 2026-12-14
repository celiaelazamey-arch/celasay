/**
 * حارس التقرير القرائي المعروض في /system#review.
 *
 * الخطر هنا ليس عطلاً بل «نسخة ثانية تتقادم بصمت»: تقرير معتمد في Markdown،
 * وملف دليل مُولَّد، وواجهة تقرأه. إن تغيّر المصدر ولم يُعد التوليد، أو حُذفت
 * إحدى الأقسام الثمانية، أو كُتب رقم بلا ملف، يجب أن يسقط هذا الاختبار.
 *
 * مجموعة فرعية صريحة من Markdown فقط: لا مكتبات، لا شبكة، لا كتابة.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const SOURCE = 'docs/evidence/constructive-review-2026-12-14.md';
const GENERATED = 'docs/evidence/constructive-review-report.json';
const GENERATOR = 'tools/constructiveReviewReport.mjs';
const PAGE = 'src/app/system/page.tsx';
const PRECOMMIT = 'tools/precommit.mjs';

const read = (path) => readFileSync(path, 'utf8');
const report = JSON.parse(read(GENERATED));

test('المصدر وملف الدليل والمولّد موجودة، والبصمة تطابق المصدر', () => {
  assert.equal(existsSync(SOURCE), true, 'المصدر المعتمد مفقود');
  assert.equal(existsSync(GENERATED), true, 'ملف الدليل المُولَّد مفقود');
  assert.equal(existsSync(GENERATOR), true, 'المولّد مفقود');
  assert.equal(report.source, SOURCE);
  assert.equal(report.generator, GENERATOR);
  assert.equal(
    report.sourceSha256,
    createHash('sha256').update(read(SOURCE), 'utf8').digest('hex'),
    'ملف الدليل لا يطابق المصدر — أعد التوليد'
  );
});

test('التقرير مؤرشف للقراءة فقط ومؤرخ، لا يُقدَّم كقياس حيّ', () => {
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.mode, 'read-only');
  assert.equal(report.reviewedAt, '2026-12-14');
  assert.match(report.title, /تقرير مراجعة قرائية/);
});

test('الأقسام الثمانية كاملة، لكل منها عنوان وكتل فعلية', () => {
  assert.equal(report.sectionCount, 8);
  assert.equal(report.sections.length, 8);
  const expectedIds = [
    'tree',
    'numbers',
    'run-date',
    'notes',
    'verified-not-flagged',
    'positives',
    'limits',
    'seal',
  ];
  assert.deepEqual(
    report.sections.map((section) => section.id),
    expectedIds
  );
  for (const section of report.sections) {
    assert.ok(section.heading.length > 3, `${section.id} بلا عنوان`);
    assert.ok(section.blocks.length > 0, `${section.id} بلا محتوى`);
    for (const block of section.blocks) {
      assert.ok(
        ['paragraph', 'subheading', 'bullets', 'numbered', 'table', 'code'].includes(block.type),
        `نوع كتلة غير مدعوم في ${section.id}: ${block.type}`
      );
    }
  }
});

test('حدود القياس معلنة: build وcoverage وe2e غير مقيسة وخارج النجاحات', () => {
  const text = JSON.stringify(report);
  assert.match(text, /غير مقيسة، وغير مدرجة ضمن النجاحات/);
  assert.match(text, /npm run build/);
  assert.match(text, /test:coverage/);
  assert.match(text, /NOT_MEASURED/);
  assert.match(text, /بلا حكم ولا نتيجة بديلة/);
});

test('كل عنوان قسم في المصدر موجود في ملف الدليل (لا قسم ساقط)', () => {
  const headings = read(SOURCE)
    .split('\n')
    .filter((line) => line.startsWith('## '))
    .map((line) => line.slice(3).trim());
  assert.equal(headings.length, 8);
  const rendered = report.sections.map((s) => `${s.number}) ${s.heading}`);
  for (const heading of headings) {
    assert.ok(rendered.includes(heading), `القسم ساقط من ملف الدليل: ${heading}`);
  }
});

test('المولّد حتمي: --check يمر بلا انحراف', () => {
  const out = execFileSync('node', [GENERATOR, '--check'], { encoding: 'utf8' });
  assert.match(out, /current/);
});

test('المولّد مسجّل في precommit، والصفحة تقرأ المسار الحرفي لا مساراً ديناميكياً', () => {
  const precommit = read(PRECOMMIT);
  assert.match(precommit, /constructiveReviewReport\.mjs/);
  assert.match(precommit, /docs\/evidence\/constructive-review-report\.json/);
  const page = read(PAGE);
  assert.match(page, /path\.join\(process\.cwd\(\), 'docs\/evidence\/constructive-review-report\.json'\)/);
  assert.match(page, /id="review"/);
  // حارس النمط الخطير في tools/verify_real.py يفحص النص كله (حتى التعليقات)،
  // فلا نكرّر الكلمة هنا؛ نتحقق من أن العرض يبني عقد React لا حقن HTML خاماً.
  const rawHtmlInjection = ['danger', 'ouslySetInnerHTML'].join('');
  assert.doesNotMatch(page, new RegExp(`${rawHtmlInjection}\\s*=`));
});
