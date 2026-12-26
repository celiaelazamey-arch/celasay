#!/usr/bin/env node
/**
 * autonomyPanel.mjs — لوحة الاستقلال: ستة أرقام تقيس «هل يعمل المشروع بلا صاحبه؟»
 *
 * Why this exists: `docs/AUTONOMY-PLAN-2026-12-26-AR.md` (من فيديو «مشروع يعمل
 * بمفرده») يجعل السؤال المحوري: هل النظام يعمل أسبوعًا بغيابي؟ السؤال لا يُجاب
 * بشعور، بل بستة أرقام مقيسة من الشجرة نفسها:
 *
 *   1. scheduled — كم مسار عمل مجدول، وكم منها يُنتج تقريرًا (لا يراقب فقط)؟
 *   2. gates     — كم خطوة في وظيفة `verify` تعمل بلا تدخّل؟
 *   3. density   — كم سطر اختبار لكل سطر `src` (حراسة بديلة عن العين)؟
 *   4. docs      — كم مستندًا يحمل أمرًا قابلًا للتشغيل (معرفة خارج الرأس)؟
 *   5. pipe      — كم خطوة من دورة التغيير صارت أمرًا (`ship`/`pr`/…)?
 *   6. ownerOnly — كم ملفًا في `src` يشترط هوية المالك (عنق الزجاجة)؟
 *
 * Determinism: الشجرة وحدها — لا شبكة، لا وقت، لا `git log`، لا تاريخ. فالتوليد
 * قابل لإعادة الإنتاج بايتًا ببايت، و`--check` يفشل عند الانحراف بدل أن يمرّ.
 *
 * No composite score: لا تُجمع المؤشرات في «درجة» واحدة. الأوزان اختراع، والرقم
 * المركّب يخفي أي بند انحدر. كل مؤشر يُقرأ بذاته.
 *
 * Usage:
 *   node tools/autonomyPanel.mjs --write    # regenerate docs/evidence/autonomy-panel.json
 *   node tools/autonomyPanel.mjs --check    # exit 1 when stale
 *   node tools/autonomyPanel.mjs --json     # print without writing
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PANEL_PATH = 'docs/evidence/autonomy-panel.json';
export const PIPE_SCRIPTS = ['ship', 'precommit', 'metrics:cycle', 'pr'];
const RUNNABLE = /(npm run |node tools\/|python3 tools\/|npx )/;
const CODE = /\.(ts|tsx)$/;
const TEST_FILE = /\.test\.(ts|tsx|mjs)$/;

const read = (root, path) => readFileSync(join(root, path), 'utf8');
const lines = (text) => text.split('\n').length;

/** Every file under `dir` (relative to root), sorted — deterministic by construction. */
export function walk(root, dir, accept) {
  const out = [];
  const visit = (current) => {
    for (const name of readdirSync(join(root, current)).sort()) {
      const rel = `${current}/${name}`;
      const stats = statSync(join(root, rel));
      if (stats.isDirectory()) {
        if (name === 'node_modules' || name === '.git' || name === '.next') continue;
        visit(rel);
      } else if (accept(rel)) {
        out.push(rel.split(sep).join('/'));
      }
    }
  };
  visit(dir);
  return out;
}

/** 1) Scripted workflows, and how many of them produce something a human reads. */
export function measureScheduled(root = process.cwd()) {
  const dir = '.github/workflows';
  const names = readdirSync(join(root, dir)).filter((n) => n.endsWith('.yml')).sort();
  const scheduled = names.filter((name) => /^\s*schedule:/m.test(read(root, `${dir}/${name}`)));
  // «يُنتج» = يفتح مسألة أو يرفع أثرًا. المراقبة وحدها ليست إنتاجًا.
  const reporting = scheduled.filter((name) =>
    /issues:\s*write|upload-artifact/.test(read(root, `${dir}/${name}`))
  );
  return {
    id: 'scheduled',
    label: 'الأتمتة المجدولة',
    value: scheduled.length,
    unit: 'مسار عمل',
    detail: `منها ${reporting.length} يُنتج تقريرًا أو أثرًا؛ والباقي يراقب فقط`,
    evidence: scheduled.map((name) => `${dir}/${name}`),
    verdict: `${reporting.length} من ${scheduled.length} تُنتج ما يُقرأ`,
  };
}

/** 2) Steps in CI's `verify` job — the part that needs no human to run. */
export function measureGates(root = process.cwd()) {
  const text = read(root, '.github/workflows/ci.yml');
  const start = text.indexOf('\n  verify:');
  const end = text.indexOf('\n  e2e:', start);
  const block = start === -1 ? '' : text.slice(start, end === -1 ? undefined : end);
  const steps = [...block.matchAll(/^\s+- name: (.+)$/gm)].map((m) => m[1].trim());
  return {
    id: 'gates',
    label: 'بوابات بلا يد',
    value: steps.length,
    unit: 'خطوة',
    detail: 'كل خطوة تفشل من تلقائها؛ لا يعتمد كشفها على انتباه أحد',
    evidence: ['.github/workflows/ci.yml', 'tools/gate.mjs'],
    verdict: `${steps.length} خطوة في وظيفة verify`,
  };
}

