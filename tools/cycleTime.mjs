#!/usr/bin/env node
/**
 * cycleTime.mjs — زمن دورة التغيير رقمًا، لا شعورًا.
 *
 * Why this exists: `docs/LAZY-MILLIONAIRE-EXECUTION-PLAN-AR.md` §4 (المسار 1)
 * needs one number for «كم يستغرق التغيير حتى يستقر؟» BEFORE any improvement is
 * claimed. This repository measures tests, routes, migrations and waivers — and
 * never measured latency. A pipe whose speed is a feeling cannot be optimised.
 *
 * What it measures: `createdAt → mergedAt` per merged pull request, read from
 * `gh pr list` (one read-only query; no writes, no pushes, no API mutation).
 *
 * What it refuses to claim: which slice of the window was CI and which was
 * waiting for a human. It reports the distribution and the slowest entries with
 * their UTC start hour, then stops. Naming a cause without measuring it is the
 * failure mode this repository keeps paying for.
 *
 * Usage:
 *   node tools/cycleTime.mjs            # human report
 *   node tools/cycleTime.mjs --limit 25
 *   node tools/cycleTime.mjs --json     # machine-readable summary
 *
 * Exit: 0 measured · 2 `gh` missing or unauthenticated (an honest failure, never
 * a zero that would read as a fast pipe) · 3 nothing merged in range.
 */

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const MINUTE_MS = 60_000;
export const DEFAULT_LIMIT = 50;
export const SLOWEST_SHOWN = 3;

const round1 = (n) => Math.round(n * 10) / 10;

/** Minutes between two ISO timestamps, or null when either is unparseable. */
export function minutesBetween(startIso, endIso) {
  const start = Date.parse(startIso ?? '');
  const end = Date.parse(endIso ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return (end - start) / MINUTE_MS;
}

/** Median of numbers; null for an empty list. Even counts average the middle two. */
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Pure summary of merged pull requests.
 *
 * Entries without `mergedAt`, or with a non-positive duration (clock skew), are
 * counted in `skipped` instead of being silently dropped: a measurement that
 * hides its own holes reads as complete.
 *
 * @param {Array<{number:number, createdAt:string, mergedAt:string|null}>} pulls
 */
export function summarize(pulls, { slowest = SLOWEST_SHOWN } = {}) {
  const rows = [];
  let skipped = 0;

  for (const pull of pulls ?? []) {
    const minutes = pull?.mergedAt ? minutesBetween(pull.createdAt, pull.mergedAt) : null;
    if (minutes === null || minutes <= 0) {
      skipped += 1;
      continue;
    }
    rows.push({
      number: pull.number,
      minutes,
      startUtcHour: new Date(pull.createdAt).getUTCHours(),
    });
  }

  const values = rows.map((row) => row.minutes);
  const buckets = {
    under15: values.filter((v) => v < 15).length,
    under60: values.filter((v) => v >= 15 && v < 60).length,
    under240: values.filter((v) => v >= 60 && v < 240).length,
    over240: values.filter((v) => v >= 240).length,
  };

  return {
    count: rows.length,
    skipped,
    medianMinutes: values.length ? round1(median(values)) : null,
    meanMinutes: values.length ? round1(values.reduce((a, b) => a + b, 0) / values.length) : null,
    maxMinutes: values.length ? round1(Math.max(...values)) : null,
    buckets,
    slowest: [...rows].sort((a, b) => b.minutes - a.minutes).slice(0, slowest),
  };
}

/** Human-readable report. Arabic labels, English identifiers. */
export function renderReport(summary) {
  if (!summary.count) {
    return [
      'زمن دورة التغيير: لا طلب مدمج في النطاق المقروء.',
      `تُخطّي: ${summary.skipped} — لا رقم، ولا ادّعاء بسرعة.`,
    ].join('\n');
  }

  const lines = [
    `زمن دورة التغيير — ${summary.count} طلبًا مدمجًا (تُخطّي: ${summary.skipped})`,
    `الوسيط: ${summary.medianMinutes} دقيقة · المتوسط: ${summary.meanMinutes} · الأطول: ${summary.maxMinutes}`,
    `التوزيع: أقل من 15 د: ${summary.buckets.under15} · 15–60: ${summary.buckets.under60}` +
      ` · 1–4 س: ${summary.buckets.under240} · أكثر من 4 س: ${summary.buckets.over240}`,
    'الأبطأ (البداية بتوقيت UTC — لا يُنسب سببها بلا قياس):',
  ];

  for (const row of summary.slowest) {
    lines.push(`  #${row.number} — ${round1(row.minutes)} دقيقة · بدأت ${String(row.startUtcHour).padStart(2, '0')}:xx UTC`);
  }

  return lines.join('\n');
}

function readMerged(limit) {
  return spawnSync(
    'gh',
    [
      'pr',
      'list',
      '--state',
      'merged',
      '--limit',
      String(limit),
      '--json',
      'number,createdAt,mergedAt',
    ],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  );
}

export function main(argv = process.argv.slice(2)) {
  const limitFlag = argv.indexOf('--limit');
  const limit = limitFlag >= 0 ? Number(argv[limitFlag + 1]) : DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit <= 0 || limit > 1000) {
    console.error('cycleTime: --limit يجب أن يكون عددًا صحيحًا بين 1 و1000');
    return 2;
  }

  const run = readMerged(limit);
  if (run.error || run.status !== 0) {
    console.error(
      'cycleTime: تعذّر قراءة `gh pr list` — تحقق من تثبيت gh ومن المصادقة. لا رقم أفضل من رقم كاذب.'
    );
    if (run.stderr) console.error(String(run.stderr).trim().slice(0, 800));
    return 2;
  }

  let pulls;
  try {
    pulls = JSON.parse(run.stdout || '[]');
  } catch {
    console.error('cycleTime: مخرجات gh ليست JSON صالحًا');
    return 2;
  }

  const summary = summarize(pulls);

  if (argv.includes('--json')) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(renderReport(summary));
  }

  return summary.count ? 0 : 3;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main());
}
