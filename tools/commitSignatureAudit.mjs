#!/usr/bin/env node
/**
 * commitSignatureAudit.mjs — يقيس توقيع الالتزامات من **كائن الالتزام نفسه**،
 * لا من نيّة المطوّر ولا من إعداد محلي.
 *
 * لماذا هذا الملف موجود (2026-12-26):
 * تقرير حوكمة الـPR (`docs/PR-GOVERNANCE-VERIFICATION-2026-12-26-AR.md`) طلب
 * «جميع الالتزامات موقّعة تشفيريًا»، والقياس اليدوي أظهر أن دمجات GitHub موقّعة
 * (verified) بينما التزامات العمل غير موقّعة. البند كان يُقاس بالعين: `git log
 * --format=%G?` يسقط في sandbox بلا `gpg` (`error: cannot run gpg`). فالقياس
 * الحتمي هو قراءة ترويسة الكائن: التوقيع محفوظ **داخل** كائن الالتزام في سطر
 * `gpgsig` (PGP) أو `gpgsig-sha256`، ولا يحتاج ثنائية `gpg` ولا شبكة.
 *
 * ما يُثبته: وجود توقيع في الكائن + نوعه (PGP / SSH) + كونه دمجًا أم لا.
 * ما لا يُثبته: أن التوقيع **صالح** (التحقق يحتاج مفتاح الموقّع) ولا أن GitHub
 * يعتبره `verified` (يحتاج `gh api commits/{sha}`). الحدّ معلن لا مخفي: العدد
 * هنا يقول «موقّع/غير موقّع»، والصلاحية تُقرأ من GitHub عند توفر الصلاحية.
 *
 * السلوك الافتراضي **تقريري** (exit 0) عمدًا: تفعيله كبوابة مُسقِطة قبل توفير
 * مفتاح توقيع موثّق على الحساب يجعل كل دفع آلي أحمر بلا إصلاح ممكن. البوابة
 * تُفعّل بـ`--enforce` بعد إثبات أن الدفعات تُوقَّع فعلًا.
 *
 * الاستخدام:
 *   node tools/commitSignatureAudit.mjs                 # آخر 20 التزامًا على HEAD
 *   node tools/commitSignatureAudit.mjs --ref origin/main --max 50
 *   node tools/commitSignatureAudit.mjs --json          # مخرج للآلات
 *   node tools/commitSignatureAudit.mjs --enforce       # exit 1 عند أي غير موقّع
 */

import { execFileSync } from 'node:child_process';

/** ترويسات التوقيع المحتملة في كائن الالتزام (git يكتب التوقيع في الأولى). */
export const SIGNATURE_HEADERS = ['gpgsig', 'gpgsig-sha256'];

/** بادئات أجسام التوقيع المعروفة → نوع التوقيع. */
export const SIGNATURE_KINDS = [
  { prefix: '-----BEGIN PGP SIGNATURE-----', kind: 'pgp' },
  { prefix: '-----BEGIN SSH SIGNATURE-----', kind: 'ssh' },
  { prefix: '-----BEGIN SIGNED MESSAGE-----', kind: 'pgp-inline' },
];

/**
 * يفصل كائن الالتزام إلى ترويسات (بما فيها استمراراتها) ورسالة.
 * قاعدة git: كل سطر ترويسة مستمرة يبدأ بمسافة واحدة، والترويسات تنتهي بأول
 * سطر فارغ. لهذا نستمر في قراءة أسطر التوقيع (وهي متعددة) ضمن الترويسة نفسها.
 * @param {string} raw
 */
export function splitCommitObject(raw) {
  const text = String(raw ?? '');
  const lines = text.split('\n');
  const headers = [];
  let i = 0;
  for (; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '') break;
    if (line.startsWith(' ') && headers.length) {
      headers[headers.length - 1].continuation.push(line.slice(1));
      continue;
    }
    const space = line.indexOf(' ');
    const key = space === -1 ? line : line.slice(0, space);
    const value = space === -1 ? '' : line.slice(space + 1);
    headers.push({ key, value, continuation: [] });
  }
  return { headers, message: lines.slice(i + 1).join('\n') };
}

/**
 * يقرأ كائن التزام ويعيد وصفًا حتميًا لحالة توقيعه.
 * @param {string} raw
 */
export function inspectCommitObject(raw) {
  const { headers, message } = splitCommitObject(raw);
  const parents = headers.filter((h) => h.key === 'parent').map((h) => h.value);
  const author = headers.find((h) => h.key === 'author')?.value ?? '';
  const committer = headers.find((h) => h.key === 'committer')?.value ?? '';

  const signatureHeader = headers.find((h) => SIGNATURE_HEADERS.includes(h.key));
  const firstLine = signatureHeader ? signatureHeader.value : '';
  const kind = signatureHeader
    ? (SIGNATURE_KINDS.find((s) => firstLine.startsWith(s.prefix))?.kind ?? 'unknown')
    : null;

  return {
    // الترويسة موجودة لكن بجسم غير معروف تُعامل «موقّعة بنوع غير معروف»، لا
    // «غير موقّعة»: الحقيقة هي أن توقيعًا مكتوب، وتصنيفه مسألة أخرى.
    signed: Boolean(signatureHeader),
    signatureKind: kind,
    signatureHeader: signatureHeader ? signatureHeader.key : null,
    isMerge: parents.length > 1,
    parentCount: parents.length,
    author: parseIdentity(author),
    committer: parseIdentity(committer),
    subject: message.split('\n')[0] ?? '',
  };
}

