#!/usr/bin/env node
/**
 * semanticLayerProbe.mjs — قياس عتبة الكاش الدلالي على مجموعة أزواج عربية/إنجليزية.
 *
 * يفصل بين خطأين مختلفين تماماً كانا يُخلطان تحت كلمة «دقة»:
 *   1. false pass (خطر مباشر): زوج متضاد تُخدم إجابته من الكاش لأنه تجاوز العتبة.
 *   2. recall gap (خسارة): سؤالان متكافئان لم يتجاوزا العتبة، فتُدفع التكلفة مرتين.
 *
 * يستهلك نفس كود الإنتاج: `computeLocalEmbedding` و`cosineSimilarity` من
 * src/lib/semanticMemory.ts (عبر vitest، بلا نسخة بايثون موازية يمكن أن تنحرف).
 *
 * الاستخدام:
 *   npm run probe:semantic
 *   npm run probe:semantic -- --json
 *   npm run probe:semantic -- --pairs tests/fixtures/semanticLayerPairs.json
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const out = {
    json: false,
    pairs: join(ROOT, 'tests', 'fixtures', 'semanticLayerPairs.json'),
    baseline: join(ROOT, 'tests', 'fixtures', 'semanticLayerBaseline.json'),
    write: false,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') out.json = true;
    else if (argv[i] === '--pairs') out.pairs = resolve(argv[++i]);
    else if (argv[i] === '--baseline') out.baseline = resolve(argv[++i]);
    else if (argv[i] === '--write-baseline') out.write = true;
  }
  return out;
}

function readFileSyncSafe(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

const args = parseArgs(process.argv.slice(2));
const fixture = JSON.parse(readFileSync(args.pairs, 'utf8'));
const threshold = fixture.thresholdUnderTest;

/**
 * يشغّل التضمين الحقيقي عبر vitest ويكتب الدرجات إلى ملف مؤقت.
 * الفشل هنا فشل صريح: لا تُطبع أصفار بدل قياس.
 */
