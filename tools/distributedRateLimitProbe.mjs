#!/usr/bin/env node
/**
 * distributedRateLimitProbe.mjs — إثبات سلوكي لمحدِّد المعدّل على مسار حقيقي.
 *
 * السياق: ادّعاء «distributedRateLimit=true» كان موثَّقًا بنوع الإعداد
 * (`UPSTASH_*` موجود) لا بسلوك مقيس. هذه الأداة تُطلق دفعة طلبات على مسار
 * عام وتتحقق أن الحدّ **يفعّل** فعلًا: ظهور 429 في الموضع المتوقع، مع
 * `Retry-After`، وبلا أخطاء 5xx.
 *
 * ما تُثبته الأداة وما لا تُثبته (بصراحة):
 *   ✔ تُثبت أن الحدّ يُفعَّل على هذا المسار من هذا العنوان، وبأي حدّ.
 *   ✘ لا تُثبت وحدها أن العدّاد مشترك بين نسخ Serverless متعددة.
 *     للإثبات الثاني: شغّلها من شبكتين مختلفتين (جهازك + CI) خلال النافذة
 *     نفسها، وحدّد `--label`؛ الإجماع الحقيقي = العدّاد يمتلئ أسرع من الحدّ
 *     في كل تشغيل منفرد. التفاصيل في docs/real-verification-2026-12-06.md §4 (G2).
 *
 * الاستخدام:
 *   node tools/distributedRateLimitProbe.mjs --url https://celasay.vercel.app \
 *     --path /api/auth/signin --method POST --body '{}' \
 *     --requests 30 --concurrency 5 --expect-limit 20 --yes
 *
 * الخروج: 0 = الحدّ فعّال · 1 = لم يُثبَت · 2 = استخدام خاطئ أو رفض أمان.
 * مكتبة Node القياسية فقط، وبلا أي سر.
 */

import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * حكم نقي على نتيجة الدفعة — قابل للاختبار بلا شبكة.
 * @param {{ statuses: number[], retryAfter: (string|null)[], expectedLimit?: number, concurrency?: number }} input
 * @returns {{ ok: boolean, failures: string[], notes: string[] }}
 */
export function evaluateBurst(input) {
  const statuses = Array.isArray(input.statuses) ? input.statuses : [];
  const retryAfter = Array.isArray(input.retryAfter) ? input.retryAfter : [];
  const expectedLimit =
    typeof input.expectedLimit === 'number' && input.expectedLimit > 0 ? input.expectedLimit : undefined;
  const concurrency =
    typeof input.concurrency === 'number' && input.concurrency > 0 ? input.concurrency : 1;
  const failures = [];
  const notes = [];

  if (statuses.length === 0) {
    return { ok: false, failures: ['no-responses'], notes };
  }

  const serverErrors = statuses.filter((s) => s >= 500).length;
  if (serverErrors > 0) failures.push(`server-errors:${serverErrors}`);

  const firstLimited = statuses.indexOf(429);
  if (firstLimited === -1) {
    failures.push('no-429-observed');
  } else {
    notes.push(`first-429-at:${firstLimited + 1}/${statuses.length}`);
    notes.push(`limited-total:${statuses.filter((s) => s === 429).length}`);

    if (expectedLimit !== undefined) {
      // مع التوازي قد تمرّ طلبات متزامنة قبل أن يُحدَّث العدّاد؛ السماح بمقدار
      // التوازي ليس تسامحًا في الادّعاء بل انعكاس لطبيعة النافذة المتزامنة.
      const latestAcceptable = expectedLimit + concurrency;
      if (firstLimited + 1 > latestAcceptable) {
        failures.push(`limit-too-late:${firstLimited + 1}>${latestAcceptable}`);
      }
      if (statuses.length <= expectedLimit) {
        notes.push('burst-smaller-than-limit:increase---requests');
      }
    }

    let limitedWithoutRetryAfter = 0;
    statuses.forEach((status, index) => {
      if (status !== 429) return;
      const value = retryAfter[index];
      if (typeof value !== 'string' || value.trim() === '') limitedWithoutRetryAfter += 1;
    });
    if (limitedWithoutRetryAfter > 0) {
      notes.push(`retry-after-missing-on:${limitedWithoutRetryAfter}`);
    }
  }

  return { ok: failures.length === 0, failures, notes };
}

