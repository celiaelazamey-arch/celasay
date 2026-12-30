#!/usr/bin/env node
/**
 * readinessScore.mjs — يحوّل ادعاءات «الجاهزية» إلى أرقام مستخرجة من الشجرة.
 *
 * بلا اعتماديات خارجية. لا يشغّل الاختبارات (npm test هو مصدر الحقيقة لعددها
 * الناجح) — بل يقيس **وجود** الانضباط في الملفات ويثبت الدليل لكل بند.
 *
 * الاستخدام:
 *   node tools/readinessScore.mjs            → جدول Markdown
 *   node tools/readinessScore.mjs --json     → JSON للاستهلاك البرمجي
 *   node tools/readinessScore.mjs --write README.md  → تحديث كتلة العلامات
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
export const MARKER_BEGIN = '<!-- readiness:begin -->';
export const MARKER_END = '<!-- readiness:end -->';

const read = (rel) => {
  try {
    return readFileSync(join(ROOT, rel), 'utf8');
  } catch {
    return '';
  }
};

/**
 * مسارات سطح المصادقة نفسه: هذه لا تستدعي requireUser لأنها **هي** بوابة
 * الدخول (signin/signup/callback/oauth/session/signout). استثناؤها صريح
 * ومُدرج في الدليل، لا مخفي — وإلا صار المقياس إشارة حمراء كاذبة.
 */
export const AUTH_SURFACE_PREFIX = 'src/app/api/auth/';

