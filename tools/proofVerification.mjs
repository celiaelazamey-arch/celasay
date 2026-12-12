#!/usr/bin/env node
/**
 * `npm run proof:verify` — دليل قابل للفحص على ادعاء «الردود مُتحقَّق منها».
 *
 * يشغّل اختبارات الفحص الثلاثة ويستخرج منها أرقامًا حقيقية، ثم يكتب حصيلة
 * **ثابتة بايتًا ببايت** إلى `docs/evidence/output-verification.json`.
 *
 * القواعد (نفس `tools/proofRetry.mjs`، وdocs/DOC-STYLE.md):
 * - لا يُختلق نجاح: `ok` يأتي من تقرير vitest نفسه، لا من صياغة.
 * - لا طابع زمني في الملف: CI يشغّل `git diff --exit-code` على هذا الملف،
 *   فالتوقيت يجعله يتغيّر بلا تغيّر في السلوك.
 * - النطاق معلن: ما هو محقَّق فعلًا، وما هو محاكى، وما لم يُثبت.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TEST_FILES = [
  'tests/agentGuardrails.test.ts',
  'tests/council.test.ts',
  'tests/councilRoute.test.ts',
  // The three fields the owner asked to surface to the user: invalid JSON,
  // rejected paths and truncation. Without this file the evidence counted the
  // engine's checks but never the badge that shows them.
  'tests/verificationEvidence.test.ts',
];
const OUT = 'docs/evidence/output-verification.json';

const reportPath = join(mkdtempSync(join(tmpdir(), 'proof-verify-')), 'report.json');
let ok = false;
let passed = 0;
let failed = 0;
let note = '';

try {
  execFileSync('npx', ['vitest', 'run', ...TEST_FILES, '--reporter=json', `--outputFile=${reportPath}`], {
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

const evidence = {
  claim:
    'كل رد يحمل نتيجة فحص مبنيّة على الشجرة (غلاف JSON، مسارات، أصول خارجية) — لا على كلمة «نجح».',
  tests: TEST_FILES,
  testsSha256: Object.fromEntries(
    TEST_FILES.map((f) => [f, createHash('sha256').update(readFileSync(f)).digest('hex')])
  ),
  command: `npx vitest run ${TEST_FILES.join(' ')}`,
  passed,
  failed,
  ok,
  ...(note ? { note } : {}),
  scope: {
    real: [
      'OutputVerification: jsonValid / rejectedPaths / duplicatePaths / truncatedFileCount / totalBytesCapped / invalidJsonFiles / externalAssetWarnings',
      'VerificationBadge يعرض invalid JSON وrejected paths وtruncation للمستخدم (tests/verificationEvidence.test.ts)',
      'المسار الكامل POST /api/agent → runExternalLLM → buildTurnResult مع مزوّد مُحاكى في fetch',
      'حسم المجلس من الوسوم على المسارين الحي والقالبي',
    ],
    simulated: ['استجابة المزوّد (fetch مُحاكى)، لا شبكة حقيقية'],
    notProven: [
      'جودة المخرجات من مزوّد حقيقي (تحتاج مفتاحًا وشبكة)',
      'أن النموذج يضع الوسوم بصدق — الحدّ مكتوب في docs/COUNCIL-MODE-AR.md §4',
    ],
  },
};

mkdirSync('docs/evidence', { recursive: true });
writeFileSync(OUT, `${JSON.stringify(evidence, null, 2)}\n`);

console.log(`${ok ? 'PASS' : 'FAIL'} — ${passed} passed, ${failed} failed → ${OUT}`);
console.log(`run finished at ${new Date().toISOString()} (not written to the file)`);
if (!ok) process.exit(1);
