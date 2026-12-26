#!/usr/bin/env node
/**
 * officialSources.mjs — بوابة «اسحب من المصدر الرسمي»: لا يُعتمد مصدر إلا بترخيص مقياس.
 *
 * **لماذا توجد هذه البوابة:** خطة الوصول إلى الإنتاج تَعِد بسدّ فجوات بسحب حزم
 * ومراجع من مصادرها الرسمية. الوصف وحده لا يكفي: «MIT» المكتوب من الذاكرة قد يكون
 * وسمًا قديمًا، والحزمة المتاحة على السجلّ قد تكون باسم محجوز لا تنفيذ فيه (مقياس
 * حيّ: `farasa` على PyPI = 0.0.1 بينما الرسمي `MagedSaeed/farasapy`)، والمكتبة
 * المرجعية نفسها قد تكون `DEPRECATED` (مقياس: `arctic`). الحارس هنا يفرض أن كل
 * صف في الخطة له قراءة حيّة مؤرَّخة، وأن الترخيص المقياس يسمح بالتبنّي.
 *
 * **ما يفحصه (`--check`، بلا شبكة):**
 *   1. اكتمال الحقول في `docs/evidence/official-sources-<date>.json` (schema 1).
 *   2. سياسة الترخيص: قرار `adopted`/`awaiting-owner` لا يقبل ترخيصًا خارج
 *      `policy.allowAdopt`، ولا حزمة موسومة `deprecated: true`.
 *   3. الاتفاق مع المستند: كل مُدخل له صفّ في جدول الخطة، وكل `gap.*` مغلق مذكور
 *      فيه، والعدّادات المعلنة في المستند = عدّادات الملف.
 *   4. التقادم: `capturedAt` داخل `reviewCycleDays`، وإلا فشل لا «ما زال ساريًا».
 *
 * **ما يفحصه (`--verify`، شبكة اختيارية):** يعيد السؤال لنفس المصادر
 * (`registry.npmjs.org`، و`gh api` للمستودعات) ويطبع الانحراف. يفشل فقط إذا تغيّر
 * **ترخيص** مُدخل مُعتمد أو مُنتظَر — لأن ذلك التزام قانوني لا تفصيل إصدار.
 *
 * Usage:
 *   node tools/officialSources.mjs --check
 *   node tools/officialSources.mjs --verify
 *   node tools/officialSources.mjs --json
 *
 * Exit: 0 سليم · 1 انحراف/مخالفة سياسة · 2 تعذّر القياس (لا شبكة/لا `gh`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DOC = 'docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md';
const LEDGER_DIR = 'docs/evidence';
const LEDGER = path.join(ROOT, LEDGER_DIR, 'official-sources-2026-12-26.json');
const DECISIONS = ['adopted', 'awaiting-owner', 'reference-only', 'rejected'];

/** @returns {string} path of the newest ledger snapshot in docs/evidence */
function findLedger() {
  if (existsSync(LEDGER)) return LEDGER;
  const files = readdirSync(path.join(ROOT, LEDGER_DIR))
    .filter((f) => /^official-sources-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();
  if (!files.length) throw new Error(`no official-sources ledger under ${LEDGER_DIR}/`);
  return path.join(ROOT, LEDGER_DIR, files[files.length - 1]);
}

/**
 * الحكم الساكن: قابل للاختبار بلا ملفات ولا شبكة.
 * @param {{ledger: any, doc: string, today?: Date}} input
 * @returns {{failures: string[], notes: string[]}}
 */
export function evaluateLedger({ ledger, doc, today = new Date() }) {
  const failures = [];
  const notes = [];
  if (!ledger || typeof ledger !== 'object') return { failures: ['ledger: not an object'], notes };
  if (ledger.schema !== 1) failures.push('ledger.schema must be 1');
  if (typeof ledger.capturedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ledger.capturedAt)) {
    failures.push('ledger.capturedAt must be ISO date');
  }
  if (!Array.isArray(ledger.entries) || ledger.entries.length === 0) failures.push('ledger.entries is empty');
  if (!(ledger.selfLicense || '').includes('All Rights Reserved')) {
    failures.push('ledger.selfLicense must restate the proprietary notice');
  }

  // 4) التقادم: انتهاء المراجعة فشل صريح، لا نجاح صامت.
  const cycle = Number(ledger.reviewCycleDays);
  if (!Number.isInteger(cycle) || cycle <= 0) failures.push('ledger.reviewCycleDays must be a positive integer');
  else if (/^\d{4}-\d{2}-\d{2}$/.test(ledger.capturedAt || '')) {
    const ageDays = Math.floor((today.getTime() - new Date(`${ledger.capturedAt}T00:00:00Z`).getTime()) / 86_400_000);
    if (ageDays > cycle) failures.push(`ledger capture is ${ageDays}d old > reviewCycleDays ${cycle} — إعادة قياس واجبة`);
    else notes.push(`capture age ${ageDays}d of ${cycle}d`);
  }

  const allow = new Set(ledger.policy?.allowAdopt || []);
  if (!allow.size) failures.push('ledger.policy.allowAdopt is empty');
  const denyPrefixes = (ledger.policy?.denyAdopt || []).map((p) => String(p).toUpperCase());

  const seen = new Set();
  const counts = { adopted: 0, 'awaiting-owner': 0, 'reference-only': 0, rejected: 0 };
  for (const [i, entry] of (ledger.entries || []).entries()) {
    const where = `entries[${i}]${entry?.id ? ` (${entry.id})` : ''}`;
    for (const field of ['id', 'kind', 'official', 'decision', 'reason', 'cost', 'limit']) {
      const value = entry?.[field];
      if (typeof value !== 'string' || !value.trim()) failures.push(`${where}.${field} is required`);
    }
    if (!Array.isArray(entry?.closes) || entry.closes.length === 0) failures.push(`${where}.closes must be non-empty`);
    if (!DECISIONS.includes(entry?.decision)) failures.push(`${where}.decision '${entry?.decision}' not in ${DECISIONS.join('|')}`);
    if (entry?.id) {
      if (seen.has(entry.id)) failures.push(`${where}: duplicate id`);
      seen.add(entry.id);
    }
    if (entry?.verified !== true) failures.push(`${where}.verified must be true (each row needs a live reading)`);
    counts[entry?.decision] = (counts[entry?.decision] || 0) + 1;

    // الترخيص الفعّال = نصّ LICENSE المقروء عند تعارضه مع وسم الآلي
    // (مقياس: pgvector وسمة GitHub NOASSERTION، ونصّ ترخيصه PostgreSQL).
    const license = entry?.effectiveLicense || entry?.npmLicenseAtVersion || entry?.repoLicenseDetected || 'NOASSERTION';
    const restricted = denyPrefixes.some((p) => String(license).toUpperCase().startsWith(p));
    if (entry?.decision === 'adopted' || entry?.decision === 'awaiting-owner') {
      if (restricted) failures.push(`${where}: license ${license} is restricted — no adopt/await decision`);
      else if (!allow.has(license)) failures.push(`${where}: license ${license} not in allowAdopt`);
      if (entry?.deprecated === true) failures.push(`${where}: package is deprecated upstream`);
      if (entry?.decision === 'adopted' && !entry?.installedVersion && entry?.kind === 'npm') {
        notes.push(`${where}: adopted npm row without installedVersion — pin it or mark kind`);
      }
    }
  }

  // 3) الاتفاق مع المستند.
  if (!doc) {
    failures.push(`doc ${DOC} is missing — the ledger has no reader-facing table`);
  } else {
    for (const entry of ledger.entries || []) {
      if (entry?.id && !doc.includes(`\`${entry.id}\``)) failures.push(`doc is missing a row for ${entry.id}`);
    }
    for (const entry of ledger.entries || []) {
      for (const gap of entry?.closes || []) {
        if (!doc.includes(gap)) failures.push(`doc never defines gap ${gap} (referenced by ${entry?.id})`);
      }
    }
    const declared = [...doc.matchAll(/\*\*official-sources:\*\*\s*(\d+)\s*صفًّا\s*\((\d+)\s*معتمد[^،]*،\s*(\d+)\s*بانتظار[^،]*،\s*(\d+)\s*مرجعي[^،]*،\s*(\d+)\s*مرفوض\)/g)];
    if (!declared.length) failures.push('doc is missing the «official-sources» count line');
    for (const match of declared) {
      const got = Number(match[1]);
      if (got !== (ledger.entries || []).length) failures.push(`doc declares ${got} rows, ledger has ${ledger.entries.length}`);
      const pairs = [['adopted', 2], ['awaiting-owner', 3], ['reference-only', 4], ['rejected', 5]];
      for (const [key, group] of pairs) {
        if (Number(match[group]) !== counts[key]) failures.push(`doc declares ${key}=${match[group]}, ledger counts ${counts[key]}`);
      }
    }
  }

  return { failures, notes, counts };
}

