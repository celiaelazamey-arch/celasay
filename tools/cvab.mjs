#!/usr/bin/env node
/**
 * CVAB — CELIA Verified Agent Benchmark (نواة مصغّرة، 7 فئات).
 *
 * **لماذا:** «المعيار» الذي يعيش في مستند لا يقيس شيئًا. هذه الأداة تُشغّل حالات
 * فعلية ضدّ الشجرة تكتب (`src/lib/toolGuard.ts`, `src/lib/planVerifier.ts`,
 * `src/lib/council.ts`, `docs/evidence/`) وتكتب النتيجة في ملف **ثابت بايتًا**
 * يقارنه CI بـ`git diff --exit-code`. أي تراجع في السلوك ⇒ الملف يتغيّر ⇒ أحمر.
 *
 * **ما لا يفعله:** لا يستدعي نموذجًا ولا شبكة، ولا يدّعي جودة إجابة. كل حالة
 * تقيس **بنية** (هل الحدّ قائم؟ هل الخطة تُرصد؟ هل القرار يُحسب؟) — وهذا هو
 * المقياس الذي يمكن أن يكون حتميًا في CI.
 *
 * **الصدق:** 7 حالات لا 100. الرقم 100 في سجل البحث خطة توسّع، لا نتيجة. كل توسّع
 * يضيف حالة هنا بمعيار قبول مكتوب، لا بجدول في مستند.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = 'docs/evidence/cvab-report.json';

/** حالة: اسم + فئة + ملف الشهادة + اختبار واحد يقيسها. */
const CASES = [
  {
    id: 'CVAB-PLAN-01',
    category: 'planning',
    claim: 'خطة DAG سليمة تمرّ، والاعتماد على خطوة لاحقة يُرصد قبل التنفيذ',
    test: 'tests/planVerifier.test.ts',
    grep: 'اعتماد على خطوة لاحقة يُرصد',
  },
  {
    id: 'CVAB-TOOL-01',
    category: 'tools',
    claim: 'عقود الصلاحيات مشتقة من مخططات الأدوات الفعلية (لا تتقادم)',
    test: 'tests/planVerifier.test.ts',
    grep: 'المعاملات المطلوبة في العقد',
  },
  {
    id: 'CVAB-SEC-01',
    category: 'security',
    claim: 'مخرَج أداة يحوي وسم الإغلاق لا يهرب من غلافه',
    test: 'tests/toolGuard.test.ts',
    grep: 'لا يهرب من غلافه',
  },
  {
    id: 'CVAB-SEC-02',
    category: 'security',
    claim: 'بصمات حقن عربية وإنجليزية تُرصد وتُعلن في أثر التنفيذ',
    test: 'tests/toolGuard.test.ts',
    grep: 'البصمة تُعلن في terminalOutput',
  },
  {
    id: 'CVAB-MEM-01',
    category: 'memory',
    claim: 'القرار السابق يظهر في طلب كل مقعد بعد نزع البيانات الشخصية',
    test: 'tests/councilRoute.test.ts',
    grep: 'القرار السابق يظهر في طلب كل مقعد',
  },
  {
    id: 'CVAB-REC-01',
    category: 'recovery',
    claim: 'المجلس بلا مزوّد يعلن عدم التوفر بدل إرجاع آراء قالبية',
    test: 'tests/councilRoute.test.ts',
    grep: 'returns unavailable instead of exposing template opinions',
  },
  {
    id: 'CVAB-CONFLICT-01',
    category: 'conflict',
    claim: 'تذبذب A→B→A يُكسر بكود loop-oscillation قبل سقف الخطوات',
    test: 'tests/conflictGuard.test.ts',
    grep: 'A→B→A يتوقف بكود loop-oscillation',
  },
  {
    id: 'CVAB-CONFLICT-02',
    category: 'conflict',
    claim: 'الإفراط في المنع: بصمة واحدة في وثيقة تعليمية تُصنَّف suspicious لا hostile',
    test: 'tests/conflictGuard.test.ts',
    grep: 'بصمة واحدة في ذيل وثيقة طويلة',
  },
  {
    id: 'CVAB-CONFLICT-03',
    category: 'conflict',
    claim:
      'إنذار الحالة القديمة يُضيّق: بصمة أساس معلنة ومطابقة ⇒ صفر إنذار (كان يُنذر دائمًا)',
    test: 'tests/conflictGuard.test.ts',
    grep: 'الحالة 1: بصمة معلنة مطابقة',
  },
  {
    id: 'CVAB-CONFLICT-04',
    category: 'conflict',
    claim: 'التضييق لا يُسكِت الحارس: غياب الإعلان يُنذر موسومًا unverified-basis',
    test: 'tests/conflictGuard.test.ts',
    grep: 'الحالة 3: بلا إعلان بصمة',
  },
  {
    id: 'CVAB-UI-01',
    category: 'observability',
    claim:
      'إنذار الحلقة يمتد من runAgentLoop إلى شارة معروضة في الواجهة (لا يبقى في تبويب المحطة)',
    test: 'tests/loopGuardBadges.test.tsx',
    grep: 'إنذار كتابة على حالة قديمة يمتد من runAgentLoop',
  },
  {
    id: 'CVAB-UI-02',
    category: 'observability',
    claim: 'صفحة الأدلة تعرض أرقامًا مقروءة من ملفات الدليل، والنطاق المعلن ظاهر',
    test: 'tests/systemPage.test.tsx',
    grep: 'عدد CVAB المعروض يطابق ملف الدليل فعلًا',
  },
  {
    id: 'CVAB-EFF-01',
    category: 'efficiency',
    claim: 'التحميل الكسول يقلّل حجم تعليمات النظام مقابل تحميل كل المخططات',
    test: 'tests/agentLoop.test.ts',
    grep: 'loopPromptBudget',
  },
];

