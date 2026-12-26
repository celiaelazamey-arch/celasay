#!/usr/bin/env node
/**
 * mergeReadiness.mjs — لماذا هذا الطلب لا يُدمج؟ جواب بأمر، لا بنقاش.
 *
 * السبب: `docs/REVIEWER-IDENTITY-AR.md` يبني قرارًا على سؤال واحد: «ما الذي
 * ينقص بالضبط حتى يُدمج الطلب بلا `--admin`؟» والجواب كان يُكتب بالنثر كل مرة،
 * فيتكرر الخطأ نفسه: نُنسَب الالتزامات ونظن أن الباب انفتح. القياس قال غير ذلك.
 *
 * ما يقرأه (كله قراءة فقط عبر `gh`، بلا أي كتابة):
 *   1. الطلب المفتوح للفرع الحالي، ومَن مؤلّفه، ومَن المستخدم الحالي؛
 *   2. نسبة التزامات الطلب إلى حسابات GitHub (غير المنسوب = عائق)؛
 *   3. المراجعات: كم موافقة، وكم منها من هوية غير المؤلّف (الموافقة الذاتية ممتنعة)؛
 *   4. فحوص CI: كم ناجح، وكم معلّق، وكم فاشل؛
 *   5. `mergeStateStatus` كما يراه GitHub.
 *
 * الحكم دالة نقية (`diagnose`) تُختبَر بلا شبكة، والنصّ العربي يذكر الأمر التالي
 * بالحرف — لأن «مسدود» بلا خطوة تالية ليست معلومة.
 *
 * Usage:
 *   node tools/mergeReadiness.mjs            # الطلب المفتوح للفرع الحالي
 *   node tools/mergeReadiness.mjs --pr 310
 *   node tools/mergeReadiness.mjs --json
 *
 * Exit: 0 جاهز · 1 مسدود · 2 تعذّرت القراءة (لا حكم بلا بيانات).
 */

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const run = (args) => {
  const result = spawnSync(args[0], args.slice(1), {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
};

const json = (args) => {
  const raw = run(args);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * حكم نقي على بيانات جاهزة. كل فرع هنا مقيس بحدث واحد، لا برأي.
 * @param {{author?:string, viewer?:string, commits:Array<{login:string|null}>,
 *          reviews:Array<{login:string,state:string}>,
 *          checks?:{passed:number,pending:number,failed:number},
 *          mergeStateStatus?:string}} input
 */
export function diagnose(input) {
  const {
    author = '',
    viewer = '',
    commits = [],
    reviews = [],
    checks = { passed: 0, pending: 0, failed: 0 },
    mergeStateStatus = 'UNKNOWN',
  } = input ?? {};

  const unattributed = commits.filter((commit) => !commit.login).length;
  const approvals = reviews.filter((review) => review.state === 'APPROVED');
  const foreignApprovals = approvals.filter((review) => review.login && review.login !== author);
  const selfApprovalImpossible = Boolean(author) && author === viewer;

  const reasons = [];
  if (unattributed > 0) reasons.push(`${unattributed} التزامًا بلا حساب GitHub منسوب`);
  if (checks.failed > 0) reasons.push(`${checks.failed} فحصًا فاشلًا`);
  if (checks.pending > 0) reasons.push(`${checks.pending} فحصًا معلّقًا`);
  if (foreignApprovals.length === 0) reasons.push('لا موافقة من هوية غير مؤلّف الطلب');

  let verdict = 'ready';
  let nextAction = 'gh pr merge <n> --merge';

  if (unattributed > 0) {
    verdict = 'blocked:attribution';
    nextAction = 'أعِد نسبة الالتزامات إلى هوية مرتبطة (انظر docs/REVIEWER-IDENTITY-AR.md §2)';
  } else if (checks.failed > 0) {
    verdict = 'blocked:checks-failed';
    nextAction = 'أصلح الفحص الفاشل، ثم أعد التشغيل — لا تجاوز على فحص أمني';
  } else if (checks.pending > 0) {
    verdict = 'blocked:checks-pending';
    nextAction = 'انتظر انتهاء الفحوص؛ لا حكم أثناء الجري';
  } else if (foreignApprovals.length === 0) {
    verdict = selfApprovalImpossible ? 'blocked:approval-self' : 'blocked:approval';
    nextAction = selfApprovalImpossible
      ? 'موافقة هوية ثانية (لا يمكنك الموافقة على طلبك): gh pr review <n> --approve بهوية أخرى، أو --admin مسجَّل'
      : 'اطلب موافقة مراجع لديه صلاحية الكتابة';
  } else if (mergeStateStatus === 'CLEAN') {
    verdict = 'ready';
  }

  return {
    verdict,
    reasons,
    nextAction,
    facts: {
      author,
      viewer,
      commits: commits.length,
      unattributed,
      approvals: approvals.length,
      foreignApprovals: foreignApprovals.length,
      selfApprovalImpossible,
      checks,
      mergeStateStatus,
    },
  };
}

/** نصّ عربي مقروء لحكم `diagnose`. */
export function renderReport(result, prNumber) {
  const head = prNumber ? `الطلب #${prNumber}` : 'الطلب الحالي';
  const { facts } = result;
  const lines = [
    `${head} · الحكم: ${result.verdict}`,
    `الالتزامات: ${facts.commits} · غير منسوبة: ${facts.unattributed}` +
      ` · الموافقات: ${facts.approvals} (من غير المؤلّف: ${facts.foreignApprovals})`,
    `الفحوص: ${facts.checks.passed} ناجح · ${facts.checks.pending} معلّق · ${facts.checks.failed} فاشل` +
      ` · mergeStateStatus: ${facts.mergeStateStatus}`,
  ];
  if (facts.selfApprovalImpossible) {
    lines.push('الموافقة الذاتية ممتنعة: الحساب الحالي هو مؤلّف الطلب.');
  }
  if (result.reasons.length) lines.push(`العوائق: ${result.reasons.join(' · ')}`);
  lines.push(`الخطوة التالية: ${result.nextAction}`);
  return lines.join('\n');
}

const PASS_STATES = ['SUCCESS', 'PASS', 'SKIPPED', 'NEUTRAL'];
const FAIL_STATES = ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'];

/**
 * آخر محاولة لكل فحص، مفصولة عن تكرارها.
 *
 * GitHub يعيد في `statusCheckRollup` كل محاولة لكل فحص: إعادة تشغيل واحدة تعني
 * سطرين لـ`verify (24)` — أحدهما فاشل قديم. العدّ الخام كان يقول «3 فاشلة» بينما
 * أحدث ما جرى هو فحص جارٍ. فالحكم يُبنى على الأحدث لكل اسم، لا على تاريخ الجلسة.
 */
export function latestPerName(rollup) {
  const byName = new Map();
  for (const item of rollup ?? []) {
    const name = String(item?.name ?? item?.context ?? '(بلا اسم)');
    const stamp = String(item?.completedAt ?? item?.startedAt ?? '');
    const previous = byName.get(name);
    if (!previous || stamp >= previous.stamp) byName.set(name, { name, item, stamp });
  }
  return [...byName.values()].map((entry) => entry.item);
}

/** تصنيف الفحوص إلى ثلاثة عدّادات لا تختلط. */
export function classifyChecks(rollup) {
  const counts = { passed: 0, pending: 0, failed: 0 };
  for (const item of latestPerName(rollup)) {
    const state = String(item?.conclusion || item?.state || '').toUpperCase();
    if (PASS_STATES.includes(state)) counts.passed += 1;
    else if (FAIL_STATES.includes(state)) counts.failed += 1;
    else counts.pending += 1;
  }
  return counts;
}

function readRollup(prNumber) {
  const view = json([
    'gh',
    'pr',
    'view',
    String(prNumber),
    '--json',
    'statusCheckRollup,mergeStateStatus,author',
  ]);
  const checks = classifyChecks(view?.statusCheckRollup ?? []);
  return { checks, mergeStateStatus: view?.mergeStateStatus ?? 'UNKNOWN', author: view?.author?.login ?? '' };
}

export function main(argv = process.argv.slice(2)) {
  const prFlag = argv.indexOf('--pr');
  let prNumber = prFlag >= 0 ? Number(argv[prFlag + 1]) : 0;

  if (!prNumber) {
    const branch = (run(['git', 'rev-parse', '--abbrev-ref', 'HEAD']) ?? '').trim();
    const listed = json(['gh', 'pr', 'list', '--head', branch, '--state', 'open', '--json', 'number']);
    if (!Array.isArray(listed)) {
      console.error('mergeReadiness: تعذّرت قراءة الطلبات عبر gh — لا حكم بلا بيانات.');
      return 2;
    }
    if (!listed.length) {
      console.error(`mergeReadiness: لا طلب مفتوح للفرع \`${branch}\` — لا شيء يُقاس.`);
      return 2;
    }
    prNumber = Number(listed[0].number);
  }

  const repo = (run(['gh', 'repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']) ?? '').trim();
  // `--jq '.login'` يُخرج اسمًا خامًا لا JSON — تمريره إلى JSON.parse يُرجع null
  // فيهبط `viewer` إلى سلسلة فارغة، فيختفي تمييز «الموافقة الذاتية ممتنعة»
  // (قياس 2026-12-26: الحكم قال blocked:approval بينما المستخدم هو المؤلّف).
  const viewer = (run(['gh', 'api', 'user', '--jq', '.login']) ?? '').trim();
  const commits = json([
    'gh', 'api', `repos/${repo}/pulls/${prNumber}/commits`,
    '--jq', '[.[] | {login: (.author.login // null)}]',
  ]);
  const reviews = json([
    'gh', 'api', `repos/${repo}/pulls/${prNumber}/reviews`,
    '--jq', '[.[] | {login: .user.login, state: .state}]',
  ]);
  if (!Array.isArray(commits) || !Array.isArray(reviews)) {
    console.error('mergeReadiness: تعذّرت قراءة الالتزامات أو المراجعات — لا حكم بلا بيانات.');
    return 2;
  }

  const { checks, mergeStateStatus, author } = readRollup(prNumber);
  const result = diagnose({
    author: author || viewer,
    viewer,
    commits,
    reviews,
    checks,
    mergeStateStatus,
  });

  if (argv.includes('--json')) console.log(JSON.stringify({ pr: prNumber, ...result }, null, 2));
  else console.log(renderReport(result, prNumber));

  return result.verdict === 'ready' ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main());
}
