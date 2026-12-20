import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_REPO } from '@/data/arenaData';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import { DEFAULT_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';
import {
  DEPLOY_ENV,
  isDeployHalted,
  issueConsent,
  verifyAndConsume,
} from '@/lib/deployConsent';

// GitHub numeric repository id of celiaelazamey-arch/celasay (used for the
// Vercel deploy API gitSource and duplicate-project detection). Update if the
// repository is moved/renamed.
const GITHUB_REPO_ID = 1482187308;
const DEFAULT_PROJECT_NAME = 'celasay';
const VERCEL_API_ORIGIN = 'https://api.vercel.com';
const UPSTREAM_TIMEOUT_MS = 8000;

// Strict allowlist for Vercel team IDs (`team_...`), team slugs, and project IDs/names.
const SCOPE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

function isAdminUser(userId: string): boolean {
  const raw = (process.env.ADMIN_USER_IDS || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId);
}

/**
 * Builds a Vercel REST API URL pinned to `https://api.vercel.com` with optional
 * team scoping (`teamId` for `team_...` identifiers, `slug` for URL slugs).
 */
function buildVercelApiUrl(
  path: string,
  params: Record<string, string | number | undefined>,
  teamScope: string
): string {
  const url = new URL(path, VERCEL_API_ORIGIN);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
  if (teamScope) {
    if (teamScope.startsWith('team_')) {
      url.searchParams.set('teamId', teamScope);
    } else {
      url.searchParams.set('slug', teamScope);
    }
  }
  return url.toString();
}

function readGitRepoId(project: Record<string, unknown>): number | null {
  const link = project.link;
  if (!link || typeof link !== 'object') return null;
  const raw = (link as Record<string, unknown>).repoId;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return Number(raw);
  return null;
}

function readCommitSha(deployment: Record<string, unknown>): string | null {
  const meta = deployment.meta;
  if (!meta || typeof meta !== 'object') return null;
  const raw = (meta as Record<string, unknown>).githubCommitSha;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return GIT_SHA_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const respond = auth.applyCookies ?? (<T extends Response>(res: T): T => res);

  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return respond(
      NextResponse.json({ ok: false, error: `csrf-${csrf.reason}` }, { status: 403 })
    );
  }

  const key = auth.user.id;

  /**
   * سجل محاولات النشر — **بلا أسرار**.
   *
   * المحتوى المسموح: الحدث، والنتيجة، والسبب، وبيانات تشغيلية محدودة. ومحظور قطعًا:
   * معرّف المستخدم/الجلسة، والتوكن، والرمز الموقّع نفسه، وأي ترويسة. ويُسجَّل **بعد** اتخاذ القرار لا
   * قبله، فالسجل يحكي ما حدث لا ما نُوي.
   */
  const audit = (event: string, outcome: string, extra: Record<string, unknown> = {}) => {
    try {
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          event,
          outcome,
          ...extra,
        })
      );
    } catch {
      /* السجل لا يُسقط الطلب */
    }
  };

  /**
   * الالتزام الذي وافقت عليه الموافقة. يُملأ **فقط** من الحمولة الموقّعة،
   * ويُستخدم في جسم طلب Vercel: `ref` يبقى الفرع، و`sha` يحدّد الالتزام، فلا
   * يصبح ما وُوفق عليه شيئًا وما يُنشر شيئًا آخر بين الطلب والتنفيذ.
   */
  let deploySha: string | null = null;

  /**
   * مفتاح الإيقاف: قبل حدّ المعدل وقبل أي إجراء. مساره في المكتبة أيضًا
   * (`issueConsent` / `verifyAndConsume`) كي لا يستطيع مسار جديد نسيانه.
   */
  if (isDeployHalted()) {
    audit('deploy', 'denied', { reason: 'halted' });
    return respond(
      NextResponse.json(
        { ok: false, connected: false, error: 'deploy-halted', detail: 'Production deploys are halted by the operator (VERCEL_DEPLOY_HALTED).' },
        { status: 503 }
      )
    );
  }

  const limit = await enforceRateLimit(`vercel:${key}`, 10, 60_000);
  if (!limit.ok) {
    return respond(
      NextResponse.json(
        { error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      )
    );
  }

  const bodyRead = await readJsonBodyWithLimit(req, DEFAULT_MAX_BODY_BYTES);
  if (!bodyRead.ok && bodyRead.reason === 'payload-too-large') {
    return respond(payloadTooLargeResponse(bodyRead.maxBytes));
  }
  if (!bodyRead.ok && bodyRead.reason === 'timeout') {
    return respond(requestBodyTimeoutResponse());
  }
  const body =
    bodyRead.ok && bodyRead.body && typeof bodyRead.body === 'object' && !Array.isArray(bodyRead.body)
      ? (bodyRead.body as Record<string, unknown>)
      : {};

  // A token may come from the user's own request body (transient, never
  // stored/logged) or from the server env VERCEL_TOKEN (admin users only).
  // اسمه `credential` لأن `token` محجوز في هذا الملف لرمز الموافقة؛ خلط
  // الاسمين هو نفسه الخلط الذي فتح الثغرة في نسخة سابقة (`userToken` مقابل `confirm`).
  const credential = typeof body?.token === 'string' ? body.token.trim() : '';
  const serverToken = (process.env.VERCEL_TOKEN || '').trim();
  // `consent` إجراء ثالث صريح: إصدار موافقة لا تنفيذ نشر.
  const rawAction = body?.action;
  const action: 'deploy' | 'consent' | 'status' =
    rawAction === 'deploy' ? 'deploy' : rawAction === 'consent' ? 'consent' : 'status';

  const bodyTeamId = typeof body?.teamId === 'string' ? body.teamId.trim() : '';
  const bodyProjectId = typeof body?.projectId === 'string' ? body.projectId.trim() : '';

  if ((bodyTeamId && !SCOPE_ID_RE.test(bodyTeamId)) || (bodyProjectId && !SCOPE_ID_RE.test(bodyProjectId))) {
    return respond(
      NextResponse.json(
        {
          ok: false,
          connected: false,
          configured: false,
          error: 'invalid-scope-param',
        },
        { status: 400 }
      )
    );
  }

  const importUrl = `https://vercel.com/new/import?s=${encodeURIComponent(
    `https://github.com/${DEFAULT_REPO}`
  )}&project-name=${DEFAULT_PROJECT_NAME}&framework=nextjs`;

  /**
   * T3: التفويض يُفحص **قبل** الموافقة، ولكل نشر لا لحالة توكن الخادم وحدها.
   *
   * العيب الأصلي كما وقع: `!userToken && serverToken` قصرَ فحص admin على مسار
   * توكن الخادم، فمرّ المستخدم العادي بتوكنه الخاص. والقياس أثبته بعد إضافة
   * الموافقة النصية: `confirm` قيمة ثابتة يستطيع أي مستدعٍ إرسالها، فهي
   * **بوابة شكلية** لا تفويض. لذلك يأتي هذا الشرط أولاً، فلا يستطيع نصٌّ أن
   * يعوّض غياب الصلاحية.
   */
  /**
   * إصدار موافقة: يُصدرها **الخادم** بعد التحقق من الهوية، وتُقيَّد بالمستخدم
   * وبالبيئة وبالالتزام المطلوب. لا تُقبل موافقة صادرة من العميل.
   */
  if (action === 'consent') {
    if (!isAdminUser(auth.user.id)) {
      return respond(
        NextResponse.json(
          { ok: false, error: 'forbidden', detail: 'Only admin users may request a deploy consent token.' },
          { status: 403 }
        )
      );
    }
    const sha = typeof body?.sha === 'string' ? body.sha.trim() : '';
    const issued = issueConsent({ sub: auth.user.id, sha });
    audit(
      'consent',
      issued.ok ? 'issued' : 'denied',
      issued.ok
        ? { sha: issued.sha.slice(0, 7), store: issued.store, secretBits: issued.secretBits }
        : { reason: issued.reason }
    );
    if (!issued.ok) {
      const status =
        issued.reason === 'invalid-sha'
          ? 400
          : issued.reason === 'kill-switch'
            ? 503
            : 500;
      return respond(
        NextResponse.json({ ok: false, error: `consent-${issued.reason}` }, { status })
      );
    }
    // لا سرّ ولا جزء منه في الاستجابة: `secretBits` رقم يصف القوة لا المفتاح.
    return respond(
      NextResponse.json(
        {
          ok: true,
          consent: issued.token,
          expiresAt: issued.expiresAt,
          sha: issued.sha,
          env: DEPLOY_ENV,
          store: issued.store,
          secretBits: issued.secretBits,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    );
  }

  if (action === 'deploy' && !isAdminUser(auth.user.id)) {
    audit('deploy', 'denied', { reason: 'not-admin' });
    return respond(
      NextResponse.json(
        {
          ok: false,
          connected: false,
          error: 'forbidden',
          detail: 'Deploying to production is restricted to admin users (ADMIN_USER_IDS).',
        },
        { status: 403 }
      )
    );
  }

  if (!credential && serverToken && !isAdminUser(auth.user.id)) {
    return respond(
      NextResponse.json(
        {
          ok: false,
          connected: false,
          configured: false,
          error: 'forbidden',
          detail: 'Admin privileges (ADMIN_USER_IDS) are required to use the server VERCEL_TOKEN.',
          importUrl,
        },
        { status: 403 }
      )
    );
  }

  /**
   * T1: النشر إلى `production` يتطلب موافقة صريحة **في الطلب نفسه**.
   *
   * القياس الذي أوجب هذا: `userToken` من الجسم يمرّ بلا فحص `isAdminUser`،
   * بينما توكن الخادم يُفحص. فأي مستخدم مسجَّل يملك توكن Vercel كان ينشر إلى
   * `ref: main` / `target: production` بهوية المستخدم — أي إجراء إنتاجي بلا
   * موافقة بشرية صريحة.
   *
   * ولماذا قيمة نصية لا `true`؟ لأن `true` تصل من واجهة تُرسل الحقل تلقائياً،
   * فتصير الموافقة أثراً جانبياً لا قراراً. القيمة الحرفية لا تُنتج إلا بقصد.
   */
  /**
   * الموافقة: رمز موقّع من الخادم، مربوط بهذا المستخدم وهذا الالتزام، ويُستهلك
   * مرة واحدة. الرفض افتراضي: غياب الرمز أو غياب السرّ أو انتهاء المهلة = رفض.
   *
   * وهذا يستبدل `confirm` النصّية، التي أثبت القياس أنها لا تثبت هوية: مستخدم
   * مسجَّل عادي كان ينشر إلى الإنتاج بنفس النص.
   */
  if (action === 'deploy') {
    const token = typeof body?.consent === 'string' ? body.consent : '';
    const sha = typeof body?.sha === 'string' ? body.sha.trim() : '';
    if (!token) {
      audit('deploy', 'denied', { reason: 'no-consent' });
      return respond(
        NextResponse.json(
          {
            ok: false,
            connected: false,
            error: 'approval-required',
            detail:
              'Production deploys require a server-issued consent token: POST { action: "consent", sha } first, then send { action: "deploy", sha, consent }.',
          },
          { status: 403 }
        )
      );
    }
    // الاستهلاك ذري في المخزن المشترك، **وينتظر قبل أي طلب نشر**: لا يُتاح
    // التنفيذ إلا بعد أن يسجّل المخزن أن هذا `jti` استُهلك الآن. وفشل النشر بعد
    // ذلك لا يعيد الرمز صالحًا — يُطلب رمز جديد، لأن الإعادة كانت ستجعل
    // «مرة واحدة» تعني «مرة واحدة ناجحة» لا «مرة واحدة».
    const verdict = await verifyAndConsume({ token, sub: auth.user.id, sha });
    if (!verdict.ok) {
      audit('deploy', 'denied', { reason: `consent-${verdict.reason}` });
      // 500 لفشل التهيئة (سرّ/مخزن/عطل)، 403 لقرار يخصّ الطلب، 503 للسجل غير المتاح.
      const status =
        verdict.reason === 'store-error'
          ? 503
          : verdict.reason === 'kill-switch'
            ? 503
            : verdict.reason === 'no-secret' ||
                verdict.reason === 'weak-secret' ||
                verdict.reason === 'no-shared-store'
              ? 500
              : 403;
      return respond(
        NextResponse.json(
          { ok: false, connected: false, error: `consent-${verdict.reason}` },
          { status }
        )
      );
    }
    audit('deploy', 'authorized', { sha: sha.slice(0, 7), store: verdict.store });
    // النشر مربوط بالالتزام الموقّع، لا برأس الفرع: الرمز يضمن *أي* SHA يُنشر.
    deploySha = verdict.payload.sha;
  }

  /*
   * T2: هوية المستخدم **مفحوصة قبل** أي إجراء إنتاجي، لا بعده.
   *
   * الموافقة ليست عضواً بديلاً عن المصادقة: مستخدم غير مسجَّل يصل إلى `deploy`
   * بموافقته لا ينشر. ولهذا يأتي هذا الشرط بعد `requireUser` (أعلى الدالة)
   * وبعد فحص admin لتوكن الخادم، فيبقى كل من الشرطين قائماً بأنفه.
   */
  const token = credential || serverToken;

  if (!token) {
    // Honest state: the API is NOT connected without a token. We surface the
    // one-click import link instead of pretending to be linked.
    return respond(
      NextResponse.json({
        connected: false,
        configured: false,
        error: 'missing-token',
        mode: 'github-link',
        repo: DEFAULT_REPO,
        repoId: GITHUB_REPO_ID,
        branch: 'main',
        importUrl,
        projects: [],
        deployments: [],
        message:
          'Not connected to the Vercel API. Use the one-click GitHub import link, or add a Vercel token (server env VERCEL_TOKEN for admins, or request body) for direct API deployments.',
      })
    );
  }

  const envTeamScope = (process.env.VERCEL_TEAM_ID || process.env.VERCEL_TEAM_SLUG || '').trim();
  const envProjectId = (process.env.VERCEL_PROJECT_ID || '').trim();
  // SCOPE_ID_RE وحدها تضلّ: النمط `[a-zA-Z0-9_-]` يقبل أي سلسلة بلا محارف URL،
  // فمرّت منه القيمة المشوّهة `httpsgithubcom…celapro2` (رابط أُزيلت منه `:` و`/`
  // و`.`) واعتُبرت معرّف نطاق، فأُرسلت `teamId=<رابط مشوّه>`. وكانت سترسل أيضًا
  // slugًا حقيقيًا كأنه `teamId`، وهما شيئان مختلفان في Vercel.
  // الشكل هنا يفصل بينهما: `team_…` معرّف، وما عداه slug — و`teamId` لا يُرسل
  // إلا للمعرّف.
  // لا يُرسل `teamId` إلا لمعرّف `team_…`. والـslug لا يُمرّر هنا لأن هذه
  // المسارات (`/v9/projects`, `/v7/deployments`) تقبل `teamId` فقط؛ تمريره
  // كـ`teamId` كان يُنتج `scope-access-denied` ويوهم بأن التوكن معطوب.
  const teamScope =
    bodyTeamId || (envTeamScope.startsWith('team_') && SCOPE_ID_RE.test(envTeamScope) ? envTeamScope : '');
  const configuredProjectId =
    bodyProjectId || (SCOPE_ID_RE.test(envProjectId) ? envProjectId : '');

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (action === 'deploy') {
    // Extra strict limit for state-changing production deploys.
    const deployLimit = await enforceRateLimit(`vercel-deploy:${key}`, 3, 60 * 60_000);
    if (!deployLimit.ok) {
      return respond(
        NextResponse.json(
          { error: 'deploy-rate-limited', retryAfterSec: deployLimit.retryAfterSec },
          { status: 429, headers: { 'Retry-After': String(deployLimit.retryAfterSec) } }
        )
      );
    }

    if (!deploySha) {
      // لا يحدث عمليًا: الوصول إلى هنا يستلزم موافقة استُهلكت. وجوده شرط صريح
      // كي لا يُنشر رأس `main` عندما لا تحمل الموافقة التزامًا.
      audit('deploy', 'denied', { reason: 'no-consented-sha' });
      return respond(
        NextResponse.json({ ok: false, connected: false, error: 'consent-wrong-sha' }, { status: 403 })
      );
    }

    try {
      const deployUrl = buildVercelApiUrl('/v13/deployments', {}, teamScope);
      const deployPayload: Record<string, unknown> = {
        name: DEFAULT_PROJECT_NAME,
        target: 'production',
        gitSource: {
          type: 'github',
          repoId: GITHUB_REPO_ID,
          ref: 'main',
          // الالتزام نفسه الذي وُقّع، لا رأس الفرع المتحرك.
          sha: deploySha,
        },
        // Keep aligned with vercel.json so API deploys match Git deploys.
        projectSettings: {
          framework: 'nextjs',
          buildCommand: 'npm run build',
          installCommand: 'npm ci',
        },
      };
      if (configuredProjectId) {
        deployPayload.project = configuredProjectId;
      }

      const deployRes = await fetch(deployUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(deployPayload),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      });

      const deployData = await deployRes.json().catch(() => ({}));
      if (!deployRes.ok) {
        // المحاولة تُسجَّل بنتيجتها: رمزها الحالة فقط، ولا توكن ولا رمز موافقة.
        audit('deploy', 'failed', { reason: `upstream-${deployRes.status}` });
        return respond(
          NextResponse.json(
            {
              error:
                deployData?.error?.message || `Vercel API returned ${deployRes.status}`,
              importUrl,
            },
            { status: deployRes.status >= 400 && deployRes.status < 600 ? deployRes.status : 502 }
          )
        );
      }

      audit('deploy', 'deployed', { id: typeof deployData.id === 'string' ? deployData.id : '', sha: deploySha.slice(0, 7) });
      return respond(
        NextResponse.json({
          deployed: true,
          sha: deploySha,
          id: deployData.id,
          url: deployData.url ? `https://${deployData.url}` : '',
          readyState: deployData.readyState || 'QUEUED',
          importUrl,
        })
      );
    } catch {
      audit('deploy', 'failed', { reason: 'unreachable' });
      return respond(
        NextResponse.json(
          { error: 'vercel-unreachable', detail: 'Network error or timeout.' },
          { status: 502 }
        )
      );
    }
  }

  try {
    const [userRes, projRes] = await Promise.all([
      fetch(buildVercelApiUrl('/v2/user', {}, ''), {
        headers,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }),
      fetch(buildVercelApiUrl('/v9/projects', { limit: 20 }, teamScope), {
        headers,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }),
    ]);

    if (!userRes.ok) {
      // Do not claim "connected" when the token was rejected.
      const errData = await userRes.json().catch(() => ({}));
      return respond(
        NextResponse.json(
          {
            connected: false,
            configured: false,
            error: errData?.error?.message || `Vercel API returned ${userRes.status}`,
            importUrl,
          },
          { status: userRes.status === 401 ? 401 : 502 }
        )
      );
    }

    const userData = (await userRes.json().catch(() => ({}))) as {
      user?: { username?: string; limited?: boolean };
    };
    const limited = Boolean(userData?.user?.limited);
    const account = typeof userData?.user?.username === 'string' ? userData.user.username : '';

    if (!projRes.ok) {
      const scopeError =
        projRes.status === 401 || projRes.status === 403
          ? 'scope-access-denied'
          : 'projects-fetch-failed';
      return respond(
        NextResponse.json({
          connected: true,
          configured: false,
          limited,
          error: scopeError,
          upstreamStatus: projRes.status,
          state: '',
          url: '',
          commitSha: null,
          mode: 'live-api',
          account,
          repo: DEFAULT_REPO,
          repoId: GITHUB_REPO_ID,
          branch: 'main',
          importUrl,
          projects: [],
          duplicateProjects: [],
          deployments: [],
        })
      );
    }

    const projData = (await projRes.json().catch(() => ({ projects: [] }))) as {
      projects?: unknown[];
    };
    const rawProjects = (projData.projects || []).filter(
      (p: unknown): p is Record<string, unknown> => typeof p === 'object' && p !== null
    );
    const projects = rawProjects.map((p) => ({
      id: typeof p.id === 'string' ? p.id : '',
      name: typeof p.name === 'string' ? p.name : '',
      framework: typeof p.framework === 'string' ? p.framework : null,
      repoId: readGitRepoId(p),
    }));

    const targetProject = configuredProjectId
      ? projects.find((p) => p.id === configuredProjectId || p.name === configuredProjectId)
      : projects.find((p) => p.name === DEFAULT_PROJECT_NAME) ||
        projects.find((p) => p.repoId === GITHUB_REPO_ID);

    const duplicateProjects = projects
      .filter(
        (p) =>
          p.repoId === GITHUB_REPO_ID &&
          p.name !== '' &&
          (!targetProject || p.id !== targetProject.id)
      )
      .map((p) => p.name);

    const projectFilterId = configuredProjectId || targetProject?.id || '';

    if (!projectFilterId) {
      return respond(
        NextResponse.json({
          connected: true,
          configured: false,
          limited,
          error: projects.length === 0 ? 'no-accessible-projects' : 'project-not-found',
          state: '',
          url: '',
          commitSha: null,
          mode: 'live-api',
          account,
          repo: DEFAULT_REPO,
          repoId: GITHUB_REPO_ID,
          branch: 'main',
          importUrl,
          projects: projects.map(({ id, name, framework }) => ({ id, name, framework })),
          duplicateProjects,
          deployments: [],
        })
      );
    }

    // Scope deployments to the target project's production environment so
    // preview builds or duplicate projects (e.g. celasay-m63k) never mask it.
    const depRes = await fetch(
      buildVercelApiUrl(
        '/v6/deployments',
        { projectId: projectFilterId, target: 'production', limit: 5 },
        teamScope
      ),
      {
        headers,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }
    );

    if (!depRes.ok) {
      const depError =
        depRes.status === 401 || depRes.status === 403
          ? 'scope-access-denied'
          : 'deployments-fetch-failed';
      return respond(
        NextResponse.json({
          connected: true,
          configured: false,
          limited,
          error: depError,
          upstreamStatus: depRes.status,
          state: '',
          url: '',
          commitSha: null,
          projectId: projectFilterId,
          projectName: targetProject?.name || DEFAULT_PROJECT_NAME,
          mode: 'live-api',
          account,
          repo: DEFAULT_REPO,
          repoId: GITHUB_REPO_ID,
          branch: 'main',
          importUrl,
          projects: projects.map(({ id, name, framework }) => ({ id, name, framework })),
          duplicateProjects,
          deployments: [],
        })
      );
    }

    const depData = (await depRes.json().catch(() => ({ deployments: [] }))) as {
      deployments?: unknown[];
    };
    const deployments = (depData.deployments || [])
      .filter((d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null)
      .map((d) => {
        const readyState = typeof d.readyState === 'string' && d.readyState ? d.readyState : '';
        const fallbackState = typeof d.state === 'string' ? d.state : '';
        return {
          uid: d.uid,
          name: d.name,
          url: typeof d.url === 'string' && d.url ? `https://${d.url}` : '',
          state: readyState || fallbackState,
          target: typeof d.target === 'string' ? d.target : 'production',
          commitSha: readCommitSha(d),
          created: d.created,
        };
      });
    const latest = deployments[0];

    return respond(
      NextResponse.json({
        connected: true,
        configured: true,
        limited,
        ...(latest ? {} : { error: 'no-deployments' }),
        state: latest?.state || '',
        url: latest?.url || '',
        commitSha: latest?.commitSha || null,
        projectId: projectFilterId,
        projectName: targetProject?.name || DEFAULT_PROJECT_NAME,
        mode: 'live-api',
        account,
        repo: DEFAULT_REPO,
        repoId: GITHUB_REPO_ID,
        branch: 'main',
        importUrl,
        projects: projects.map(({ id, name, framework }) => ({ id, name, framework })),
        duplicateProjects,
        deployments,
      })
    );
  } catch {
    return respond(
      NextResponse.json(
        { error: 'vercel-unreachable', detail: 'Network error or timeout.' },
        { status: 502 }
      )
    );
  }
}
