#!/usr/bin/env node
/**
 * vercelDeploy.mjs — نشر إنتاج حتمي عبر Vercel REST API بلا CLI ولا اعتماديات.
 *
 * لماذا هذا الملف؟ تكامل Git في Vercel توقّف عن إنشاء نشرات لدفعات main
 * (`failure: Deployment rate limited — retry in 24 hours` على 2026-12-07،
 * ثم صفر statuses لأي دفعة لاحقة). Vercel لا يعيد إرسال نشر فائت تلقائياً،
 * فالفرق بين main والإنتاج يتّسع مع كل دمج. هذا المسار يطلب النشر صراحةً
 * للـSHA المدمج، ويتحقق منه بنفس عقد /api/health.
 *
 * الأمان:
 *   - التوكن من البيئة فقط؛ لا يُطبع ولا يُرسل إلى أي عنوان غير vercel.com.
 *   - المشروع محدَّد بالاسم لا بالاكتشاف.
 *   - غياب التوكن = no-op صادق (exit 0) مع سطر صريح، لا نجاح وهمي.
 *   - exit 1 عند فشل النشر، exit 2 عند عدم اكتماله داخل المهلة.
 *
 * الاستخدام:
 *   node tools/vercelDeploy.mjs --sha <commit> [--dry-run]
 */

import { appendFileSync, realpathSync } from 'node:fs';


const API = 'https://api.vercel.com';
const PROJECT = 'celasay';
const HEALTH_URL = 'https://celasay.vercel.app/api/health';
const GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;
// ميزانية الانتظار: البناء الفعلي المرصود في هذا المشروع ~2–4 دقائق،
// ونضيف هامشاً حتى حد Vercel الشائع. قابلة للتقليص في الاختبارات بالحقن.
export const DEFAULT_DEADLINE_MS = 15 * 60_000;
export const DEFAULT_POLL_MS = 15_000;