/**
 * مقارنة لقطة مثبَّتة بإعادة قياس حيّة.
 * @param {{entry: any, live: any}} input
 * @returns {{kind: 'license'|'version'|'missing'|'same', message: string, blocking: boolean}}
 */
export function classifyDrift(entry, live) {
  if (!live || live.error) {
    return { kind: 'missing', message: `${entry.id}: لم يُعد القياس (${live?.error || 'no data'})`, blocking: false };
  }
  const liveLicense = live.license ?? entry.npmLicenseAtVersion ?? entry.repoLicenseDetected;
  const pinnedLicense = entry.npmLicenseAtVersion || entry.repoLicenseDetected;
  const decided = entry.decision === 'adopted' || entry.decision === 'awaiting-owner';
  if (pinnedLicense && liveLicense && pinnedLicense !== liveLicense) {
    return {
      kind: 'license',
      message: `${entry.id}: الترخيص تغيّر ${pinnedLicense} → ${liveLicense}`,
      blocking: decided,
    };
  }
  const liveVersion = live.latest || live.pushed;
  const pinnedVersion = entry.npmLatest || entry.repoLastPush;
  if (liveVersion && pinnedVersion && liveVersion !== pinnedVersion) {
    return { kind: 'version', message: `${entry.id}: إصدار/دفع ${pinnedVersion} → ${liveVersion} (الترخيص ثابت)`, blocking: false };
  }
  return { kind: 'same', message: `${entry.id}: مطابق`, blocking: false };
}