/** `Name <email> 1700000000 +0000` → { name, email, timestamp } — بلا throw. */
export function parseIdentity(value) {
  const text = String(value ?? '');
  const match = text.match(/^(.*?)\s*<([^>]*)>\s*(-?\d+)?/);
  if (!match) return { name: text.trim(), email: '', timestamp: null };
  return {
    name: (match[1] ?? '').trim(),
    email: match[2] ?? '',
    timestamp: match[3] ? Number(match[3]) : null,
  };
}

/**
 * ملخّص قابل للاختبار: يُعزل الدمج عن التزام العمل لأن الدمج الذي يكتبه GitHub
 * يُوقَّع تلقائيًا (web-flow) — فعدّه مع التزامات العمل يخفي الفجوة الحقيقية.
 * @param {{sha: string, signed: boolean, isMerge: boolean, signatureKind: string|null, subject: string}[]} commits
 */
export function summarizeCommits(commits) {
  const list = Array.isArray(commits) ? commits : [];
  const work = list.filter((c) => !c.isMerge);
  const merges = list.filter((c) => c.isMerge);
  const unsignedWork = work.filter((c) => !c.signed);
  return {
    total: list.length,
    merges: merges.length,
    mergesSigned: merges.filter((c) => c.signed).length,
    work: work.length,
    workSigned: work.length - unsignedWork.length,
    unsignedWork: unsignedWork.length,
    unsignedShas: unsignedWork.map((c) => c.sha),
    kinds: list.reduce((acc, c) => {
      const key = c.signed ? (c.signatureKind ?? 'unknown') : 'none';
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, /** @type {Record<string, number>} */ ({})),
  };
}

/**
 * كود الخروج: تقريري افتراضيًا، ومُسقِط بـ`--enforce` عند أي التزام عمل غير موقّع.
 * الدمجات لا تُسقط أبدًا: توقيعها يكتبه GitHub لا الإنسان، وإسقاطها يعاقب
 * المستخدم على شيء لا يملكه.
 */
export function exitCodeFor(summary, { enforce = false } = {}) {
  if (!enforce) return 0;
  return summary.unsignedWork > 0 ? 1 : 0;
}

/** الوصف النصّي — عربي، ويطبع الأرقام لا الأحكام. */
export function formatReport(summary, { ref = 'HEAD', enforce = false } = {}) {
  const lines = [
    `commit-signature audit — ${ref}`,
    `  total=${summary.total} · merges=${summary.merges} (signed=${summary.mergesSigned})`,
    `  work=${summary.work} (signed=${summary.workSigned}) · unsigned-work=${summary.unsignedWork}`,
    `  kinds=${Object.entries(summary.kinds).map(([k, v]) => `${k}:${v}`).join(' ') || 'none'}`,
    `  mode=${enforce ? 'enforce' : 'report-only'}`,
  ];
  if (summary.unsignedShas.length) {
    lines.push('  unsigned work commits:');
    for (const sha of summary.unsignedShas.slice(0, 20)) lines.push(`    - ${sha.slice(0, 12)}`);
    if (summary.unsignedShas.length > 20) lines.push(`    … +${summary.unsignedShas.length - 20}`);
    lines.push('  fix: git config user.signingkey <KEY> && git config commit.gpgsign true');
  }
  lines.push('  note: هذا الفحص يثبت وجود التوقيع في الكائن؛ الصلاحية تُقرأ من GitHub (commits/{sha}.verification)');
  return lines.join('\n');
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}

/** يقرأ الالتزامات من المستودع ويحوّلها إلى سجلات الملخّص. */
export function collectCommits({ ref = 'HEAD', max = 20 } = {}) {
  const shas = git(['rev-list', `--max-count=${max}`, ref]).trim().split('\n').filter(Boolean);
  return shas.map((sha) => {
    const info = inspectCommitObject(git(['cat-file', 'commit', sha]));
    return { sha, ...info };
  });
}

function parseArgs(argv) {
  const out = { ref: 'HEAD', max: 20, json: false, enforce: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') out.json = true;
    else if (arg === '--enforce') out.enforce = true;
    else if (arg === '--ref') out.ref = argv[(i += 1)];
    else if (arg === '--max') out.max = Number(argv[(i += 1)]);
    else if (arg === '--help' || arg === '-h') out.help = true;
  }
  return out;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log('usage: node tools/commitSignatureAudit.mjs [--ref <rev>] [--max N] [--json] [--enforce]');
    return 0;
  }
  let commits;
  try {
    commits = collectCommits({ ref: args.ref, max: args.max });
  } catch (error) {
    console.error(`commit-signature audit failed: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const summary = summarizeCommits(commits);
  if (args.json) {
    console.log(JSON.stringify({ ref: args.ref, enforce: args.enforce, ...summary }, null, 2));
  } else {
    console.log(formatReport(summary, { ref: args.ref, enforce: args.enforce }));
  }
  return exitCodeFor(summary, { enforce: args.enforce });
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('commitSignatureAudit.mjs');
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