/** كل الملفات تحت مجلد بنمط اسم، متتبَّعة بشكل تكراري. */
export function walk(dir, matches, acc = []) {
  let entries;
  try {
    entries = readdirSync(join(ROOT, dir));
  } catch {
    return acc;
  }
  for (const name of entries) {
    // مدخلات مخفية عابرة (مثل tests/.probe-* التي يكتبها مسبار الدلالية)
    // ليست مصادر: رؤيتها هنا كانت تحرّك العدّادات أثناء تشغيل متوازٍ في CI.
    if (name.startsWith('.')) continue;
    const rel = `${dir}/${name}`;
    let st;
    try {
      st = statSync(join(ROOT, rel));
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(rel, matches, acc);
    else if (matches(name)) acc.push(rel);
  }
  return acc;
}

/** عدد الاختبارات المُعلنة في ملف Vitest (it/test فقط، بلا .each). */
export function countDeclaredTests(source) {
  const re = /^\s*(?:it|test)(?:\.(?:only|skip|todo))?\s*\(/gm;
  return (source.match(re) || []).length;
}

/** كل `uses:` في ملف workflow مع مرجعها. */
export function parseActionRefs(source) {
  return source
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^-?\s*uses:/.test(l))
    .map((l) => l.replace(/^-?\s*uses:\s*/, '').split('#')[0].trim());
}

export function isShaPinned(ref) {
  const version = ref.split('@')[1] ?? '';
  return /^[0-9a-f]{40}$/.test(version.trim());
}

/**
 * الحساب الكامل. نقي بالنسبة لشجرة الملفات المقروءة (لا شبكة، لا وقت).
 * @param {{ extraCiGates?: RegExp[] }} [options] بوابات إضافية تُقاس مع الأساس
 *   (تسمح لاختبار أن يثبت سلوك الحساب دون ربط التقرير الملتزم بملف CI الوقت الحالي).
 * @returns {{ items: Array<{id:string,label:string,value:number,target:number,unit:string,evidence:string,pass:boolean}>, total:number, max:number }}
 */
export function computeReadiness(options = {}) {
  const { extraCiGates } = options;
  // `.tsx` as well as `.ts`: the readiness line said 557 tests / 53 files while
  // the suite ran 658 across 54, and the difference was exactly the component
  // tests this pattern did not match. A measure that cannot see a whole class
  // of files is not conservative, it is blind.
  const testFiles = walk('tests', (n) => /\.test\.tsx?$/.test(n));
  const declaredTests = testFiles.reduce((sum, f) => sum + countDeclaredTests(read(f)), 0);

  const routeFiles = walk('src/app/api', (n) => n === 'route.ts');
  const authSurface = routeFiles.filter((f) => f.startsWith(AUTH_SURFACE_PREFIX));
  const gatedRoutes = routeFiles.filter((f) => !f.startsWith(AUTH_SURFACE_PREFIX));
  // غلاف withApiGuard التجريبي (src/lib/apiGuard.ts) يستدعي requireUser
  // وenforceRateLimit داخلياً قبل المعالج؛ يُحتسب المسار محمياً به فقط ما
  // دام ملف الغلاف محتوياً على العلامات الأربع فعلياً (نفس قاعدة verify_real.py).
  const guardFile = 'src/lib/apiGuard.ts';
  const guardWired = (() => {
    try {
      const g = read(guardFile);
      return (
        g.includes('requireUser') &&
        g.includes('enforceRateLimit') &&
        g.includes('checkCookieSameOrigin') &&
        g.includes('x-request-id')
      );
    } catch {
      return false;
    }
  })();
  const protectedRoutes = gatedRoutes.filter(
    (f) => read(f).includes('requireUser') || (guardWired && read(f).includes('withApiGuard'))
  ).length;

  const ci = read('.github/workflows/ci.yml');
  // بوابات CI = الأساس السبع + أي بوابة إضافية يمرّرها المستدعي/الاختبار.
  const ciGatePatterns = [
    /npm run lint/,
    /npm (run )?proof:retry/,
    /npm (run )?proof:verify/,
    /npm (run )?gate:cvab/,
    /npm run benchmark\b/,
    /tsc --noEmit|npm run typecheck/,
    /npm (run )?test/,
    /npm run build/,
    /npm audit/,
    /manus_pdf_inventory\.py/,
    /npm (run )?gate:semantic/,
    /concurrency:/,
    ...(extraCiGates ?? []),
  ];
  const ciGateTarget = ciGatePatterns.length;
  const ciGates = ciGatePatterns.filter((re) => re.test(ci)).length;

  const workflows = walk('.github/workflows', (n) => n.endsWith('.yml'));
  const allRefs = workflows.flatMap((f) => parseActionRefs(read(f)));
  const pinned = allRefs.filter(isShaPinned).length;
  const pinRatio = allRefs.length ? Math.round((pinned / allRefs.length) * 100) : 0;

  const statusRoutes = walk('src/app/api/connectors', (n) => n === 'route.ts').filter((f) =>
    f.includes('/status/')
  ).length;

  const documentedBounds = new Set(
    read('docs/real-verification-2026-12-05.md').match(/\bR[1-9]\b/g) || []
  ).size;

  const docs = walk('docs', (n) => n.endsWith('.md')).length;
  const hasSecurity = read('SECURITY.md').length > 0 ? 1 : 0;
  const hasContributing = read('CONTRIBUTING.md').length > 0 ? 1 : 0;

  const components = walk('src/components', (n) => n.endsWith('.tsx'));
  const honestyLabels = components.filter((f) =>
    /(Demo|محاكاة|توضيحي)/.test(read(f))
  ).length;

  const items = [
    {
      id: 'tests',
      label: 'اختبارات معلنة (ثابتة بلا حلقات)',
      value: declaredTests,
      target: 250,
      unit: 'test',
      evidence: `${testFiles.length} ملفات في tests/`,
      pass: declaredTests >= 250,
    },
    {
      id: 'routeAuth',
      label: 'مسارات API محمية بـ requireUser',
      value: gatedRoutes.length ? Math.round((protectedRoutes / gatedRoutes.length) * 100) : 0,
      target: 100,
      unit: '%',
      evidence: `${protectedRoutes}/${gatedRoutes.length} مسار (+${authSurface.length} سطح مصادقة مستثنى صراحةً)`,
      pass: protectedRoutes === gatedRoutes.length && gatedRoutes.length > 0,
    },
    {
      id: 'ciGates',
      label: 'بوابات CI مفعّلة',
      value: ciGates,
      target: ciGateTarget,
      unit: 'gate',
      evidence: '.github/workflows/ci.yml',
      pass: ciGates === ciGateTarget,
    },
    {
      id: 'supplyChain',
      label: 'actions مثبّتة بـ SHA',
      value: pinRatio,
      target: 100,
      unit: '%',
      evidence: `${pinned}/${allRefs.length} مرجع في ${workflows.length} ملف`,
      pass: pinRatio === 100 && allRefs.length > 0,
    },
    {
      id: 'statusContract',
      label: 'موصّلات بعقد status موحّد',
      value: statusRoutes,
      target: 5,
      unit: 'connector',
      evidence: 'src/app/api/connectors/*/status/route.ts',
      pass: statusRoutes >= 5,
    },
    {
      id: 'bounds',
      label: 'حدود موثقة صراحة',
      value: documentedBounds,
      target: 1,
      unit: 'bound',
      evidence: 'docs/real-verification-2026-12-05.md §9',
      pass: documentedBounds >= 1,
    },
    {
      id: 'docs',
      label: 'مستندات + SECURITY + CONTRIBUTING',
      value: docs + hasSecurity + hasContributing,
      target: 10,
      unit: 'doc',
      evidence: 'docs/*.md + SECURITY.md + CONTRIBUTING.md',
      pass: docs + hasSecurity + hasContributing >= 10,
    },
    {
      id: 'honesty',
      label: 'مكوّنات تحمل وسوم صدق صريحة',
      value: honestyLabels,
      target: 1,
      unit: 'component',
      evidence: 'src/components/*.tsx',
      pass: honestyLabels >= 1,
    },
  ];

  const testsItem = items.find((i) => i.id === 'tests');
  const total = items.reduce((s, i) => s + (i.pass ? 1 : 0), 0);
  return { items, testsItem, total, max: items.length };
}

/** كتلة Markdown قابلة للتحديث داخل README (بين علامتين). */
export function renderMarkdown(report) {
  const testsItem = report.items.find((i) => i.id === 'tests');
  const rows = report.items.map(
    (i) =>
      `| ${i.pass ? '✅' : '❌'} | ${i.label} | ${i.value}${i.unit === '%' ? '%' : ` / ${i.target}`} | \`${i.evidence}\` |`
  );
  return [
    MARKER_BEGIN,
    '',
    `**Readiness proven from the tree (${report.total}/${report.max})** — generated by \`node tools/readinessScore.mjs\`.`,
    '',
    '| | Signal | Measured | Evidence |',
    '|---|---|---|---|',
    ...rows,
    '',
    `> ${testsItem.value} اختباراً في ${testsItem.evidence.split(' ')[0]} ملفاً — **معلنة** لا منفَّذة؛ العدد المنفَّذ يطبعه Vitest.`,
    '',
    MARKER_END,
  ].join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const report = computeReadiness();

  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const block = renderMarkdown(report);
  const writeIdx = args.indexOf('--write');
  if (writeIdx !== -1) {
    const target = args[writeIdx + 1] || 'README.md';
    const current = read(target);
    if (!current.includes(MARKER_BEGIN)) {
      console.error(`${target}: markers not found (expected ${MARKER_BEGIN})`);
      process.exitCode = 1;
      return;
    }
    const before = current.slice(0, current.indexOf(MARKER_BEGIN));
    const after = current.slice(current.indexOf(MARKER_END) + MARKER_END.length);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(ROOT, target), `${before}${block}${after}`);
    console.log(`${target}: readiness block updated (${report.total}/${report.max})`);
    return;
  }

  console.log(block);
}

const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main();
}
