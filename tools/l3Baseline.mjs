#!/usr/bin/env node
/**
 * l3Baseline.mjs — قياس L3 (تصنيف النية) قبل/بعد أي توسيع للمعجم.
 *
 * يفصل ثلاثة أرقام كان يُخلط بينها تحت «دقة»:
 *   correct       ← النية المقصودة كما كتبها الكاتب.
 *   unknown       ← فشل آمن: كلمة مفتاحية غائبة. خسارة، لا خطر.
 *   wrong-intent  ← **الأخطر**: القواعد أطلقت نية أخرى بثقة.
 *                   إن استُهلكت النية للتوجيه، فالتوجيه خاطئ.
 *
 * التشغيل عبر vitest لأن كود الإنتاج TypeScript؛ لا نسخة بايثون موازية
 * يمكن أن تنحرف عن `src/lib/cells/intent.ts`.
 *
 * الاستخدام:
 *   node tools/l3Baseline.mjs                 # تقرير نصي
 *   node tools/l3Baseline.mjs --json          # للآلة
 *   node tools/l3Baseline.mjs --compare FILE  # مقارنة بخط أساس محفوظ
 *   node tools/l3Baseline.mjs --compare FILE --json
 *
 * أكواد الخروج: 0 = لا انحدار · 1 = انحدار (correct قلّ أو wrong-intent زاد) · 2 = فشل قياس.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURE = join(ROOT, 'tests', 'fixtures', 'intentFixturesL3.json');

function parseArgs(argv) {
  const out = { json: false, compare: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') out.json = true;
    else if (argv[i] === '--compare') out.compare = resolve(argv[++i]);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

if (!existsSync(FIXTURE)) {
  console.error(`FIXTURE MISSING — ${FIXTURE}`);
  process.exit(2);
}

function measure() {
  // داخل tests/ لأن vitest يستبعد ما فوق الجذر (include: tests/**).
  // مجلد مؤقت يُحذف في finally، ولا يُترك أثر في الشجرة.
  const dir = mkdtempSync(join(ROOT, 'tests', '.l3-'));
  const testPath = join(dir, 'measure.test.ts');
  const resultPath = join(dir, 'result.json');
  writeFileSync(
    testPath,
    `import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { detectIntent } from ${JSON.stringify(join(ROOT, 'src/lib/cells/intent.ts'))};
import { DEFAULT_PACKS } from ${JSON.stringify(join(ROOT, 'src/lib/cells/lexicon.ts'))};
it('measure', () => {
  const fixture = JSON.parse(readFileSync(${JSON.stringify(FIXTURE)}, 'utf8'));
  const rows = fixture.cases.map((c) => {
    const r = detectIntent(c.text);
    return {
      id: c.id, family: c.family, text: c.text, expected: c.expected,
      got: r.intent, matched: r.matched, pack: r.pack,
      outcome: r.intent === c.expected ? 'correct' : r.intent === 'unknown' ? 'unknown' : 'wrong-intent',
    };
  });
  writeFileSync(${JSON.stringify(resultPath)}, JSON.stringify({
    packs: DEFAULT_PACKS.map((p) => p.id),
    priorityOrder: fixture.priorityOrder,
    rows,
  }));
});
`
  );
  try {
    execFileSync(process.execPath, [join(ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run', testPath, '--root', ROOT], {
      cwd: ROOT,
      stdio: 'pipe',
      encoding: 'utf8',
    });
    return JSON.parse(readFileSync(resultPath, 'utf8'));
  } catch (err) {
    const detail = (err.stdout || '') + (err.stderr || '');
    console.error(`MEASURE FAILED — لم تُقس أي حالة. أول 800 حرف:\n${detail.slice(0, 800)}`);
    process.exit(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function summarize({ rows }) {
  const n = rows.length;
  const count = (o) => rows.filter((r) => r.outcome === o).length;
  const byFamily = {};
  for (const r of rows) {
    byFamily[r.family] ??= { total: 0, correct: 0, unknown: 0, wrongIntent: 0 };
    byFamily[r.family].total++;
    if (r.outcome === 'correct') byFamily[r.family].correct++;
    else if (r.outcome === 'unknown') byFamily[r.family].unknown++;
    else byFamily[r.family].wrongIntent++;
  }
  return {
    total: n,
    correct: count('correct'),
    unknown: count('unknown'),
    wrongIntent: count('wrong-intent'),
    accuracy: Number((count('correct') / n).toFixed(3)),
    unknownRate: Number((count('unknown') / n).toFixed(3)),
    wrongRate: Number((count('wrong-intent') / n).toFixed(3)),
    byFamily,
  };
}

const measured = measure();
const summary = summarize(measured);

/** الانحدار شرطان منفصلان: لا يجوز أن يُخفي تحسّنُ unknown زيادةَ الخطأ. */
function compareTo(baselinePath) {
  if (!existsSync(baselinePath)) {
    console.error(`BASELINE MISSING — ${baselinePath}`);
    process.exit(2);
  }
  const base = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const baseSummary = base.correct !== undefined ? base : summarize(base);
  const regressions = [];
  if (summary.correct < baseSummary.correct) {
    regressions.push(`correct: ${baseSummary.correct} → ${summary.correct}`);
  }
  if (summary.wrongIntent > baseSummary.wrongIntent) {
    regressions.push(`wrong-intent: ${baseSummary.wrongIntent} → ${summary.wrongIntent}`);
  }
  // كل كلمة مفتاحية جديدة قد تسحب حالة كانت صحيحة إلى نية أخرى.
  const flipped = [];
  for (const row of measured.rows) {
    const before = (base.rows || []).find((r) => r.id === row.id);
    if (before && before.outcome === 'correct' && row.outcome !== 'correct') {
      flipped.push({ id: row.id, text: row.text, was: before.expected, now: row.got, outcome: row.outcome });
    }
  }
  return { regressions, flipped };
}

if (args.json) {
  const out = { summary, rows: measured.rows };
  if (args.compare) out.compare = compareTo(args.compare);
  console.log(JSON.stringify(out, null, 2));
} else {
  console.log(`L3 — ${summary.total} حالة · الحزم: ${measured.packs.join(' + ')}`);
  console.log(`  صحيح:          ${summary.correct} (${summary.accuracy})`);
  console.log(`  unknown:       ${summary.unknown} (${summary.unknownRate}) — خسارة آمنة`);
  console.log(`  نية خاطئة:     ${summary.wrongIntent} (${summary.wrongRate}) — الخطر الحقيقي`);
  console.log('  بالأسرة:');
  for (const [family, v] of Object.entries(summary.byFamily).sort()) {
    console.log(`    ${family.padEnd(15)} صحيح ${v.correct}/${v.total} · unknown ${v.unknown} · خاطئ ${v.wrongIntent}`);
  }
  const wrong = measured.rows.filter((r) => r.outcome === 'wrong-intent');
  if (wrong.length) {
    console.log('  النيات الخاطئة (كلمة القاعدة المطابقة):');
    for (const r of wrong) console.log(`    ${r.id} ${r.expected} → ${r.got}  «${r.matched}»  ${r.text}`);
  }
  if (args.compare) {
    const { regressions, flipped } = compareTo(args.compare);
    console.log(regressions.length ? `\n  انحدار: ${regressions.join(' · ')}` : '\n  لا انحدار مقابل خط الأساس.');
    for (const f of flipped) console.log(`    انقلبت: ${f.id} كان ${f.was} صار ${f.now} (${f.outcome}) — ${f.text}`);
    process.exitCode = regressions.length ? 1 : 0;
  }
}
