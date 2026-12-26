#!/usr/bin/env node
/**
 * openPr.mjs — آخر ميل في الأنبوب: يفتح الطلب، ولا يدمجه.
 *
 * Why this exists: `tools/auto_ship.py` already covers verify → commit → push.
 * The one step still carried by hand every time is opening the pull request.
 * This tool does exactly that step and nothing else.
 *
 * Boundaries (deliberate, not TODOs):
 *   - never merges, never approves, never pushes, never force-pushes, never
 *     passes `--admin`; the merge stays a human act per
 *     `docs/LAZY-MILLIONAIRE-EXECUTION-PLAN-AR.md` §6 («لا دمج تلقائي بلا إنسان»);
 *   - never edits the body of an existing pull request — it prints the URL and
 *     stops, so a rerun cannot quietly rewrite a reviewed description;
 *   - refuses `main`, a detached HEAD, or an empty diff against the base.
 *
 * The body it builds claims no gate result. Evidence belongs in the commit
 * bodies and in CI checks; a generated body may not assert what it did not run.
 *
 * Usage:
 *   node tools/openPr.mjs --dry-run     # print the body, create nothing
 *   node tools/openPr.mjs               # create, or print the existing PR
 *   node tools/openPr.mjs --base main
 *
 * Exit: 0 created or already open · 2 `gh` missing/unauthenticated ·
 *       3 wrong branch or empty diff · 4 `gh pr create` failed.
 */

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const MAX_FILES_SHOWN = 25;
export const MAX_TITLE = 120;

/**
 * أول طلب **مفتوح** من مخرجات `gh pr list --state open`، أو null.
 * دالة نقية: تُختبَر بلا `gh` ولا شبكة، وهي الحدّ الذي انزلق فيه الإصدار الأول
 * فعدّ طلبًا مدمجًا «قائمًا».
 */
export function pickOpenPr(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const open = parsed.find((item) => item && typeof item.url === 'string' && item.url.length > 0);
  return open ? { number: Number(open.number), url: open.url } : null;
}

