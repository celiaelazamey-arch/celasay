import { describe, expect, it } from 'vitest';
import {
  authHeaders,
  deployBody,
  deploymentVerdict,
  healthServesSha,
  defaultTeamId,
  diagnoseToken,
  gha,
  parseDeployment,
  readProjectLink,
  resolveProject,
  runDeploy,
  triggerDeployHook,
} from '../tools/vercelDeploy.mjs';

const SHA = 'ef5b27717f31dc174d5d0b2492c65665160882bb';
const OLD_SHA = 'c5a0ff61';

type Call = { url: string; init?: RequestInit };

/** خادم Vercel مزيّف: إنشاء → حالات متتالية → صحة الإنتاج بعد READY. */
function fakeVercel(opts: {
  states: string[];
  servingFirst: string;
  servingAfterReady: string;
  link?: Record<string, unknown> | null;
}) {
  const calls: Call[] = [];
  let stateIndex = 0;
  let ready = false;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/v2/user')) {
      // لا فريق افتراضي في هذا المزيّف: يُعلن الفشل بصدق بدل إسقاط الاختبار.
      return Response.json({});
    }
    if (url.includes('/v9/projects/')) {
      return Response.json(opts.link === null ? {} : { link: opts.link ?? { type: 'github', repoId: 1482187308 } });
    }
    if (url.includes('/api/health')) {
      return Response.json({ ok: true, commitSha: ready ? opts.servingAfterReady : opts.servingFirst });
    }
    if (url.includes('/v13/deployments?forceNew=1')) {
      ready = false;
      return Response.json({ id: 'dpl_test', readyState: opts.states[0] });
    }
    if (url.includes('/v13/deployments/dpl_test')) {
      stateIndex = Math.min(stateIndex + 1, opts.states.length - 1);
      ready = opts.states[stateIndex] === 'READY';
      return Response.json({ id: 'dpl_test', readyState: opts.states[stateIndex] });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe('vercelDeploy — منطق نقي', () => {
  it('يبني جسم نشر إنتاج صريحاً: repoId من المشروع، ref الفرع، sha الالتزام', () => {
    const body = deployBody(SHA, '1482187308');
    expect(body).toMatchObject({ project: 'celasay', target: 'production' });
    // الشكل الذي يرفضه Vercel 400 لو نقص repoId أو خُلط ref بـsha.
    expect(body.gitSource).toEqual({ type: 'github', repoId: '1482187308', ref: 'main', sha: SHA });
  });

  it('يقرأ link.repoId من المشروع ويرفض غير GitHub أو غير المرتبط', () => {
    expect(readProjectLink({ link: { type: 'github', repoId: 1482187308 } })).toEqual({
      ok: true,
      reason: 'github',
      repoId: '1482187308',
      type: 'github',
    });
    expect(readProjectLink({ link: { type: 'github', repoId: '123' } }).repoId).toBe('123');
    expect(readProjectLink({ link: null })).toMatchObject({ ok: false, reason: 'project-without-git-link' });
    expect(readProjectLink({}).ok).toBe(false);
    expect(readProjectLink({ link: { type: 'gitlab', repoId: 7 } })).toMatchObject({
      ok: false,
      reason: 'unsupported-git-provider:gitlab',
    });
  });

  it('لا يضع التوكن في أي مكان غير رأس المصادقة', () => {
    const headers = authHeaders('token-abc');
    expect(headers.authorization).toBe('Bearer token-abc');
    expect(Object.keys(headers).sort()).toEqual(['authorization', 'content-type']);
  });

  it('يقرأ الحالة من readyState كما يعيدها Vercel', () => {
    expect(parseDeployment({ id: 'dpl_x', readyState: 'BUILDING' })).toEqual({
      id: 'dpl_x',
      state: 'BUILDING',
      url: '',
    });
    expect(parseDeployment({ deployment: { id: 'dpl_y', readyState: 'READY', url: 'x.vercel.app' } }).state).toBe(
      'READY'
    );
    expect(parseDeployment(null).state).toBe('unknown');
  });

  it('يعتبر READY نجاحاً وERROR/CANCELED فشلاً وما بينهما انتظاراً', () => {
    expect(deploymentVerdict({ state: 'READY' })).toMatchObject({ done: true, ok: true });
    expect(deploymentVerdict({ state: 'ERROR' })).toMatchObject({ done: true, ok: false, reason: 'build-error' });
    expect(deploymentVerdict({ state: 'CANCELED' })).toMatchObject({ done: true, ok: false });
    expect(deploymentVerdict({ state: 'QUEUED' }).done).toBe(false);
  });

  it('يطابق SHA الإنتاج مع المطلوب بالبادئة في الاتجاهين، ويرفض الغياب', () => {
    // الإنتاج يعيد SHA كاملاً والمطلوب مختصر (أو العكس) — البادئة تكفي.
    expect(healthServesSha({ commitSha: SHA }, SHA.slice(0, 7))).toEqual({ ok: true, reason: 'sha-match' });
    expect(healthServesSha({ commitSha: SHA.slice(0, 7) }, SHA)).toEqual({ ok: true, reason: 'sha-match' });
    expect(healthServesSha({ commitSha: OLD_SHA }, SHA)).toMatchObject({ ok: false });
    expect(healthServesSha({}, SHA)).toEqual({ ok: false, reason: 'sha-missing' });
    expect(healthServesSha({ commitSha: SHA }, 'not-a-sha')).toEqual({ ok: false, reason: 'sha-missing' });
  });
});

describe('vercelDeploy — حل المشروع بلا نطاق مفترض', () => {
  const fetchOf = (handler: (url: string) => Response) => (async (input: RequestInfo | URL) =>
    handler(String(input))) as typeof fetch;

  it('يحلّ بالاسم المباشر ويعيد repoId و teamId من المشروع', async () => {
    const result = await resolveProject({
      token: 't',
      name: 'celasay',
      fetchImpl: fetchOf(() =>
        Response.json({ id: 'prj_1', accountId: 'team_1', link: { type: 'github', repoId: 42 } })
      ),
    });
    expect(result).toMatchObject({ ok: true, reason: 'direct', projectId: 'prj_1', repoId: '42', teamId: 'team_1' });
  });

  it('ينتقل للقائمة عند 404 ويطابق الاسم بدقة', async () => {
    const seen: string[] = [];
    const fetchImpl = fetchOf((url) => {
      seen.push(url);
      if (url.includes('/v9/projects/celasay')) return new Response('not found', { status: 404 });
      return Response.json({
        projects: [
          { name: 'other', id: 'prj_0', link: { type: 'github', repoId: 1 } },
          { name: 'celasay', id: 'prj_1', accountId: 'team_9', link: { type: 'github', repoId: 42 } },
        ],
      });
    });
    const result = await resolveProject({ token: 't', name: 'celasay', fetchImpl });
    expect(result).toMatchObject({ ok: true, reason: 'via-list', projectId: 'prj_1', teamId: 'team_9' });
    expect(seen.some((u) => u.includes('limit=100'))).toBe(true);
  });

  it('يعلن الأسماء المتاحة عند غياب المشروع (سبب مقروء لا تخمين)', async () => {
    const fetchImpl = fetchOf((url) =>
      url.includes('/v9/projects/celasay')
        ? new Response('nf', { status: 404 })
        : Response.json({ projects: [{ name: 'a' }, { name: 'b' }] })
    );
    const result = await resolveProject({ token: 't', name: 'celasay', fetchImpl });
    expect(result).toMatchObject({ ok: false, reason: 'project-not-found', available: ['a', 'b'] });
  });

  it('يجرّب الـslug عندما يكون teamId غير معروف (الفريق من رابط اللوحة)', async () => {
    const seen: string[] = [];
    const slug = 'httpsgithubcomceliaelazamey-archcelapro2';
    const result = await resolveProject({
      token: 't',
      name: 'celasay',
      teamSlug: slug,
      fetchImpl: fetchOf((url) => {
        seen.push(url);
        // الاسم المباشر بلا نطاق يفشل، ومع الـslug ينجح.
        if (url.includes('slug=')) {
          return Response.json({ id: 'prj_x', accountId: 'team_x', link: { type: 'github', repoId: 7 } });
        }
        return new Response('nf', { status: 404 });
      }),
    });
    expect(result).toMatchObject({ ok: true, projectId: 'prj_x', repoId: '7', teamId: 'team_x' });
    expect(seen.some((u) => u.includes(encodeURIComponent(slug)))).toBe(true);
  });

  it('يمرر teamId في الطلبين عند تحديده', async () => {
    const seen: string[] = [];
    await resolveProject({
      token: 't',
      name: 'celasay',
      teamId: 'team_x',
      fetchImpl: fetchOf((url) => {
        seen.push(url);
        return url.includes('/v9/projects/celasay')
          ? new Response('nf', { status: 403 })
          : Response.json({ projects: [{ name: 'celasay', id: 'p', link: { type: 'github', repoId: 5 } }] });
      }),
    });
    expect(seen.every((u) => u.includes('teamId=team_x'))).toBe(true);
  });
});

describe('vercelDeploy — الفريق الافتراضي كملاذ أخير', () => {
  const fetchOf = (handler: (url: string) => Response) => (async (input: RequestInfo | URL) =>
    handler(String(input))) as typeof fetch;

  it('يقرأ defaultTeamId من /v2/user', async () => {
    const id = await defaultTeamId({
      token: 't',
      fetchImpl: fetchOf(() => Response.json({ defaultTeamId: 'team_abc' })),
    });
    expect(id).toBe('team_abc');
  });

  it('يعيد نصاً فارغاً عند الفشل بدل إخفاء السبب', async () => {
    expect(await defaultTeamId({ token: 't', fetchImpl: fetchOf(() => new Response('no', { status: 403 })) })).toBe('');
    expect(await defaultTeamId({ token: 't', fetchImpl: fetchOf(() => Response.json({})) })).toBe('');
  });
});

describe('vercelDeploy — تشخيص التوكن بلا كشف أسرار', () => {
  const fetchOf = (handler: (url: string) => Response) => (async (input: RequestInfo | URL) =>
    handler(String(input))) as typeof fetch;

  it('يميز «التوكن لا يرى أي مشروع» من «اسم مختلف»', async () => {
    const empty = await diagnoseToken({
      token: 't',
      fetchImpl: fetchOf((url) =>
        url.includes('/v2/user')
          ? Response.json({ username: 'cela', defaultTeamId: '' })
          : url.includes('/v2/teams')
            ? Response.json({ teams: [] })
            : Response.json({ projects: [] })
      ),
    });
    expect(empty.looksLike).toBe('token-sees-no-projects');
    expect(empty.user.username).toBe('cela');

    const differs = await diagnoseToken({
      token: 't',
      fetchImpl: fetchOf((url) =>
        url.includes('/v2/user')
          ? Response.json({ username: 'cela' })
          : url.includes('/v2/teams')
            ? Response.json({ teams: [{ slug: 'team-a' }] })
            : Response.json({ projects: [{ name: 'other-app' }] })
      ),
    });
    expect(differs.looksLike).toBe('project-name-differs');
    expect(differs.teams.names).toEqual(['team-a']);
  });

  it('يميّز توكن الفريق: مستخدم 200 + فرق 403 + مشاريع فارغة ⇒ يحتاج teamId', async () => {
    const teamScoped = await diagnoseToken({
      token: 't',
      fetchImpl: fetchOf((url) =>
        url.includes('/v2/teams') ? new Response('forbidden', { status: 403 }) : Response.json({ projects: [] })
      ),
    });
    expect(teamScoped.looksLike).toBe('team-scoped-token-needs-team-id');
  });

  it('لا يضمّن التوكن في نتيجة التشخيص', async () => {
    const result = await diagnoseToken({
      token: 'super-secret-token',
      fetchImpl: fetchOf(() => Response.json({ projects: [] })),
    });
    expect(JSON.stringify(result)).not.toContain('super-secret-token');
  });

  it('يسجل رموز الحالة عند الرفض بدل انفجار', async () => {
    const denied = await diagnoseToken({
      token: 't',
      fetchImpl: fetchOf(() => new Response('forbidden', { status: 403 })),
    });
    expect(denied.user.status).toBe(403);
    expect(denied.projects.status).toBe(403);
    expect(denied.projects.names).toEqual([]);
  });
});

describe('vercelDeploy — أمر annotation مقروء', () => {
  it('يطبع سطراً واحداً بلا أسطر جديدة حتى لا يُقطع الأمر', () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (l: string) => lines.push(String(l));
    try {
      gha('error', 'first\nsecond\r\nthird');
    } finally {
      console.log = original;
    }
    expect(lines).toHaveLength(1);
    expect(lines[0].startsWith('::error::')).toBe(true);
    expect(lines[0]).not.toContain('\n');
  });

  it('يقيّد الطول حتى لا تتجاوزه حدود الـannotation', () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (l: string) => lines.push(String(l));
    try {
      gha('warning', 'x'.repeat(2000));
    } finally {
      console.log = original;
    }
    expect(lines[0].length).toBeLessThanOrEqual(920);
  });
});