/** رأس المصادقة الوحيد المسموح — لا يتضمن التوكن في أي سجل. */
export function authHeaders(token) {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

/**
 * يبني جسم طلب إنشاء النشر: نفس المشروع، نفس الـSHA، إنتاج صريح.
 * `repoId` إلزامي في gitSource (Vercel يردّ 400 "missing gitSource.repoId"
 * بدونه)، ويُقرأ من `link.repoId` في مشروع Vercel — لا يُخمَّن ولا يُثبَّت هنا.
 * `ref` هو الفرع، و`sha` هو الالتزام المطلوب تحديثه؛ الفصل ضروري: تمرير SHA
 * في `ref` وحده يجعل Vercel يبحث عن فرع بهذا الاسم فلا يجده.
 * @param {string} sha
 * @param {string} repoId
 * @param {string} [branch]
 */
export function deployBody(sha, repoId, branch = 'main') {
  return {
    name: PROJECT,
    project: PROJECT,
    target: 'production',
    gitSource: { type: 'github', repoId, ref: branch, sha },
  };
}

/**
 * يقرأ `link.repoId` و`link.type` من استجابة مشروع Vercel، ويرفض أي رابط
 * غير GitHub. يعيد سبباً صريحاً بدل تمرير قيمة ناقصة إلى طلب النشر.
 * @param {unknown} project استجابة /v9/projects/{name}
 */
export function readProjectLink(project) {
  const link = /** @type {Record<string, any>} */ (project ?? {}).link ?? {};
  const repoId = typeof link.repoId === 'number' ? String(link.repoId) : typeof link.repoId === 'string' ? link.repoId : '';
  const type = typeof link.type === 'string' ? link.type : '';
  if (!repoId) return { ok: false, reason: 'project-without-git-link', repoId: '', type };
  if (type && type !== 'github') return { ok: false, reason: `unsupported-git-provider:${type}`, repoId, type };
  return { ok: true, reason: 'github', repoId, type };
}

/**
 * يقرأ الحالة من استجابة النشر: Vercel يعيد state + readyState + url.
 * @param {unknown} json
 * @returns {{ id: string, state: string, url: string }}
 */
export function parseDeployment(json) {
  const body = /** @type {Record<string, any>} */ (json ?? {});
  const d = body.deployment ?? body;
  return {
    id: typeof d.id === 'string' ? d.id : '',
    state: typeof d.readyState === 'string' ? d.readyState : typeof d.state === 'string' ? d.state : 'unknown',
    url: typeof d.url === 'string' ? d.url : '',
  };
}

/**
 * يحلّ المشروع بثلاث محاولات متدرجة، بلا افتراض نطاق:
 * `teamId` ← `teamSlug` (من الرابط) ← النطاق الجذري. كل محاولة: الاسم
 * المباشر ثم القائمة. عند الفشل تُعلَن الأسماء المتاحة (أسماء لا أسرار).
 * @param {{ token: string, name: string, teamId?: string, teamSlug?: string, fetchImpl: typeof fetch }} opts
 * @returns {Promise<{ ok: boolean, reason: string, projectId: string, repoId: string, teamId: string, available?: string[] }>}
 */
export async function resolveProject(opts) {
  const { token, name, fetchImpl } = opts;
  const scopes = [];
  if (opts.teamId) scopes.push({ teamId: opts.teamId, teamSlug: '' });
  if (opts.teamSlug) scopes.push({ teamId: '', teamSlug: opts.teamSlug });
  scopes.push({ teamId: '', teamSlug: '' });

  let last = { ok: false, reason: 'project-not-found', projectId: '', repoId: '', teamId: '', available: [] };
  for (const scope of scopes) {
    const q = [];
    if (scope.teamId) q.push(`teamId=${encodeURIComponent(scope.teamId)}`);
    if (scope.teamSlug) q.push(`slug=${encodeURIComponent(scope.teamSlug)}`);
    const query = q.length ? `?${q.join('&')}` : '';

    const direct = await fetchImpl(`${API}/v9/projects/${encodeURIComponent(name)}${query}`, {
      headers: authHeaders(token),
    });
    if (direct.ok) {
      const project = await direct.json().catch(() => null);
      const link = readProjectLink(project);
      const resolvedTeam =
        (project && typeof project.accountId === 'string' && project.accountId) || scope.teamId || '';
      const result = {
        ok: link.ok,
        reason: link.ok ? 'direct' : link.reason,
        projectId: (project && typeof project.id === 'string' && project.id) || '',
        repoId: link.repoId,
        teamId: resolvedTeam,
      };
      if (link.ok) return result;
      last = result;
      continue;
    }

    const listQuery = `?limit=100${query ? `&${query.slice(1)}` : ''}`;
    const listed = await fetchImpl(`${API}/v9/projects${listQuery}`, { headers: authHeaders(token) });
    if (!listed.ok) {
      last = { ok: false, reason: `project-list-http-${listed.status}`, projectId: '', repoId: '', teamId: '', available: [] };
      continue;
    }
    const body = await listed.json().catch(() => null);
    const projects = Array.isArray(body?.projects) ? body.projects : [];
    const available = projects.map((p) => String(p?.name ?? '')).filter(Boolean);
    const exact =
      projects.find((p) => p?.name === name) ?? projects.find((p) => String(p?.name ?? '').startsWith(name));
    if (!exact) {
      last = { ok: false, reason: 'project-not-found', projectId: '', repoId: '', teamId: '', available };
      continue;
    }
    const link = readProjectLink(exact);
    const result = {
      ok: link.ok,
      reason: link.ok ? 'via-list' : link.reason,
      projectId: typeof exact.id === 'string' ? exact.id : '',
      repoId: link.repoId,
      teamId: typeof exact.accountId === 'string' ? exact.accountId : scope.teamId,
      available,
    };
    if (link.ok) return result;
    last = result;
  }
  return last;
}

/**
 * الفريق الافتراضي للمستخدم المصادق — آخر محاولة قبل الحكم بالفشل.
 * بعض التوكنات لا ترى القائمة بلا `teamId` مع أنه معلن في `/v2/user`.
 * يعيد '' بصدق عند أي فشل بدل إخفاء السبب.
 * @param {{ token: string, fetchImpl: typeof fetch }} opts
 */
export async function defaultTeamId(opts) {
  const res = await opts.fetchImpl(`${API}/v2/user`, { headers: authHeaders(opts.token) });
  if (!res.ok) return '';
  const body = await res.json().catch(() => null);
  return (body && typeof body.defaultTeamId === 'string' && body.defaultTeamId) || '';
}

/**
 * تشخيص صلاحيات التوكن: أي نداء ناجح وأيها مرفوض، وما الأسماء المرئية.
 * لا يطبع التوكن ولا أي سر — رموز حالة وأسماء فقط. الهدف أن يُحدَّد هل
 * المشكلة في المصادقة أم في نطاق الفريق، بدل ثلاث محاولات تخمين.
 * @param {{ token: string, fetchImpl: typeof fetch, projectName?: string }} opts
 */
export async function diagnoseToken(opts) {
  const { token, fetchImpl } = opts;
  const name = opts.projectName ?? PROJECT;
  const probe = async (path) => {
    try {
      const res = await fetchImpl(`${API}${path}`, { headers: authHeaders(token) });
      const body = await res.json().catch(() => null);
      return { path, status: res.status, body };
    } catch (error) {
      return { path, status: 0, body: null, error: String(error).slice(0, 80) };
    }
  };

  const user = await probe('/v2/user');
  const teams = await probe('/v2/teams');
  const projects = await probe('/v9/projects?limit=100');

  const teamNames = Array.isArray(teams.body?.teams)
    ? teams.body.teams.map((t) => `${t?.slug ?? t?.name ?? '?'}`).filter(Boolean)
    : [];
  const projectNames = Array.isArray(projects.body?.projects)
    ? projects.body.projects.map((p) => String(p?.name ?? '')).filter(Boolean)
    : [];

  return {
    // أسماء ورموز فقط — قابلة للنشر في سجل عام بلا خطر.
    user: {
      status: user.status,
      username: typeof user.body?.username === 'string' ? user.body.username : '',
      defaultTeamId: typeof user.body?.defaultTeamId === 'string' ? user.body.defaultTeamId : '',
    },
    teams: { status: teams.status, names: teamNames },
    projects: { status: projects.status, names: projectNames },
    wantsProject: name,
    looksLike: projectNames.includes(name)
      ? 'project-visible-at-root'
      : // بصمة توكن مقيّد بفريق: يقرأ المستخدم والمشاريع (فارغة) ويُرفض
        // له سرد الفرق. الحل ليس صلاحية جديدة بل تمرير teamId صراحةً.
        projectNames.length === 0 && teams.status === 403 && user.status === 200
        ? 'team-scoped-token-needs-team-id'
        : projectNames.length === 0
          ? 'token-sees-no-projects'
          : 'project-name-differs',
  };
}

/**
 * مسار بديل لا يحتاج توكن: Deploy Hook أنشأه المالك في لوحة Vercel.
 * الـhook يبني أحدث التزام في الفرع المحدد — لا يستطيع استهداف SHA بعينه،
 * لذلك نتحقق من الصحة بعد البناء بدل الادّعاء المسبق.
 * @param {{ hookUrl: string, fetchImpl: typeof fetch, ref?: string, log?: (line: string) => void }} opts
 * @returns {Promise<{ ok: boolean, reason: string, status: number, jobId: string }>}
 */
export async function triggerDeployHook(opts) {
  const log = opts.log ?? (() => {});
  let parsed;
  try {
    parsed = new URL(opts.hookUrl);
  } catch {
    return { ok: false, reason: 'deploy-hook-malformed', status: 0, jobId: '' };
  }
  // لا نرسل طلباً إلى مضيف غير Vercel ولا نطبع الرابط (يحتوي سراً).
  if (!/(^|\.)vercel\.com$/.test(parsed.hostname)) {
    return { ok: false, reason: 'deploy-hook-not-vercel-host', status: 0, jobId: '' };
  }
  // المضيف وحده لا يكفي: `https://vercel.com` عارية تمرّ من الفحص أعلاه، وترد
  // صفحة HTML بحالة 200 — فكانت تُعلَن `deploy-hook-triggered` ولا تنشر شيئاً.
  // رابط الـhook الحقيقي مسارٌ تحت /v1/integrations/deploy/ (أو /v1/deploy/).
  if (!/\/v1\/(integrations\/)?deploy\//.test(parsed.pathname)) {
    return { ok: false, reason: 'deploy-hook-not-a-hook-path', status: 0, jobId: '' };
  }
  const res = await opts.fetchImpl(opts.hookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ref: opts.ref ?? 'main' }),
  }).catch((error) => {
    // لا نطبع نص الخطأ كما هو: undici يضع الرابط الكامل في رسالته، والرابط هو
    // السرّ نفسه. الاقتطاع عند 80 حرفاً كان ينجو بالمصادفة على رابط طويل،
    // ويسرّب على قصير — قِيس ذلك وأُثبت. نطبع نوع الفشل فقط.
    log(`deploy hook request failed (${errorName(error)}) — url withheld: it is the secret`);
    return null;
  });
  if (!res) return { ok: false, reason: 'deploy-hook-network', status: 0, jobId: '' };
  const body = await res.json().catch(() => null);
  const jobId = body && typeof body.job === 'object' && body.job !== null && typeof body.job.id === 'string' ? body.job.id : '';
  if (!res.ok) return { ok: false, reason: `deploy-hook-http-${res.status}`, status: res.status, jobId };
  return { ok: true, reason: 'deploy-hook-triggered', status: res.status, jobId };
}