/** 3) Test lines per source line — the guard that stands in for a reviewer. */
export function measureDensity(root = process.cwd()) {
  const src = walk(root, 'src', (rel) => CODE.test(rel) && !rel.endsWith('.d.ts'));
  const tests = walk(root, 'tests', (rel) => TEST_FILE.test(rel));
  const sum = (files) => files.reduce((total, rel) => total + lines(read(root, rel)), 0);
  const srcLines = sum(src);
  const testLines = sum(tests);
  const ratio = srcLines === 0 ? 0 : testLines / srcLines;
  return {
    id: 'density',
    label: 'كثافة الحراسة',
    value: Math.round(ratio * 100) / 100,
    unit: 'سطر اختبار/سطر src',
    detail: `${testLines} سطر اختبار مقابل ${srcLines} سطر src (عدّ الأسطر بطريقة هذا الملف)`,
    evidence: ['tests/', 'src/'],
    verdict: ratio >= 1 ? 'الاختبارات تكفي وحدها كمرجع أول' : 'الاختبارات أقل من الكود — العين لا تزال لازمة',
  };
}

/** 4) Docs that carry a runnable command: knowledge outside the head. */
export function measureDocs(root = process.cwd()) {
  const docs = readdirSync(join(root, 'docs')).filter((n) => n.endsWith('.md')).sort();
  const runnable = docs.filter((name) => RUNNABLE.test(read(root, `docs/${name}`)));
  return {
    id: 'docs',
    label: 'معرفة قابلة للتشغيل',
    value: runnable.length,
    unit: 'مستندًا',
    detail: `من أصل ${docs.length} مستندًا في docs/ — أي أنها تحمل أمرًا يعيد إنتاج ما تقوله`,
    evidence: ['docs/'],
    verdict: `${runnable.length} من ${docs.length} تحمل أمرًا لا ادّعاءً`,
  };
}

/** 5) The change pipe: how much of ship → PR → merge is an order, not a habit. */
export function measurePipe(root = process.cwd()) {
  const scripts = JSON.parse(read(root, 'package.json')).scripts ?? {};
  const present = PIPE_SCRIPTS.filter((name) => typeof scripts[name] === 'string');
  const missing = PIPE_SCRIPTS.filter((name) => !present.includes(name));
  return {
    id: 'pipe',
    label: 'دورة التغيير كأوامر',
    value: present.length,
    unit: 'من 4',
    detail: missing.length ? `الناقص: ${missing.join(' · ')}` : 'فحص ← طلب ← قياس ← التزام: كلها أوامر',
    evidence: ['package.json', 'tools/auto_ship.py', 'tools/openPr.mjs', 'tools/cycleTime.mjs'],
    verdict: `${present.length} من ${PIPE_SCRIPTS.length} خطوات صارت أمرًا`,
  };
}

/** 6) Owner-only surfaces under src/: the bottleneck counted, not guessed. */
export function measureOwnerOnly(root = process.cwd()) {
  const files = walk(root, 'src', (rel) => CODE.test(rel));
  const hits = files.filter((rel) => read(root, rel).includes('ADMIN_USER_IDS'));
  return {
    id: 'ownerOnly',
    label: 'سطوح لا تعمل إلا بهويتك',
    value: hits.length,
    unit: 'ملفًا',
    detail: 'كل ملف يشترط ADMIN_USER_IDS يعني قرارًا لا يستطيع غيرك اتخاذه',
    evidence: hits.map((rel) => relative('.', rel).split(sep).join('/')),
    verdict: `${hits.length} ملفًا في src تشترط هوية المالك`,
  };
}

export function measure(root = process.cwd()) {
  return {
    _generated: 'tools/autonomyPanel.mjs --write — لا يُحرَّر يدويًا',
    _why: 'ستة أرقام تجيب سؤال «هل يعمل المشروع أسبوعًا بغيابي؟» بما يُقاس لا بما يُشعر.',
    _method: 'الشجرة وحدها: لا شبكة، لا وقت، لا git — فالتوليد حتمي وقابل لإعادة الإنتاج.',
    _noComposite:
      'لا درجة مركّبة: الأوزان اختراع، والرقم الواحد يخفي أي بند انحدر. كل مؤشر يُقرأ بذاته.',
    indicators: [
      measureScheduled(root),
      measureGates(root),
      measureDensity(root),
      measureDocs(root),
      measurePipe(root),
      measureOwnerOnly(root),
    ],
  };
}

export function main(argv = process.argv.slice(2)) {
  const write = argv.includes('--write');
  const check = argv.includes('--check');
  const panel = measure();
  const serialized = `${JSON.stringify(panel, null, 2)}\n`;

  if (write) {
    writeFileSync(PANEL_PATH, serialized, 'utf8');
    console.log(`autonomyPanel: كُتب ${PANEL_PATH} — ${panel.indicators.length} مؤشرًا`);
    return 0;
  }

  if (check) {
    let current = '';
    try {
      current = readFileSync(PANEL_PATH, 'utf8');
    } catch {
      console.error(`autonomyPanel: الملف ${PANEL_PATH} مفقود — شغّل --write`);
      return 1;
    }
    if (current !== serialized) {
      console.error('autonomyPanel: اللوحة قديمة — شغّل node tools/autonomyPanel.mjs --write');
      return 1;
    }
    console.log('autonomyPanel: اللوحة مطابقة للشجرة');
    return 0;
  }

  console.log(serialized);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main());
}