describe('vercelDeploy — مسار Deploy Hook (بلا توكن)', () => {
  const hookUrl = 'https://api.vercel.com/v1/integrations/deploy/prj_x/hook_token_abc';

  it('يرفض رابط hook لا يستهدف مضيف Vercel قبل أي طلب', async () => {
    let called = 0;
    const result = await triggerDeployHook({
      hookUrl: 'https://evil.example.com/hook',
      fetchImpl: (async () => {
        called += 1;
        return Response.json({});
      }) as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, reason: 'deploy-hook-not-vercel-host' });
    expect(called).toBe(0);
  });

  it('يرفض رابطاً مشوهاً بلا انفجار', async () => {
    const result = await triggerDeployHook({ hookUrl: 'not a url', fetchImpl: fetch });
    expect(result).toMatchObject({ ok: false, reason: 'deploy-hook-malformed' });
  });

  it('مضيف Vercel وحده لا يكفي: الموقع العاري ليس hook', async () => {
    // `https://vercel.com` يمرّ من فحص المضيف ويُعيد صفحة HTML بحالة 200.
    // قبل الإصلاح كان يُعلَن "deploy-hook-triggered" ولا ينشر شيئاً — أسوأ من
    // الفشل، لأنه يملأ ملخّص التشغيل بنجاح ثم يورّط القارئ في البحث عن سببه.
    const seen: string[] = [];
    for (const bad of ['https://vercel.com', 'https://vercel.com/', 'https://www.vercel.com/x']) {
      const result = await triggerDeployHook({
        hookUrl: bad,
        fetchImpl: (async (input: RequestInfo | URL) => {
          seen.push(String(input));
          return new Response('<html>site</html>', { status: 200 });
        }) as typeof fetch,
      });
      expect(result).toMatchObject({ ok: false, reason: 'deploy-hook-not-a-hook-path' });
    }
    expect(seen, 'لا طلب يُرسل إلى ما ليس hook').toHaveLength(0);
  });

  it('يقبل مسار الـhook الحقيقي تحت /v1/integrations/deploy/', async () => {
    const result = await triggerDeployHook({
      hookUrl: 'https://api.vercel.com/v1/integrations/deploy/prj_1/abc',
      fetchImpl: (async () => Response.json({ job: { id: 'j' } })) as typeof fetch,
    });
    expect(result).toMatchObject({ ok: true, reason: 'deploy-hook-triggered' });
  });

  it('لا يطبع رابط الـhook عند فشل الشبكة — الرابط هو السرّ', async () => {
    // undici يضع الرابط الكامل في رسالة الخطأ. الاقتطاع عند 80 حرفاً كان
    // ينجو على رابط طويل ويسرّب على قصير؛ فالمطلوب ألّا يعتمد على الطول.
    const SECRET = 'https://api.vercel.com/v1/deploy/prj_x/TK_9f3ac2e1';
    const lines: string[] = [];
    const result = await triggerDeployHook({
      hookUrl: SECRET,
      log: (l: string) => lines.push(l),
      fetchImpl: (async (input: RequestInfo | URL) => {
        throw new Error(`fetch failed: ${String(input)}`);
      }) as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, reason: 'deploy-hook-network' });
    const printed = lines.join('\n');
    expect(printed).not.toContain('TK_9f3ac2e1');
    expect(printed).not.toContain('deploy/prj_x');
    expect(printed).toContain('url withheld');
  });

  it('يدفع POST إلى الـhook ويعيد معرّف المهمة', async () => {
    let method = '';
    let body: unknown = null;
    const result = await triggerDeployHook({
      hookUrl,
      ref: 'main',
      fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        method = init?.method ?? '';
        body = JSON.parse(String(init?.body ?? 'null'));
        return Response.json({ job: { id: 'job_1' } });
      }) as typeof fetch,
    });
    expect(method).toBe('POST');
    expect(body).toEqual({ ref: 'main' });
    expect(result).toMatchObject({ ok: true, jobId: 'job_1', reason: 'deploy-hook-triggered' });
  });

  it('HTTP غير 200 ⇒ سبب صريح لا نجاح كاذب', async () => {
    const result = await triggerDeployHook({
      hookUrl,
      fetchImpl: (async () => new Response('no', { status: 404 })) as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, reason: 'deploy-hook-http-404' });
  });

  it('يحقق النجاح فقط عندما يخدم الإنتاج الـSHA المطلوب', async () => {
    let healthCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/integrations/deploy/')) return Response.json({ job: { id: 'job_9' } });
      healthCalls += 1;
      // أول فحصين قديمان، ثم يخدم الـSHA الجديد.
      return Response.json({ ok: true, commitSha: healthCalls >= 3 ? SHA : OLD_SHA });
    }) as typeof fetch;
    const result = await runDeploy(
      { sha: SHA, dryRun: false, hookUrl, pollMs: 0 },
      { token: '', fetchImpl, sleep: async () => {}, log: () => {} }
    );
    expect(result).toMatchObject({ code: 0, reason: 'serving' });
    expect(healthCalls).toBeGreaterThanOrEqual(3);
  });

  it('التوكن موجود لكنه أعمى والمشروع غير مرئي ⇒ يسقط إلى الـhook وينجح', async () => {
    // هذا هو الوضع الفعلي على main: VERCEL_TOKEN مصادَق (200) لكنه لا يرى
    // الفريق (403) ولا أي مشروع، والـhook حاضر. قبل الإصلاح كان هذا الفرع
    // يُرجع code 1 ويرمي الـhook الناجح أرضاً — أي أن السرّ الجديد لا يكفي.
    let hookCalls = 0;
    let healthCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v2/user')) return Response.json({ user: { id: 'u', username: 'x' } });
      if (url.includes('/v2/teams')) return new Response('forbidden', { status: 403 });
      if (url.includes('/v1/integrations/deploy/')) {
        hookCalls += 1;
        return Response.json({ job: { id: 'job_fb' } });
      }
      if (url.includes('/v9/projects')) return Response.json({ projects: [] });
      // الإنتاج يخدم نسخة قديمة حتى ينشر الـhook — وإلا خرج المسار
      // «already-serving» قبل أن يجرّب الـhook أصلًا، فلا يُختبر شيء.
      healthCalls += 1;
      return Response.json({ ok: true, commitSha: healthCalls >= 3 ? SHA : OLD_SHA });
    }) as typeof fetch;

    const result = await runDeploy(
      { sha: SHA, dryRun: false, hookUrl, pollMs: 0 },
      { token: 'blind-token', fetchImpl, sleep: async () => {}, log: () => {} }
    );

    expect(hookCalls).toBe(1);
    expect(result).toMatchObject({ code: 0, reason: 'serving' });
  });

  it('الـhook فشل بعد توكن أعمى ⇒ السبب من الـhook لا من التوكن', async () => {
    // لا نُخفي فشل الـhook خلف سبب التوكن: التشخيص يجب أن يسمّي آخر فشل فعلي،
    // وإلا ظنّ القارئ أن المشكلة ما زالت في الصلاحيات.
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v2/user')) return Response.json({ user: { id: 'u', username: 'x' } });
      if (url.includes('/v2/teams')) return new Response('forbidden', { status: 403 });
      if (url.includes('/v1/integrations/deploy/')) return new Response('gone', { status: 410 });
      if (url.includes('/v9/projects')) return Response.json({ projects: [] });
      return Response.json({ ok: true, commitSha: OLD_SHA });
    }) as typeof fetch;

    const result = await runDeploy(
      { sha: SHA, dryRun: false, hookUrl, pollMs: 0 },
      { token: 'blind-token', fetchImpl, sleep: async () => {}, log: () => {} }
    );

    expect(result.code).toBe(1);
    expect(result.reason).toBe('deploy-hook-http-410');
  });

  it('hook نُفِّذ لكن الإنتاج بقي على SHA آخر ⇒ 2 لا نجاح كاذب', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/integrations/deploy/')) return Response.json({ job: { id: 'job_9' } });
      return Response.json({ ok: true, commitSha: OLD_SHA });
    }) as typeof fetch;
    const result = await runDeploy(
      { sha: SHA, dryRun: false, hookUrl },
      { token: '', fetchImpl, sleep: async () => {}, log: () => {} }
    );
    expect(result).toMatchObject({ code: 2, reason: 'deploy-hook-no-sha' });
  });
});