/** اسم نوع الخطأ وحده — بلا رسالة ولا رابط، فكلاهما قد يحمل السرّ. */
function errorName(error) {
  if (error && typeof error === 'object' && 'name' in error && typeof error.name === 'string') return error.name;
  return 'unknown-error';
}

/** الحالات النهائية التي تعني «لا مزيد من الانتظار». */
export const TERMINAL_STATES = ['READY', 'ERROR', 'CANCELED'];

/**
 * منطق نقي: هل اكتمل النشر؟ يعيد قراراً صريحاً بلا شبكة.
 * @param {{ state: string }} deployment
 */
export function deploymentVerdict(deployment) {
  if (deployment.state === 'READY') return { done: true, ok: true, reason: 'ready' };
  if (deployment.state === 'ERROR') return { done: true, ok: false, reason: 'build-error' };
  if (deployment.state === 'CANCELED') return { done: true, ok: false, reason: 'canceled' };
  return { done: false, ok: false, reason: `still-${deployment.state.toLowerCase()}` };
}

/**
 * يتحقق أن الإنتاج يخدم الـSHA المطلوب — نفس الحقل الذي تفحصه بوابة
 * post-deploy-verify، فنبقى على مصدر حقيقة واحد.
 * @param {unknown} health json استجابة /api/health
 * @param {string} sha
 */
