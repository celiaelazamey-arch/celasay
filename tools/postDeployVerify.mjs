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
 *   node tools/postDeployVerify.mjs [--url URL] [--attempts N] [--delay-ms M] [--require-configured]
 *   --require-configured يجعل كل بتّات الإعداد إلزامية، لكنه لا يختبر الاتصال الفعلي.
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

const GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;
const DIGEST_RE = /^[0-9a-f]{12,64}$/i;

/**
 * منطق نقّي قابل للاختبار: يقيّم صحة استجابة /api/health.
 * @param {unknown} json جسم الاستجابة
 * @param {{ requiredBits?: string[], expectedSha?: string, requireSha?: boolean, requireConfigured?: boolean, expectedPinnedDigest?: string }} [opts]
 * @returns {{ ok: boolean, failures: string[], notes: string[] }}
 */
export function evaluateHealth(json, opts = {}) {
  const requiredBits = opts.requiredBits ?? REQUIRED_HEALTH_BITS;
  const expectedSha = typeof opts.expectedSha === 'string' ? opts.expectedSha.trim().toLowerCase() : '';
  const requireSha = Boolean(opts.requireSha);
  const failures = [];
  const notes = [];

  if (!json || typeof json !== 'object') {
    return { ok: false, failures: ['response-not-an-object'], notes };
  }
  const body = /** @type {Record<string, unknown>} */ (json);

  if (body.ok !== true) failures.push('ok-not-true');
  if (body.status !== 'healthy') failures.push('status-not-healthy');

  if ('commitSha' in body && body.commitSha !== null && body.commitSha !== undefined) {
    if (typeof body.commitSha !== 'string' || !GIT_SHA_RE.test(body.commitSha)) {
      failures.push('commit-sha-invalid');
    }
  }

  if (expectedSha) {
    if (!GIT_SHA_RE.test(expectedSha)) {
      failures.push('expected-sha-invalid');
    } else if (typeof body.commitSha === 'string' && GIT_SHA_RE.test(body.commitSha)) {
      const actual = body.commitSha.toLowerCase();
      const matches = actual.startsWith(expectedSha) || expectedSha.startsWith(actual);
      if (matches) {
        notes.push(`commit-sha-verified:${actual.slice(0, 7)}`);
      } else {
        failures.push(`commit-sha-mismatch:${actual.slice(0, 7)}!=${expectedSha.slice(0, 7)}`);
      }
    } else if (requireSha) {
      failures.push('commit-sha-missing');
    } else {
      // انتقال متدرج: إن لم ينشر السيرفر حقل commitSha بعد يُسجَّل بصدق كملاحظة.
      notes.push('commit-sha-not-exposed');
    }
  }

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
      // فحص العقد يبقى متوافقًا؛ بوابة الإصدار الصارمة اختيارية.
      if (opts.requireConfigured) failures.push(`required-unconfigured:${bit}`);
      else notes.push(`unconfigured-honest:${bit}`);
    }
  }

  // The pinned folder is a capability, so health publishes only a digest of it.
  // "Is it set?" is not the question that matters: a build pointed at the wrong
  // folder answers `true` too, and then every backup lands somewhere the owner
  // never looks. When the expected digest is supplied, it must match.
  const expectedDigest = typeof opts.expectedPinnedDigest === 'string'
    ? opts.expectedPinnedDigest.trim().toLowerCase()
    : '';
  const actualDigest = typeof checks.googleDrivePinnedFolderDigest === 'string'
    ? checks.googleDrivePinnedFolderDigest.trim().toLowerCase()
    : '';
  if (expectedDigest) {
    if (!DIGEST_RE.test(expectedDigest)) {
      failures.push('expected-pinned-digest-invalid');
    } else if (!DIGEST_RE.test(actualDigest)) {
      failures.push('pinned-folder-digest-missing');
    } else if (actualDigest !== expectedDigest) {
      failures.push(`pinned-folder-mismatch:${actualDigest.slice(0, 6)}!=${expectedDigest.slice(0, 6)}`);
    } else {
      notes.push(`pinned-folder-verified:${actualDigest.slice(0, 6)}`);
    }
  }

  const providers = checks.liveLlmProviders;
  if (!Array.isArray(providers) || providers.length === 0 || providers.some((p) => typeof p !== 'string')) {
    failures.push('liveLlmProviders-empty-or-invalid');
  }

  return { ok: failures.length === 0, failures, notes };
}