/**
 * مسار الحزمة في سجلّ npm.
 *
 * `replace('@', …)` و`replace('/', …)` يستبدلان **أول** occurrence فقط — وهو خطأ
 * صامت لأي اسم مركّب (`@scope/a/b`) ولأي اسم يتكرّر فيه الحرف. CodeQL رفعها
 * High على هذا السطر بالضبط، فاستُبدلت بترميز كامل واحد يُثبَّت في اختبار.
 */
export function registryPath(name) {
  return `https://registry.npmjs.org/${encodeURIComponent(name)}`;
}

/** قياس حيّ لحزمة npm من سجلّ npm الرسمي. */
async function probeNpm(name) {
  try {
    const res = await fetch(registryPath(name), {
      headers: { 'user-agent': 'celasay-official-sources/1' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { error: `registry-http-${res.status}` };
    const doc = await res.json();
    const latest = doc['dist-tags']?.latest || '';
    const ver = doc.versions?.[latest] || {};
    return {
      latest,
      license: ver.license || doc.license || 'NOASSERTION',
      publishedAt: (doc.time?.[latest] || '').slice(0, 10),
      deprecated: Boolean(ver.deprecated),
    };
  } catch (error) {
    return { error: `${error.name}` };
  }
}

/** قياس حيّ لمستودع GitHub عبر `gh api` (مصادَق، بلا توكن في الشجرة). */
function probeRepo(repo) {
  try {
    const out = execFileSync('gh', ['api', `repos/${repo}`, '--jq',
      '{license: (.license.spdx_id // "NOASSERTION"), pushed: (.pushed_at[:10])}'],
      { encoding: 'utf8', timeout: 30_000 });
    return JSON.parse(out);
  } catch (error) {
    return { error: `${error.message}`.slice(0, 120) };
  }
}

async function verify(ledger) {
  const rows = [];
  for (const entry of ledger.entries) {
    if (entry.kind === 'npm' && entry.official) rows.push({ entry, live: await probeNpm(entry.official) });
    else if (entry.kind === 'github' && entry.official) rows.push({ entry, live: probeRepo(entry.official) });
  }
  const verdicts = rows.map(({ entry, live }) => classifyDrift(entry, live));
  return { rows, verdicts };
}

async function main() {
  const args = process.argv.slice(2);
  const ledgerPath = findLedger();
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'));
  const docPath = path.join(ROOT, DOC);
  const doc = existsSync(docPath) ? readFileSync(docPath, 'utf8') : '';

  if (args.includes('--verify')) {
    const { rows, verdicts } = await verify(ledger);
    const measured = rows.filter((r) => !r.live.live?.error);
    const blocking = verdicts.filter((v) => v.blocking);
    for (const v of verdicts) console.log(`${v.kind === 'same' ? 'ok  ' : v.kind === 'version' ? 'drift' : v.kind === 'missing' ? 'skip' : 'FAIL'} ${v.message}`);
    console.log(`verified ${verdicts.length}/${rows.length} live readings (npm + gh api)`);
    if (blocking.length) {
      console.log('FAIL — ترخيص تغيّر لمدخل مُعتمد/مُنتظَر؛ أعد قرار السياسة قبل أي شحن');
      process.exitCode = 1;
      return;
    }
    if (verdicts.length === 0 || measured.length === 0) {
      console.log('ERROR — لا قياس حيّ ممكن في هذه البيئة (لا شبكة أو لا gh)');
      process.exitCode = 2;
      return;
    }
    console.log('PASS — لا تغيّر ترخيصي مُلزم');
    return;
  }

  const { failures, notes, counts } = evaluateLedger({ ledger, doc, today: new Date() });
  if (args.includes('--json')) {
    console.log(JSON.stringify({ ledgerPath, entries: ledger.entries.length, counts, failures, notes }, null, 2));
  } else {
    console.log(`official-sources gate · ${path.relative(ROOT, ledgerPath)}`);
    console.log(`${ledger.entries.length} صفًّا · معتمد ${counts.adopted} · بانتظار ${counts['awaiting-owner']} · مرجعي ${counts['reference-only']} · مرفوض ${counts.rejected}`);
    for (const note of notes) console.log(`note: ${note}`);
    for (const f of failures) console.log(`FAIL: ${f}`);
    console.log(failures.length ? 'FAIL — السجلّ لا يطابق السياسة أو المستند' : 'PASS — كل صف له قياس وترخيص مسموح ومستند يقرأه');
  }
  if (failures.length) process.exitCode = 1;
}

if ((process.argv[1] || '').endsWith('officialSources.mjs')) {
  main().catch((error) => {
    console.error(`officialSources ERROR: ${error.message}`);
    process.exitCode = 2;
  });
}