export function healthServesSha(health, sha) {
  const body = /** @type {Record<string, any>} */ (health ?? {});
  const actual = typeof body.commitSha === 'string' ? body.commitSha.toLowerCase() : '';
  if (!GIT_SHA_RE.test(sha) || !GIT_SHA_RE.test(actual)) return { ok: false, reason: 'sha-missing' };
  const want = sha.toLowerCase();
  const matches = actual.startsWith(want) || want.startsWith(actual);
  return matches ? { ok: true, reason: 'sha-match' } : { ok: false, reason: `serving-${actual.slice(0, 7)}` };
}

/**
 * يطبع أمر GitHub Actions annotation. ضروري لأن سجلات التشغيل غير قابلة
 * للقراءة من بعض البيئات، والـannotation يبقى مقروءاً عبر API.
 * @param {'warning'|'error'|'notice'} level
 * @param {string} message
 */
export function gha(level, message) {
  const oneLine = String(message).replace(/[\r\n]+/g, ' ').slice(0, 900);
  console.log(`::${level}::${oneLine}`);
}

function parseArgs(argv) {
  const args = {
    sha: '',
    dryRun: false,
    // '' لا PROJECT: قيمة افتراضية هنا تسبق VERCEL_PROJECT_ID في البيئة.
    project: '',
    deadlineMs: DEFAULT_DEADLINE_MS,
    pollMs: DEFAULT_POLL_MS,
    waitMs: 0,
    branch: 'main',
    teamId: '',
    hookUrl: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--sha') args.sha = (argv[++i] ?? '').trim();
    else if (argv[i] === '--dry-run') args.dryRun = true;
    else if (argv[i] === '--project') args.project = (argv[++i] ?? '').trim();
    else if (argv[i] === '--wait-ms') args.waitMs = Number(argv[++i] ?? 0) || 0;
    else if (argv[i] === '--branch') args.branch = (argv[++i] ?? 'main').trim();
    else if (argv[i] === '--team') args.teamId = (argv[++i] ?? '').trim();
    else if (argv[i] === '--hook') args.hookUrl = (argv[++i] ?? '').trim();
  }
  return args;
}

