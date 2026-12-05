#!/usr/bin/env node
/**
 * postDeployVerify.mjs — التحقق الآلي بعد النشر (مستخرج من انضباط بوابات
 * النشر في `computer_use`/`ccelia2027`: فحوصات صريحة، بلا أسرار، قراءة فقط).
 *
 * يقرأ /api/health للإنتاج ويطابقه مع عقد البتّات الحالية:
 *   - `ok:true` و`status:"healthy"` إلزاميان.
 *   - كل بتّ حضور مطلوب موجود ونوعه boolean.
 *   - `liveLlmProviders` مصفوفة غير فارغة.
 *   - `configured:false` = «غير مهيأ» بصدق — ملاحظة وليست فشلاً.
 *
 * الاستخدام:
 *   node tools/postDeployVerify.mjs [--url URL] [--attempts N] [--delay-ms M]
 *
 * الخروج: 0 عند نجاح الفحص، 1 عند الفشل بعد كل المحاولات.
 */

import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEFAULT_URL = 'https://celasay.vercel.app/api/health';

/** بتّات الحضور المطلوبة في عقد /api/health الحالي. */
export const REQUIRED_HEALTH_BITS = [
  'authConfigured',
  'supabaseSyncConfigured',
  'distributedRateLimit',
  'vercelApiConfigured',
  'googleDriveConnectorConfigured',
  'githubConnectorConfigured',
  'notionConnectorConfigured',
  'linearConnectorConfigured',
  'dropboxConnectorConfigured',
];

/**
 * منطق نقّي قابل للاختبار: يقيّم صحة استجابة /api/health.
 * @param {unknown} json جسم الاستجابة
 * @param {{ requiredBits?: string[] }} [opts]
 * @returns {{ ok: boolean, failures: string[], notes: string[] }}
 */
export function evaluateHealth(json, opts = {}) {
  const requiredBits = opts.requiredBits ?? REQUIRED_HEALTH_BITS;
  const failures = [];
  const notes = [];

  if (!json || typeof json !== 'object') {
    return { ok: false, failures: ['response-not-an-object'], notes };
  }
  const body = /** @type {Record<string, unknown>} */ (json);

  if (body.ok !== true) failures.push('ok-not-true');
  if (body.status !== 'healthy') failures.push('status-not-healthy');

  const checks = body.checks && typeof body.checks === 'object'
    ? /** @type {Record<string, unknown>} */ (body.checks)
    : null;
  if (!checks) {
    failures.push('checks-missing');
    return { ok: failures.length === 0, failures, notes };
  }

  for (const bit of requiredBits) {
    const value = checks[bit];
    if (typeof value !== 'boolean') {
      failures.push(`bit-missing-or-not-boolean:${bit}`);
    } else if (value === false) {
      // «غير مهيأ» بصدق = حالة صحيحة، تُسجَّل ملاحظة فقط.
      notes.push(`unconfigured-honest:${bit}`);
    }
  }

  const providers = checks.liveLlmProviders;
  if (!Array.isArray(providers) || providers.length === 0 || providers.some((p) => typeof p !== 'string')) {
    failures.push('liveLlmProviders-empty-or-invalid');
  }

  return { ok: failures.length === 0, failures, notes };
}

function parseArgs(argv) {
  const args = { url: DEFAULT_URL, attempts: 8, delayMs: 20_000 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--url') args.url = argv[++i];
    else if (argv[i] === '--attempts') args.attempts = Number(argv[++i]);
    else if (argv[i] === '--delay-ms') args.delayMs = Number(argv[++i]);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let last = { ok: false, failures: ['no-attempt'], notes: [] };

  for (let attempt = 1; attempt <= args.attempts; attempt += 1) {
    const url = `${args.url}${args.url.includes('?') ? '&' : '?'}cb=${Date.now()}`;
    try {
      const res = await fetch(url, { cache: 'no-store', redirect: 'error' });
      if (!res.ok) {
        last = { ok: false, failures: [`http-${res.status}`], notes: [] };
      } else {
        last = evaluateHealth(await res.json());
      }
    } catch (err) {
      last = { ok: false, failures: [`fetch-failed:${err?.code || err?.message || 'unknown'}`], notes: [] };
    }

    if (last.ok) break;
    if (attempt < args.attempts) {
      await new Promise((r) => setTimeout(r, args.delayMs));
    }
  }

  console.log(JSON.stringify({ url: args.url, attempts: args.attempts, ...last }, null, 2));
  process.exitCode = last.ok ? 0 : 1;
}

// يُشغَّل كـ CLI فقط؛ التصديرات تبقى للاختبارات. مقارنة realpath تحمي من symlink.
const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main();
}