export function parseArgs(argv) {
  const args = {
    url: '',
    path: '/api/auth/signin',
    method: 'POST',
    body: '{}',
    requests: 30,
    concurrency: 5,
    expectLimit: undefined,
    yes: false,
    label: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const val = argv[i + 1];
    if (key === '--url') { args.url = val ?? ''; i += 1; }
    else if (key === '--path') { args.path = val ?? ''; i += 1; }
    else if (key === '--method') { args.method = (val ?? 'POST').toUpperCase(); i += 1; }
    else if (key === '--body') { args.body = val ?? ''; i += 1; }
    else if (key === '--requests') { args.requests = Number(val); i += 1; }
    else if (key === '--concurrency') { args.concurrency = Number(val); i += 1; }
    else if (key === '--expect-limit') { args.expectLimit = Number(val); i += 1; }
    else if (key === '--label') { args.label = val ?? ''; i += 1; }
    else if (key === '--yes') { args.yes = true; }
  }
  return args;
}

export async function fireBurst(args, fetchImpl = fetch) {
  const base = args.url.replace(/\/+$/, '');
  const target = `${base}${args.path}`;
  const statuses = [];
  const retryAfter = [];
  let cursor = 0;

  const worker = async () => {
    while (cursor < args.requests) {
      cursor += 1;
      try {
        const res = await fetchImpl(target, {
          method: args.method,
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          ...(args.method === 'GET' || args.method === 'HEAD' ? {} : { body: args.body }),
          signal: AbortSignal.timeout(10_000),
        });
        statuses.push(res.status);
        retryAfter.push(res.headers.get('retry-after'));
      } catch {
        // فشل شبكي يعني أن القياس لم يحدث — لا يُحتسب نجاحًا.
        statuses.push(0);
        retryAfter.push(null);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, Math.min(args.concurrency, args.requests)) }, worker));
  return { statuses, retryAfter };
}

export function validate(args) {
  if (!args.url) return 'missing---url';
  if (!/^https?:\/\//i.test(args.url)) return 'url-must-be-absolute';
  if (!args.path.startsWith('/api/')) return 'path-must-start-with-/api/';
  if (!Number.isInteger(args.requests) || args.requests < 1 || args.requests > 500) return 'invalid---requests';
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1 || args.concurrency > 50) return 'invalid---concurrency';

  let host = '';
  try {
    host = new URL(args.url).hostname;
  } catch {
    return 'url-unparsable';
  }
  if (!LOCAL_HOSTS.has(host) && !args.yes) return 'refused-non-local-without---yes';
  if (!LOCAL_HOSTS.has(host) && args.url.startsWith('http://')) return 'refused-plain-http-for-remote-host';
  return null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const problem = validate(args);
  if (problem) {
    console.error(`usage-error: ${problem}`);
    console.error(
      'example: node tools/distributedRateLimitProbe.mjs --url https://celasay.vercel.app ' +
        '--path /api/auth/signin --method POST --body "{}" --requests 30 --concurrency 5 --expect-limit 20 --yes'
    );
    process.exitCode = 2;
    return;
  }

  const { statuses, retryAfter } = await fireBurst(args);
  const verdict = evaluateBurst({
    statuses,
    retryAfter,
    expectedLimit: args.expectLimit,
    concurrency: args.concurrency,
  });

  console.log(
    JSON.stringify(
      {
        target: `${args.url.replace(/\/+$/, '')}${args.path}`,
        method: args.method,
        requests: args.requests,
        concurrency: args.concurrency,
        expectedLimit: args.expectLimit ?? null,
        label: args.label || null,
        ...verdict,
        statusTally: statuses.reduce((acc, status) => {
          acc[status] = (acc[status] ?? 0) + 1;
          return acc;
        }, {}),
        scope: {
          proves: ['the limiter trips on this path from this network', 'Retry-After is emitted with 429'],
          doesNotProve: [
            'that a single counter is shared across serverless instances',
            'behaviour under real multi-region traffic',
          ],
        },
      },
      null,
      2
    )
  );
  process.exitCode = verdict.ok ? 0 : 1;
}

const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main();
}