/** Git/`gh` call that returns stdout, or null when the command failed. */
function capture(args) {
  const run = spawnSync(args[0], args.slice(1), { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (run.error || run.status !== 0) return null;
  return run.stdout;
}

/** Title = first line of the given subject, trimmed and capped. */
export function prTitle(subject) {
  const line = String(subject ?? '').split('\n')[0].trim();
  if (line.length <= MAX_TITLE) return line;
  return `${line.slice(0, MAX_TITLE - 1)}…`;
}

/**
 * Pure body builder.
 * @param {{branch:string, base:string, commits:Array<{sha:string,subject:string}>,
 *          files:string[], diffstat?:string}} input
 */
export function buildBody({ branch, base, commits, files, diffstat }) {
  const subject = commits.length ? commits[commits.length - 1].subject : '(بلا عنوان)';
  const shown = files.slice(0, MAX_FILES_SHOWN);
  const hidden = files.length - shown.length;

  const lines = [
    '## ما هذا',
    '',
    subject,
    '',
    `${commits.length} التزامًا على \`${branch}\` مقابل \`${base}\` · ${files.length} ملفًا.`,
    '',
    '## الملفات',
    '',
    ...shown.map((file) => `- \`${file}\``),
    ...(hidden > 0 ? [`- … و${hidden} ملفًا أخرى (انظر \`git diff --stat ${base}...${branch}\`)`] : []),
    '',
    '## الأدلة',
    '',
    'الأدلة في جسم الالتزامات أدناه وفي فحوص CI على هذا الطلب. **لا يدّعي هذا الجسم تشغيل بوابة** —',
    'جسم مولَّد لا يجوز أن يشهد بما لم يُشغّله.',
    '',
    ...commits.map((commit) => `- \`${commit.sha}\` ${commit.subject}`),
    '',
    '## الأثر على النشر',
    '',
    'لم يُقيَّم آليًا. إن كان التغيير سلوكيًا، اكتب أثره ومفتاح الرجوع هنا قبل الدمج.',
    '',
    '## البوابة',
    '',
    '- [ ] `npm run ship` أخضر',
    '- [ ] الأدلة في جسم الالتزام',
    '- [ ] `docs/PR-CHECKLIST.md` روجع',
  ];

  if (diffstat) {
    lines.push('', '```', diffstat.trim(), '```');
  }

  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2)) {
  const baseFlag = argv.indexOf('--base');
  const base = baseFlag >= 0 ? argv[baseFlag + 1] : 'main';
  const dryRun = argv.includes('--dry-run');

  const branch = (capture(['git', 'rev-parse', '--abbrev-ref', 'HEAD']) ?? '').trim();
  // A local `main` ref goes stale the moment someone merges on the remote, and a
  // stale base silently inflates the diff with commits that are already shipped
  // (measured 2026-12-26: `main...HEAD` listed 5 commits while 3 were merged).
  // The PR target stays `base`; the range prefers the remote-tracking ref.
  const baseRef = capture(['git', 'rev-parse', '--verify', '--quiet', `origin/${base}`])
    ? `origin/${base}`
    : base;
  if (!branch || branch === 'HEAD') {
    console.error('openPr: HEAD منفصل (detached) — لا فرع لنسب الطلب إليه.');
    return 3;
  }
  if (branch === base) {
    console.error(`openPr: الفرع الحالي هو \`${base}\` نفسه — لا طلب منه.`);
    return 3;
  }

  const range = `${baseRef}...${branch}`;
  const names = capture(['git', 'diff', '--name-only', range]);
  if (names === null) {
    console.error(`openPr: تعذّر حساب الفرق \`${range}\` — هل \`${baseRef}\` موجود؟`);
    return 3;
  }
  const files = names.split('\n').map((line) => line.trim()).filter(Boolean);
  if (files.length === 0) {
    console.error(`openPr: لا فرق بين \`${branch}\` و\`${baseRef}\` — لا شيء لفتح طلب به.`);
    return 3;
  }

  const log = capture(['git', 'log', '--format=%h%x09%s', range]) ?? '';
  const commits = log
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((parts) => parts.length === 2)
    .map(([sha, subject]) => ({ sha, subject: subject.trim() }));
  if (!commits.length) {
    console.error('openPr: لا التزامات في النطاق.');
    return 3;
  }

  const body = buildBody({
    branch,
    base,
    commits,
    files,
    diffstat: capture(['git', 'diff', '--stat', range]) ?? '',
  });
  const title = prTitle(commits[commits.length - 1].subject);

  if (dryRun) {
    console.log(`# ${title}\n`);
    console.log(body);
    return 0;
  }

  // `gh pr view <branch>` returns the most recent pull request for the branch even
  // when it is already MERGED, so the first version of this tool printed a merged
  // PR and refused to open the next one (measured 2026-12-26, right after #309
  // merged). Only an OPEN request counts as «already there».
  const listed = capture(['gh', 'pr', 'list', '--head', branch, '--state', 'open', '--json', 'number,url']);
  if (listed === null) {
    if (capture(['gh', '--version']) === null) {
      console.error('openPr: gh غير مثبّت أو غير مصادَق — لا طلب يُفتح.');
      return 2;
    }
  } else {
    const open = pickOpenPr(listed);
    if (open) {
      console.log(`openPr: الطلب مفتوح بالفعل — ${open.url}`);
      return 0;
    }
  }

  const created = spawnSync(
    'gh',
    ['pr', 'create', '--base', base, '--head', branch, '--title', title, '--body-file', '-'],
    { input: body, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  );

  if (created.error || created.status !== 0) {
    console.error('openPr: فشل `gh pr create`.');
    if (created.stderr) console.error(String(created.stderr).trim().slice(0, 800));
    return 4;
  }

  console.log(String(created.stdout).trim());
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main());
}
