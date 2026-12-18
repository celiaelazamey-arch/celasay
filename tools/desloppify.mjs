#!/usr/bin/env node
/**
 * مُشغِّل `desloppify` من البيئة المعزولة — يمرّر جميع الوسائط كما هي.
 *
 * السبب في هذا التغليف لا في السطر المباشر في package.json: الأداة ليست
 * تبعية npm ولا runtime dependency (انظر docs/DESLOPPIFY-INTEGRATION-AR.md §2)
 * وتُثبَّت مرة واحدة في venv متجاهل بـgit. عند الغياب نطبع خطوات التثبيت
 * بدل خطأ «الأمر غير موجود» الصامت.
 *
 * الاستخدام: node tools/desloppify.mjs <args…>
 *   npm run health:scan    →  --lang typescript scan --path . --no-badge
 *   npm run health:python  →  --lang python scan --path tools --no-badge
 *   npm run health:status  →  status
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [
  path.join(root, '.venv-desloppify', 'bin', 'desloppify'),
  path.join(root, '.venv-desloppify', 'Scripts', 'desloppify.exe'),
];
const bin = candidates.find((p) => existsSync(p));

if (!bin) {
  console.error('[health] البيئة المعزولة غير موجودة (.venv-desloppify). ثبّت مرة واحدة:');
  console.error('  python3 -m venv .venv-desloppify');
  console.error('  .venv-desloppify/bin/pip install --upgrade "desloppify[full]==1.0"');
  console.error('ثم أعد الأمر. التفاصيل: docs/DESLOPPIFY-INTEGRATION-AR.md (المرحلة 0).');
  process.exit(2);
}

const result = spawnSync(bin, process.argv.slice(2), { stdio: 'inherit', cwd: root });
if (result.error) {
  console.error(`[health] تعذّر تشغيل ${bin}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
