#!/usr/bin/env node
/**
 * Golden Public Suite Runner (`npm run eval:golden`)
 *
 * يشغّل حزمة `tests/golden/public/v1/` حتمياً وبلا شبكة عبر `tests/goldenRunner.test.ts`،
 * ويتحقق من تطابق `docs/evidence/golden-public-report.json` بايتاً ببايت.
 *
 * الاستخدام:
 *   node tools/golden/run-public.mjs           # تشغيل وتحقق ضد التقرير الملتزم
 *   node tools/golden/run-public.mjs --write   # تحديث docs/evidence/golden-public-report.json
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const REPORT_PATH = resolve(ROOT, 'docs/evidence/golden-public-report.json');
const writeMode = process.argv.includes('--write');

execFileSync('npx', ['vitest', 'run', 'tests/goldenRunner.test.ts'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    CI: 'true',
    ...(writeMode ? { GOLDEN_REPORT_WRITE: '1' } : {}),
  },
});

const report = JSON.parse(readFileSync(REPORT_PATH, 'utf8'));
console.log(
  `PASS — Golden Public Suite (${report.passedCases}/${report.publicCasesExecuted} cases · falsePass=${report.falsePassCount} · hardCapBreaches=${report.hardCapBreaches} · routingMisreports=${report.routingMisreportCount} · measuredPublicCostDelta=${report.costAccounting.measuredSuiteCostReductionPct}% · holdout=${report.holdoutStatus})`
);