/**
 * ينشر عبر Deploy Hook ثم يعيد التحقق من الصحة العامة. لا يدّعي نجاحاً
 * قبل أن يخدم الإنتاج الـSHA المطلوب فعلاً.
 * @param {{ hookUrl: string, sha: string, fetchImpl: typeof fetch, log: (line: string) => void, branch: string }} opts
 * @returns {Promise<{ code: number, reason: string, id?: string }>}
 */
async function deployViaHook(opts) {
  const hook = await triggerDeployHook({ ...opts, ref: opts.branch });
  if (!hook.ok) {
    opts.log(`deploy hook failed: ${hook.reason}`);
    return { code: 1, reason: hook.reason };
  }
  opts.log(`deploy hook accepted (http ${hook.status}, job ${hook.jobId || 'unknown'})`);
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await sleep(15_000);
    const res = await opts.fetchImpl(`${HEALTH_URL}?cb=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
    if (res && res.ok) {
      const body = await res.json().catch(() => null);
      if (healthServesSha(body, opts.sha).ok) {
        opts.log(`production now serves ${opts.sha.slice(0, 7)} via deploy hook`);
        return { code: 0, reason: 'serving', id: hook.jobId || undefined };
      }
    }
  }
  opts.log('deploy hook fired but production still serves another SHA after 10 minutes');
  return { code: 2, reason: 'deploy-hook-no-sha', id: hook.jobId || undefined };
}

/**
 * النشر الفعلي. الحقن عبر deps يجعل الحلقة حتمية في الاختبارات بلا شبكة.
 * @param {{ sha: string, dryRun: boolean, project?: string, deadlineMs?: number, pollMs?: number, waitMs?: number, branch?: string, teamId?: string, hookUrl?: string }} args
 * @param {{ token?: string, fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<unknown>, now?: () => number, log?: (line: string) => void, healthUrl?: string }} [deps]
 * @returns {Promise<{ code: number, reason: string, id?: string }>}
 */
export async function runDeploy(args, deps = {}) {
  const log = deps.log ?? ((line) => console.log(line));
  const token = deps.token ?? process.env.VERCEL_TOKEN ?? '';
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const healthUrl = deps.healthUrl ?? HEALTH_URL;

  if (!GIT_SHA_RE.test(args.sha)) return { code: 1, reason: 'invalid-sha' };
  if (args.dryRun) {
    log(`dry-run: would GET ${API}/v9/projects/${args.project ?? PROJECT} then POST ${API}/v13/deployments with gitSource {type:github, repoId:<link.repoId>, ref:${args.branch ?? 'main'}, sha:${args.sha}}`);
    return { code: 0, reason: 'dry-run' };
  }
  const hookUrl = args.hookUrl || process.env.VERCEL_DEPLOY_HOOK_URL || '';
  if (!token) {
    if (hookUrl) {
      log('no token — falling back to the Vercel Deploy Hook (owner-provided, token-free)');
      return deployViaHook({ hookUrl, sha: args.sha, fetchImpl, log, sleep, branch: args.branch ?? 'main' });
    }
    log('skipped: no VERCEL_TOKEN and no VERCEL_DEPLOY_HOOK_URL (honest no-op, no deployment attempted)');
    return { code: 0, reason: 'no-token' };
  }

  // إن كان الإنتاج يخدم الـSHA أصلاً فلا نشر — لا نحرق حصة يومية على تكرار.
  // وإن مُنح --wait-ms نمنح تكامل Git فرصة التسليم أولاً قبل تجاوزه.
  const waitUntil = now() + (args.waitMs ?? 0);
  for (;;) {
    const health = await fetchImpl(`${healthUrl}?cb=${now()}`, { headers: { 'cache-control': 'no-cache' } })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const serving = healthServesSha(health, args.sha);
    if (serving.ok) {
      log(`production already serves ${args.sha.slice(0, 7)} — no deployment needed`);
      return { code: 0, reason: 'already-serving' };
    }
    if (now() >= waitUntil) break;
    await sleep(Math.min(args.pollMs ?? DEFAULT_POLL_MS, Math.max(0, waitUntil - now())));
  }

  // repoId إلزامي: يُقرأ من المشروع نفسه، لا من ثابت في الشيفرة. والاسم وحده
  // لا يكفي — قد يكون المشروع في نطاق فريق لا يُحلّ بالاسم المجرد.
  // قد يكون الاسم أو معرّف prj_… — وكلاهما صالح في مسار Vercel.
  const projectName = args.project || process.env.VERCEL_PROJECT_ID || PROJECT;
  // parseArgs يعيد '' لا undefined؛ الفارغ يجب أن يسقط على البيئة.
  // VERCEL_TEAM_ID قد يحمل team_… أو الـslug؛ كلاهما مقبول.
  const rawTeam = args.teamId || process.env.VERCEL_TEAM_ID || '';
  const isTeamId = rawTeam.startsWith('team_');
  const teamId = isTeamId ? rawTeam : '';
  const teamSlug = isTeamId || !rawTeam ? '' : rawTeam;
  log(rawTeam ? `team scope: ${rawTeam}` : 'team scope: none (root scope)');
  let target = await resolveProject({ token, name: projectName, teamId, teamSlug, fetchImpl });
  if (!target.ok && !rawTeam) {
    // محاولة أخيرة: الفريق الافتراضي للمستخدم المصادق.
    const fallbackTeam = await defaultTeamId({ token, fetchImpl });
    if (fallbackTeam) {
      log(`retrying project resolution within default team ${fallbackTeam}`);
      target = await resolveProject({ token, name: projectName, teamId: fallbackTeam, fetchImpl });
    }
  }
  if (!target.ok) {
    const names = (target.available ?? []).join(',') || 'none';
    const hint =
      names === 'none'
        ? 'no projects visible in default scope — if the token is team-scoped, pass VERCEL_TEAM_ID (team_…)'
        : 'project name not visible to this token scope';
    log(`project resolution failed: ${target.reason} (available: ${names}) — ${hint}`);
    const diagnosis = await diagnoseToken({ token, fetchImpl, projectName });
    const compact = JSON.stringify(diagnosis);
    log(`token diagnosis: ${compact}`);
    // الـannotation هو القناة الوحيدة المقروءة خارج سجل التشغيل.
    gha('error', `token diagnosis: ${compact}`);
    if (hookUrl) {
      log('token cannot reach the project — falling back to the Deploy Hook');
      const hook = await deployViaHook({ hookUrl, sha: args.sha, fetchImpl, log, sleep, branch: args.branch ?? 'main' });
      // نُعيد نتيجة الـhook كما هي في الحالات الثلاث، لا نطويها.
      // cause يبقى في السجل: «لماذا جرّبنا الـhook» معلومة تشخيصية، لكن
      // السبب المُعلَن يجب أن يكون آخر ما حدث فعلًا. قبل هذا كان code 2
      // (hook طُلب لكن الإنتاج لم يخدم الـSHA) وcode 1 (hook رُفض) يُستبدلان
      // بـproject-not-found — فيبدو أن السرّ الجديد لا يعمل وهو يعمل، ويضيع
      // سبب الفشل الحقيقي.
      if (hook.code === 0) return hook;
      return { ...hook, cause: target.reason === 'project-not-found' ? `project-not-found:[${names}]` : target.reason };
    }
    return {
      code: 1,
      reason: target.reason === 'project-not-found' ? `project-not-found:[${names}]` : target.reason,
    };
  }
  log(`project resolved (${target.reason}) id=${target.projectId || 'n/a'} team=${target.teamId || 'n/a'}`);

  const teamQuery = target.teamId ? `&teamId=${encodeURIComponent(target.teamId)}` : '';
  const created = await fetchImpl(`${API}/v13/deployments?forceNew=1${teamQuery}`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      ...deployBody(args.sha, target.repoId, args.branch ?? 'main'),
      project: target.projectId || projectName,
    }),
  });
  if (!created.ok) {
    const text = (await created.text().catch(() => '')).slice(0, 300);
    log(`deploy request failed: HTTP ${created.status} ${text}`);
    return { code: 1, reason: `http-${created.status}` };
  }
  let deployment = parseDeployment(await created.json());
  if (!deployment.id) return { code: 1, reason: 'no-deployment-id' };
  log(`deployment ${deployment.id} created · state=${deployment.state}`);

  const deadline = now() + (args.deadlineMs ?? DEFAULT_DEADLINE_MS);
  const pollMs = args.pollMs ?? DEFAULT_POLL_MS;
  while (now() < deadline) {
    const verdict = deploymentVerdict(deployment);
    if (verdict.done) {
      if (!verdict.ok) {
        log(`deployment ${deployment.id} ended ${deployment.state}: ${verdict.reason}`);
        return { code: 1, reason: verdict.reason, id: deployment.id };
      }
      const health = await fetchImpl(`${healthUrl}?cb=${now()}`, { headers: { 'cache-control': 'no-cache' } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      const serving = healthServesSha(health, args.sha);
      if (serving.ok) {
        log(`deployment ${deployment.id} READY and production serves ${args.sha.slice(0, 7)}`);
        return { code: 0, reason: 'serving', id: deployment.id };
      }
      log(`deployment ${deployment.id} READY but production ${serving.reason}`);
      return { code: 2, reason: serving.reason, id: deployment.id };
    }
    await sleep(pollMs);
    const polled = await fetchImpl(`${API}/v13/deployments/${deployment.id}`, { headers: authHeaders(token) })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (polled) deployment = parseDeployment(polled);
  }
  log(`deployment ${deployment.id} did not finish within ${args.deadlineMs ?? DEFAULT_DEADLINE_MS} ms`);
  return { code: 2, reason: 'deadline', id: deployment.id };
}

/**
 * يصدّر نتيجة النشر إلى $GITHUB_OUTPUT ليتخذ الـworkflow قراراً صريحاً بدل
 * تأويل رموز الخروج. `deployed=true` فقط حين خدم الإنتاج الـSHA فعلاً.
 * @param {{ code: number, reason: string, id?: string }} result
 * @param {string} path
 */
export function writeGithubOutput(result, path) {
  if (!path) return;
  const deployed = result.code === 0 && (result.reason === 'serving' || result.reason === 'already-serving');
  const lines = [`reason=${result.reason}`, `deployed=${deployed ? 'true' : 'false'}`];
  if (result.id) lines.push(`deployment_id=${result.id}`);
  appendFileSync(path, `${lines.join('\n')}\n`);
}

const invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename);
if (invokedDirectly) {
  runDeploy(parseArgs(process.argv.slice(2))).then((r) => {
    writeGithubOutput(r, process.env.GITHUB_OUTPUT ?? '');
    process.exit(r.code);
  });
}