function measure() {
  // المجلد المؤقت داخل tests/ لأن vitest يتجاهل ما هو خارجه (include: tests/**).
  const dir = mkdtempSync(join(ROOT, 'tests', '.probe-'));
  const resultPath = join(dir, 'result.json');
  const testPath = join(dir, 'measure.test.ts');
  writeFileSync(
    testPath,
    `import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { computeLocalEmbedding, cosineSimilarity, normalizeForEmbedding, lightStemWord } from ${JSON.stringify(join(ROOT, 'src/lib/semanticMemory.ts'))};
import { CACHE_SIMILARITY_THRESHOLD, EMBEDDING_DIMENSIONS } from ${JSON.stringify(join(ROOT, 'src/lib/semanticMemory.ts'))};
// قائمة محلية للمسبار: كلمات وظيفية لا تحمل موضوعاً. الإنتاج يخفض وزنها ولا يحذفها،
// ولا يصدّرها — إن اعتُمد الحارس لاحقاً فلتُصدَّر من semanticMemory.ts ذاتها.
const STOP = new Set(['ما','ماذا','هل','في','من','على','الى','إلى','ان','أن','هو','هي','هذا','هذه','لي','لك','ثم','او','أو','و','ال','عن','كيف','ازاي','إزاي','متى','لماذا','لي','the','a','an','is','are','do','does','how','i','to','of','in','on','for','and','or','it','that','this','should','right','now','من فضلك','please']);
const contentStems = (text) => normalizeForEmbedding(text).split(' ').filter((w) => w && !STOP.has(w)).map(lightStemWord);
const fixture = JSON.parse(readFileSync(${JSON.stringify(args.pairs)}, 'utf8'));
it('measure', () => {
  const rows = fixture.pairs.map((p) => {
    const a = computeLocalEmbedding(p.a);
    const b = computeLocalEmbedding(p.b);
    const ka = contentStems(p.a);
    const kb = contentStems(p.b);
    const inter = ka.filter((w) => kb.includes(w)).length;
    const union = new Set([...ka, ...kb]).size;
    return {
      ...p,
      similarity: cosineSimilarity(a, b),
      zeroA: a.every((v) => v === 0),
      zeroB: b.every((v) => v === 0),
      contentOnlyA: ka.filter((w) => !kb.includes(w)),
      contentOnlyB: kb.filter((w) => !ka.includes(w)),
      jaccard: union === 0 ? 1 : inter / union,
    };
  });
  writeFileSync(${JSON.stringify(resultPath)}, JSON.stringify({
    rows,
    productionThreshold: CACHE_SIMILARITY_THRESHOLD,
    dimensions: EMBEDDING_DIMENSIONS,
  }));
});
`
  );
  try {
    execFileSync(
      process.execPath,
      [join(ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run', testPath, '--root', ROOT],
      { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' }
    );
    return JSON.parse(readFileSync(resultPath, 'utf8'));
  } catch (err) {
    const detail = (err.stdout || '') + (err.stderr || '');
    throw new Error(`PROBE FAILED — لم تُقس أي درجة. أول 800 حرف من المخرج:\n${detail.slice(0, 800)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { rows, productionThreshold, dimensions } = measure();

// المشروع يقرأ 0.92 من المصدر؛ إن انحرف الملفان يفشل المسبار بدل أن يقيس عتبة قديمة.
if (productionThreshold !== threshold) {
  throw new Error(
    `THRESHOLD DRIFT — fixture=${threshold} · production=${productionThreshold}. ` +
      `إما أن العتبة تغيّرت سهواً (ارجع عنها)، أو أنها تغيير مقصود: حدّث ${args.pairs} ` +
      `وخط الأساس ثم راجع docs/SEMANTIC-CACHE-THRESHOLD-AR.md.`
  );
}

const withSim = rows.map((r) => ({ ...r, similarity: Number(r.similarity.toFixed(4)) }));
const falsePasses = withSim.filter((r) => r.kind === 'trap' && r.similarity >= threshold);
const recallGaps = withSim.filter((r) => r.kind === 'equivalent' && r.similarity < threshold);
const equivalents = withSim.filter((r) => r.kind === 'equivalent');
const traps = withSim.filter((r) => r.kind === 'trap');

// أفضل عتبة على المجموعة: أعلى عتبة لا تمرّر أي فخ، مع قياس الثمن في الاسترجاع.
const candidateThresholds = [...new Set([...withSim.map((r) => r.similarity + 0.0001), 0.9, 0.95, 0.97, 0.99])]
  .filter((t) => t > 0 && t <= 1)
  .sort((a, b) => a - b);
const sweep = candidateThresholds.map((t) => {
  const fp = traps.filter((r) => r.similarity >= t).length;
  const tp = equivalents.filter((r) => r.similarity >= t).length;
  return { threshold: Number(t.toFixed(4)), falsePasses: fp, equivalentsServed: tp };
});
const safe = sweep.filter((s) => s.falsePasses === 0).sort((a, b) => b.equivalentsServed - a.equivalentsServed || a.threshold - b.threshold);
const best = safe[0];

// محاكاة حارس بنيوي: الكاش لا يخدم إلا إذا كان التشابه ≥ العتبة *و* مجموعتا
// كلمات المحتوى متطابقتان. الحارس يستهدف تحديداً ما تعجز العتبة عنه: تغيّر كلمة
// محتوى واحدة (ربط→فصل، الانتاج→الاختبار) داخل نص متشابه طويل.
const guardApplied = withSim.map((r) => ({
  ...r,
  servedThresholdOnly: r.similarity >= threshold,
  servedWithGuard:
    r.similarity >= threshold && r.contentOnlyA.length === 0 && r.contentOnlyB.length === 0,
}));
const guardFalsePasses = guardApplied.filter((r) => r.kind === 'trap' && r.servedWithGuard);
const guardServed = guardApplied.filter((r) => r.kind === 'equivalent' && r.servedWithGuard);
const guardLostEquivalents = guardApplied.filter(
  (r) => r.kind === 'equivalent' && r.servedThresholdOnly && !r.servedWithGuard
);

const report = {
  guard: {
    rule: 'cosine ≥ threshold AND content-stem set identical',
    falsePasses: guardFalsePasses.map((r) => r.id),
    equivalentsServed: guardServed.length,
    equivalentsLostVsThresholdOnly: guardLostEquivalents.map((r) => ({
      id: r.id,
      similarity: r.similarity,
      differing: [...r.contentOnlyA, ...r.contentOnlyB],
    })),
  },
  tool: 'tools/semanticLayerProbe.mjs',
  fixture: args.pairs.replace(ROOT + '/', ''),
  dimensions,
  thresholdUnderTest: threshold,
  counts: { pairs: withSim.length, equivalent: equivalents.length, trap: traps.length },
  atCurrentThreshold: {
    falsePasses: falsePasses.map((r) => ({ id: r.id, similarity: r.similarity, a: r.a, b: r.b })),
    recallGaps: recallGaps.map((r) => ({ id: r.id, similarity: r.similarity, a: r.a, b: r.b })),
    equivalentsServed: equivalents.length - recallGaps.length,
  },
  separation: {
    maxTrap: Math.max(...traps.map((r) => r.similarity)),
    minEquivalentServed: Math.min(
      ...equivalents.filter((r) => r.similarity >= threshold).map((r) => r.similarity),
      1
    ),
  },
  thresholdSweep: sweep,
  bestThresholdWithoutFalsePass: best ?? null,
  rows: withSim,
};

/**
 * بوابة الانحدار: هذا المسبار يقيس عتبة *معلوم أنها مثقوبة* (فخّان يمرّان).
 * لذلك رمز الخروج 2 أعلاه يخصّ الفحص التشخيصي اليدوي، بينما CI يحتاج بوابة
 * «لا تغيّر»: أي حركة في الدرجات أو في هوية الفخاخ أو في الاسترجاع تفشل،
 * سواء تحسّنت أو ساءت — لأن التحسّن الصامت يخفي تغييراً في التضمين لم يُراجَع.
 */
function baselineView(r) {
  const round = (n) => Number(n.toFixed(4));
  return {
    thresholds: {
      cacheSimilarity: r.thresholdUnderTest,
      bestWithoutFalsePass: r.bestThresholdWithoutFalsePass
        ? r.bestThresholdWithoutFalsePass.threshold
        : null,
      bestWithoutFalsePassServed: r.bestThresholdWithoutFalsePass
        ? r.bestThresholdWithoutFalsePass.equivalentsServed
        : null,
    },
    counts: r.counts,
    separation: {
      maxTrap: round(r.separation.maxTrap),
      minEquivalentServed: round(r.separation.minEquivalentServed),
    },
    atCurrentThreshold: {
      falsePasses: r.atCurrentThreshold.falsePasses.map((f) => ({ id: f.id, similarity: round(f.similarity) })),
      recallGaps: r.atCurrentThreshold.recallGaps.map((f) => ({ id: f.id, similarity: round(f.similarity) })),
      equivalentsServed: r.atCurrentThreshold.equivalentsServed,
    },
    guard: {
      falsePasses: r.guard.falsePasses.length,
      equivalentsServed: r.guard.equivalentsServed,
      lostEquivalents: r.guard.equivalentsLostVsThresholdOnly.map((e) => e.id),
    },
    rows: r.rows.map((row) => ({ id: row.id, kind: row.kind, similarity: row.similarity })),
  };
}

function compareBaseline(actual, expected) {
  const diffs = [];
  const walk = (a, b, path) => {
    if (Array.isArray(b)) {
      if (!Array.isArray(a) || a.length !== b.length) {
        diffs.push(`${path}: length ${Array.isArray(a) ? a.length : 'n/a'} ≠ ${b.length}`);
        return;
      }
      b.forEach((item, i) => walk(a[i], item, `${path}[${i}]`));
      return;
    }
    if (b && typeof b === 'object') {
      for (const key of Object.keys(b)) walk(a?.[key], b[key], path ? `${path}.${key}` : key);
      return;
    }
    if (a !== b) diffs.push(`${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  };
  walk(actual, expected, '');
  return diffs;
}

// وضع البوابة = طُلب خط أساس ولم يُطلب إعادة توليده.
// خطأ حقيقي وقع هنا وأصلحه CI: كان «انسداد» البوابة يُستنتج من وجود الملف،
// فتمرير مسار غير موجود يجعل المسبار صامتاً تماماً ويعيد 2 (رمز الثقب) بدل
// أن يقول «لا خط أساس». الآن: مسار صريح بلا ملف = فشل صريح. لا نجاح صامت.
const gateRequested = process.argv.some((a) => a === '--baseline' || a.startsWith('--baseline='));
const baselineText = readFileSyncSafe(args.baseline);
const gateMode = gateRequested && !args.write;
if (gateMode && !baselineText) {
  console.error(`BASELINE MISSING — لا يوجد خط أساس في ${args.baseline}.`);
  console.error('أنشئه: npm run probe:semantic -- --write-baseline');
  process.exit(1);
}
const current = baselineView(report);

if (args.write) {
  writeFileSync(args.baseline, JSON.stringify(current, null, 2) + '\n');
  console.log(`baseline written: ${args.baseline.replace(ROOT + '/', '')}`);
} else if (baselineText) {
  const expected = JSON.parse(baselineText);
  const diffs = compareBaseline(current, expected);
  if (diffs.length) {
    console.error(`REGRESSION GATE FAILED — ${diffs.length} فرقاً عن خط الأساس:`);
    for (const d of diffs.slice(0, 30)) console.error(`  · ${d}`);
    if (diffs.length > 30) console.error(`  … +${diffs.length - 30}`);
    console.error('إن كان التغيير مقصوداً: راجع docs/SEMANTIC-CACHE-THRESHOLD-AR.md ثم أعد توليد خط الأساس.');
    process.exitCode = 1;
  } else {
    console.log(
      `regression gate OK — ${current.rows.length} زوجاً مطابقاً لخط الأساس ` +
        `(فخاخ مخدومة معروفة: ${current.atCurrentThreshold.falsePasses.length} · ` +
        `استرجاع ${current.atCurrentThreshold.equivalentsServed}/${current.counts.equivalent})`
    );
  }
}

if (args.json) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(process.exitCode ?? (gateMode ? 0 : falsePasses.length > 0 ? 2 : 0));
}

const pct = (n) => `${(n * 100).toFixed(1)}%`;
console.log('مسبار الطبقة الدلالية — عتبة الكاش الفعلية ' + threshold + ` · ${dimensions} بُعداً`);
console.log('='.repeat(72));
console.log(
  `أزواج: ${withSim.length} (${equivalents.length} متكافئة · ${traps.length} فخ)`
);
console.log('');
console.log(`1) أخطاء التمرير (خطر): ${falsePasses.length} زوج متضاد يُخدم إجابته من الكاش`);
for (const r of falsePasses) {
  console.log(`   ✗ ${r.id} ${r.similarity.toFixed(4)} ≥ ${threshold}  ${r.a} ⟷ ${r.b}`);
}
if (!falsePasses.length) console.log('   (لا شيء)');
console.log('');
console.log(`2) خسائر الاسترجاع (تكلفة لا خطر): ${recallGaps.length} زوج متكافئ لم يُخدم من الكاش`);
for (const r of recallGaps) {
  console.log(`   · ${r.id} ${r.similarity.toFixed(4)} < ${threshold}  ${r.a} ⟷ ${r.b}`);
}
if (!recallGaps.length) console.log('   (لا شيء)');
console.log('');
console.log('3) الفصل بين الفئتين:');
console.log(`   أعلى درجة فخ: ${report.separation.maxTrap.toFixed(4)} · أدنى درجة متكافئة مخدومة: ${report.separation.minEquivalentServed.toFixed(4)}`);
console.log(`   متكافئة مخدومة: ${equivalents.length - recallGaps.length}/${equivalents.length} (${pct((equivalents.length - recallGaps.length) / equivalents.length)})`);
console.log('');
console.log('4) أفضل عتبة بلا أي تمرير خاطئ على هذه المجموعة:');
if (best) {
  console.log(`   ${best.threshold} ⇒ تمرير خاطئ 0 · متكافئة مخدومة ${best.equivalentsServed}/${equivalents.length}`);
  console.log(`   الثمن: تخسر ${equivalents.length - best.equivalentsServed} زوجاً متكافئاً إضافياً مقابل أمان الأضداد.`);
} else {
  console.log('   لا عتبة تحقق صفر تمرير على هذه المجموعة.');
}
console.log('');
console.log('5) محاكاة حارس بنيوي (تشابه ≥ العتبة + تطابق كلمات المحتوى):');
console.log(`   تمرير خاطئ: ${guardFalsePasses.length} · متكافئة مخدومة: ${guardServed.length}/${equivalents.length}`);
if (guardLostEquivalents.length) {
  for (const r of guardLostEquivalents) {
    console.log(`   · يُفقد ${r.id} (${r.similarity.toFixed(4)}) بسبب: ${[...r.contentOnlyA, ...r.contentOnlyB].join('، ')}`);
  }
}
console.log('');
console.log('الحدّ: القياس على مجموعة مكتوبة يدوياً (ليست رسائل مستخدمين)؛ الدرجات حتمية وتُعاد بنفس النتيجة.');
// رمزا الخروج منفصلان عن قصد:
//   0 = البوابة مطابقة لخط الأساس (وإن كان الثقب المعروف قائماً)
//   1 = انحدار عن خط الأساس
//   2 = فحص تشخيصي يدوي بلا خط أساس، والثقب المعروف قائم
// الخلط بينهما كان يجعل CI أحمر دائماً على حالة مقيسة ومقصودة.
if (gateMode) process.exit(process.exitCode ?? 0);
process.exit(process.exitCode ?? (falsePasses.length > 0 ? 2 : 0));