describe('vercelDeploy — الحلقة الكاملة بلا شبكة', () => {
  const deps = (fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) => ({
    token: 't',
    fetchImpl,
    sleep: async () => {},
    log: () => {},
    ...extra,
  });

  it('يرفض SHA غير صالح قبل أي طلب', async () => {
    let fetched = 0;
    const result = await runDeploy(
      { sha: 'main; rm -rf /', dryRun: false },
      deps((async () => {
        fetched += 1;
        throw new Error('should not fetch');
      }) as typeof fetch)
    );
    expect(result).toEqual({ code: 1, reason: 'invalid-sha' });
    expect(fetched).toBe(0);
  });

  it('غياب التوكن = no-op صادق بلا أي طلب شبكي', async () => {
    const lines: string[] = [];
    const result = await runDeploy(
      { sha: SHA, dryRun: false },
      { token: '', fetchImpl: (async () => { throw new Error('should not fetch'); }) as typeof fetch, log: (l) => lines.push(l) }
    );
    expect(result).toEqual({ code: 0, reason: 'no-token' });
    expect(lines.join('\n')).toContain('honest no-op');
  });

  it('--dry-run يبني الطلب ولا يرسله (حتى بلا توكن)', async () => {
    const lines: string[] = [];
    const result = await runDeploy(
      { sha: SHA, dryRun: true },
      { token: '', fetchImpl: (async () => { throw new Error('should not fetch'); }) as typeof fetch, log: (l) => lines.push(l) }
    );
    expect(result.reason).toBe('dry-run');
    expect(lines.join('\n')).toContain(SHA);
  });

  it('لا ينشر إن كان الإنتاج يخدم الـSHA أصلاً (لا حرق حصة)', async () => {
    let posts = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/health')) return Response.json({ ok: true, commitSha: SHA });
      posts += 1;
      return Response.json({ id: 'dpl_unused' });
    }) as typeof fetch;
    const result = await runDeploy({ sha: SHA, dryRun: false }, deps(fetchImpl));
    expect(result).toEqual({ code: 0, reason: 'already-serving' });
    expect(posts).toBe(0);
  });

  it('ينتظر QUEUED ثم يتأكد أن الإنتاج يخدم الـSHA', async () => {
    const { fetchImpl, calls } = fakeVercel({
      states: ['QUEUED', 'BUILDING', 'READY'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
    });
    const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0 }, deps(fetchImpl));
    expect(result).toEqual({ code: 0, reason: 'serving', id: 'dpl_test' });
    const post = calls.find((c) => c.init?.method === 'POST');
    expect(String(post?.init?.body)).toContain(SHA);
  });

  it('READY لكن الإنتاج يخدم SHA آخر ⇒ 2 لا نجاح كاذب', async () => {
    const { fetchImpl } = fakeVercel({ states: ['READY'], servingFirst: OLD_SHA, servingAfterReady: OLD_SHA });
    const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0 }, deps(fetchImpl));
    expect(result).toMatchObject({ code: 2, reason: `serving-${OLD_SHA.slice(0, 7)}` });
  });

  it('ERROR ⇒ 1 بلا انتظار', async () => {
    const { fetchImpl } = fakeVercel({ states: ['ERROR'], servingFirst: OLD_SHA, servingAfterReady: OLD_SHA });
    const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0 }, deps(fetchImpl));
    expect(result).toEqual({ code: 1, reason: 'build-error', id: 'dpl_test' });
  });

  it('مشروع غير مرتبط بـGit ⇒ 1 قبل أي نشر (لا طلب ناقص)', async () => {
    const { fetchImpl, calls } = fakeVercel({
      states: ['READY'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
      link: null,
    });
    const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0 }, deps(fetchImpl));
    expect(result).toEqual({ code: 1, reason: 'project-without-git-link' });
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);
  });

  it('يمرر teamId إلى طلب الإنشاء (توكن مقيّد بفريق)', async () => {
    const { fetchImpl, calls } = fakeVercel({
      states: ['QUEUED', 'READY'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
    });
    const result = await runDeploy(
      { sha: SHA, dryRun: false, pollMs: 0, teamId: 'team_ubevSn7SuqnPhhBKARvtDqtQ' },
      deps(fetchImpl)
    );
    expect(result).toMatchObject({ code: 0, reason: 'serving' });
    const post = calls.find((c) => c.init?.method === 'POST');
    expect(String(post?.url)).toContain('teamId=team_ubevSn7SuqnPhhBKARvtDqtQ');
    // ولا يُضاف المعامل إلى استدعاء الصحة العام.
    expect(calls.filter((c) => c.url.includes('/api/health')).every((c) => !c.url.includes('teamId'))).toBe(true);
  });

  it('يحل المشروع من القائمة عندما يكون الاسم المباشر غير مرئي', async () => {
    const { fetchImpl, calls } = fakeVercel({
      states: ['QUEUED', 'READY'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
    });
    const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0, teamId: 'team_x' }, deps(fetchImpl));
    expect(result).toMatchObject({ code: 0, reason: 'serving' });
    expect(calls.some((c) => c.url.includes('/v9/projects'))).toBe(true);
  });

  it('يقبل slug في VERCEL_TEAM_ID ويمرره إلى حل المشروع', async () => {
    const { fetchImpl, calls } = fakeVercel({
      states: ['QUEUED', 'READY'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
    });
    const previous = process.env.VERCEL_TEAM_ID;
    process.env.VERCEL_TEAM_ID = 'httpsgithubcomceliaelazamey-archcelapro2';
    try {
      const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0 }, deps(fetchImpl));
      expect(result).toMatchObject({ code: 0, reason: 'serving' });
    } finally {
      if (previous === undefined) delete process.env.VERCEL_TEAM_ID;
      else process.env.VERCEL_TEAM_ID = previous;
    }
    expect(calls.some((c) => c.url.includes('slug=httpsgithubcomceliaelazamey-archcelapro2'))).toBe(true);
  });

  it('يسقط على VERCEL_TEAM_ID من البيئة عندما لا يُمرَّر teamId', async () => {
    const { fetchImpl, calls } = fakeVercel({
      states: ['QUEUED', 'READY'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
    });
    const previous = process.env.VERCEL_TEAM_ID;
    process.env.VERCEL_TEAM_ID = 'team_from_env';
    try {
      const result = await runDeploy({ sha: SHA, dryRun: false, pollMs: 0, teamId: '' }, deps(fetchImpl));
      expect(result).toMatchObject({ code: 0, reason: 'serving' });
    } finally {
      if (previous === undefined) delete process.env.VERCEL_TEAM_ID;
      else process.env.VERCEL_TEAM_ID = previous;
    }
    expect(calls.some((c) => c.url.includes('teamId=team_from_env'))).toBe(true);
  });

  it('نفاد المهلة أثناء البناء ⇒ 2 مع المعرّف', async () => {
    let t = 0;
    const { fetchImpl } = fakeVercel({
      states: ['BUILDING', 'BUILDING', 'BUILDING'],
      servingFirst: OLD_SHA,
      servingAfterReady: SHA,
    });
    const result = await runDeploy(
      { sha: SHA, dryRun: false, pollMs: 10, deadlineMs: 5 },
      deps(fetchImpl, { sleep: async () => { t += 10; }, now: () => t })
    );
    expect(result).toEqual({ code: 2, reason: 'deadline', id: 'dpl_test' });
  });

  it('--wait-ms يمنح تكامل Git فرصة التسليم قبل تجاوزه', async () => {
    let t = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/health')) {
        return Response.json({ ok: true, commitSha: t > 0 ? SHA : OLD_SHA });
      }
      throw new Error('no deploy expected while waiting');
    }) as typeof fetch;
    const result = await runDeploy(
      { sha: SHA, dryRun: false, pollMs: 10, waitMs: 60 } as Parameters<typeof runDeploy>[0],
      deps(fetchImpl, { sleep: async (ms: number) => { t += ms; }, now: () => t })
    );
    expect(result).toEqual({ code: 0, reason: 'already-serving' });
  });

  it('رفض Vercel (HTTP 429) ⇒ 1 برمز واضح', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/health')) return Response.json({ ok: true, commitSha: OLD_SHA });
      if (url.includes('/v9/projects/')) return Response.json({ link: { type: 'github', repoId: 1 } });
      return new Response('rate limited', { status: 429 });
    }) as typeof fetch;
    const lines: string[] = [];
    const result = await runDeploy(
      { sha: SHA, dryRun: false },
      deps(fetchImpl, { log: (l: string) => lines.push(l) })
    );
    expect(result).toEqual({ code: 1, reason: 'http-429' });
    expect(lines.join('\n')).toContain('HTTP 429');
  });
});

describe('vercelDeploy — مخرجات GitHub Actions', () => {
  it('يكتب deployed=true فقط حين خدم الإنتاج الـSHA فعلاً', async () => {
    const { writeGithubOutput } = await import('../tools/vercelDeploy.mjs');
    const { mkdtempSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'vd-'));
    const file = join(dir, 'out');

    writeGithubOutput({ code: 0, reason: 'already-serving' }, file);
    writeGithubOutput({ code: 0, reason: 'serving', id: 'dpl_a' }, file);
    writeGithubOutput({ code: 2, reason: 'serving-c5a0ff6' }, file);
    writeGithubOutput({ code: 0, reason: 'no-token' }, file);

    const lines = readFileSync(file, 'utf8').trim().split('\n');
    expect(lines.filter((l) => l.startsWith('deployed='))).toEqual([
      'deployed=true',
      'deployed=true',
      'deployed=false',
      'deployed=false',
    ]);
    expect(lines).toContain('deployment_id=dpl_a');
    // مسار فارغ = لا كتابة ولا انفجار.
    expect(() => writeGithubOutput({ code: 0, reason: 'serving' }, '')).not.toThrow();
  });
});