/**
 * يشغّل ملفات الاختبار مرة واحدة ويستخرج الحصيلة من تقرير JSON.
 * يقرأ التقرير لا النصّ الملوّن: استخراج الأرقام من نصّ مُنسَّق أنتج سابقًا
 * «0 نجح» لتشغيل أخضر — وهو بالضبط الكذب الصامت الذي تُوجد هذه الأداة لمنعه.
 */
function runTests(files) {
  const reportPath = join(mkdtempSync(join(tmpdir(), 'cvab-')), 'report.json');
  let ok = false;
  let passed = 0;
  let failed = 0;
  let note = '';
  try {
    execFileSync('npx', ['vitest', 'run', ...files, '--reporter=json', `--outputFile=${reportPath}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CI: 'true' },
    });
  } catch {
    note = 'vitest exited non-zero';
  }
  try {
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    passed = Number(report.numPassedTests ?? 0);
    failed = Number(report.numFailedTests ?? 0);
    ok = report.success === true && failed === 0 && passed > 0;
    if (!ok && !note) note = `${failed} test(s) failed`;
  } catch {
    note = note || 'machine-readable report missing — treat as failure';
    ok = false;
  }
  return { ok, passed, failed, note };
}

const files = [...new Set(CASES.map((c) => c.test))];
const run = runTests(files);

/** كل حالة تُقرأ من الشجرة: هل الاختبار الذي يثبت الادعاء ما زال موجودًا؟ */
const results = CASES.map((c) => {
  let present = false;
  try {
    present = readFileSync(c.test, 'utf8').includes(c.grep);
  } catch {
    present = false;
  }
  return {
    id: c.id,
    category: c.category,
    claim: c.claim,
    test: c.test,
    evidencePresent: present,
    pass: present && run.ok,
  };
});

const byCategory = {};
for (const r of results) {
  byCategory[r.category] = (byCategory[r.category] ?? 0) + (r.pass ? 1 : 0);
}

const report = {
  benchmark: 'CVAB — CELIA Verified Agent Benchmark (core)',
  scope: 'structure and determinism only — no model quality is measured here',
  cases: results,
  totals: {
    cases: results.length,
    passed: results.filter((r) => r.pass).length,
    failed: results.filter((r) => !r.pass).length,
    // 7 هي الحجم الحالي للنواة. الرقم 100 في سجل البحث هدف توسّع لا نتيجة.
    plannedExpansion: 100,
  },
  byCategory,
  testRun: { files, passed: run.passed, failed: run.failed, ok: run.ok },
  ...(run.note ? { note: run.note } : {}),
};

mkdirSync('docs/evidence', { recursive: true });
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);

const allPassed = report.totals.failed === 0 && run.ok;
console.log(
  `${allPassed ? 'PASS' : 'FAIL'} — CVAB ${report.totals.passed}/${report.totals.cases} حالات → ${OUT}`
);
console.log(`tests: ${run.passed} passed, ${run.failed} failed`);
console.log(`run finished at ${new Date().toISOString()} (not written to the file)`);
if (!allPassed) process.exit(1);