function parseArgs(argv) {
  const args = { url: DEFAULT_URL, attempts: 8, delayMs: 20_000, expectedSha: '', requireSha: false, requireConfigured: false, expectedPinnedDigest: '', inspect: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--inspect') args.inspect = true;
    if (argv[i] === '--url') args.url = argv[++i];
    else if (argv[i] === '--attempts') args.attempts = Number(argv[++i]);
    else if (argv[i] === '--delay-ms') args.delayMs = Number(argv[++i]);
    else if (argv[i] === '--expected-sha') args.expectedSha = argv[++i] ?? '';
    else if (argv[i] === '--require-sha') args.requireSha = true;
    else if (argv[i] === '--require-configured') args.requireConfigured = true;
    else if (argv[i] === '--expected-pinned-digest') args.expectedPinnedDigest = argv[++i] ?? '';
  }
  return args;
}

/**
 * حلقة التحقق نفسها، مفصولة عن CLI لتُقاس مباشرة في الاختبارات (وبدون
 * عمليّة فرعيّة لا تُحتسب تغطيتها). الحقن عبر deps يجعلها حتميّة تمامًا.
 * @param {{ url: string, attempts: number, delayMs: number, expectedSha: string, requireSha: boolean, requireConfigured?: boolean, expectedPinnedDigest?: string }} args
 * @param {{ fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<unknown>, log?: (line: string) => void }} [deps]
 * @returns {Promise<{ ok: boolean, failures: string[], notes: string[] }>}
 */
export async function runVerification(args, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = deps.log ?? ((line) => console.log(line));
  let last = { ok: false, failures: ['no-attempt'], notes: [] };

  for (let attempt = 1; attempt <= args.attempts; attempt += 1) {
    const url = `${args.url}${args.url.includes('?') ? '&' : '?'}cb=${Date.now()}`;
    try {
      const res = await fetchImpl(url, { cache: 'no-store', redirect: 'error' });
      if (!res.ok) {
        last = { ok: false, failures: [`http-${res.status}`], notes: [] };
      } else {
        last = evaluateHealth(await res.json(), {
          expectedSha: args.expectedSha,
          requireSha: args.requireSha,
          requireConfigured: args.requireConfigured,
          expectedPinnedDigest: args.expectedPinnedDigest,
        });
      }
    } catch (err) {
      last = { ok: false, failures: [`fetch-failed:${err?.code || err?.message || 'unknown'}`], notes: [] };
    }

    if (last.ok) break;
    if (attempt < args.attempts) {
      await sleep(args.delayMs);
    }
  }

  log(JSON.stringify({ url: args.url, attempts: args.attempts, ...last }, null, 2));
  return last;
}

/**
 * Read-only inspection of the public health contract, for verifying production
 * from a machine that can reach it (a CI runner) when the workstation cannot.
 * Prints presence-level facts only — booleans and the folder digest, both of
 * which the endpoint already publishes. No secret is read or printed.
 */
async function inspect(args) {
  const url = `${args.url}${args.url.includes('?') ? '&' : '?'}cb=${Date.now()}`;
  const res = await fetch(url, { cache: 'no-store', redirect: 'error' });
  if (!res.ok) {
    console.log(JSON.stringify({ ok: false, failure: `http-${res.status}` }));
    process.exitCode = 1;
    return;
  }
  const body = await res.json();
  const checks = (body && typeof body.checks === 'object' && body.checks) || {};
  console.log(JSON.stringify({
    ok: body.ok,
    status: body.status,
    commitSha: body.commitSha ?? null,
    pinnedFolderSet: checks.googleDrivePinnedFolder ?? null,
    pinnedFolderDigest: checks.googleDrivePinnedFolderDigest ?? null,
    driveConnectorConfigured: checks.googleDriveConnectorConfigured ?? null,
  }, null, 2));
  process.exitCode = body.ok === true ? 0 : 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.inspect) {
    await inspect(args);
    return;
  }
  const last = await runVerification(args);
  process.exitCode = last.ok ? 0 : 1;
}

// يُشغَّل كـ CLI فقط؛ التصديرات تبقى للاختبارات. مقارنة realpath تحمي من symlink.
const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main();
}
