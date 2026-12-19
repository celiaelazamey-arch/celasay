// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { POST as agentPost } from '../src/app/api/agent/route';
import { GET as githubGet } from '../src/app/api/github/route';
import { POST as vercelPost } from '../src/app/api/vercel/route';
import { resolveVercelStatus } from '../src/lib/vercelStatus';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

function makeJsonRequest(url: string, body: unknown, ip = '10.0.0.1'): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': ip,
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
    },
    body: JSON.stringify(body),
  });
}

describe('API Routes Integration (signed-in user)', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_TOKEN', '');
    vi.stubEnv('VERCEL_TEAM_ID', '');
    vi.stubEnv('VERCEL_TEAM_SLUG', '');
    vi.stubEnv('VERCEL_PROJECT_ID', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    // الموافقة صارت رمزًا موقّعًا من الخادم، فالأسرار تُهيّأ لكل الاختبارات.
    // سرّ عالي الإنتروبيا مشتق وقت التشغيل: المكتبة ترفض المكرر
    // (`'c'.repeat(32)`) لأن إنتروبياه 32 بت، والنصّ الثابت الذي يشبه سرًّا
    // الحقيقي يُصنَّف بيانات اعتماد مضمَّنة في الكود.
    vi.stubEnv(
      'DEPLOY_CONSENT_SECRET',
      createHash('sha256').update('celasay/deploy-consent/test-fixture/v1').digest('base64url')
    );
    vi.stubEnv('VERCEL_DEPLOY_HALTED', '');
    stubSupabaseAuth('valid');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe('/api/agent', () => {
    it('rejects malformed JSON body with 400', async () => {
      const req = new NextRequest('http://localhost/api/agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '10.0.0.10',
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
        },
        body: '{not-valid-json',
      });
      const res = await agentPost(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe('invalid-json');
    });

    it('rejects empty prompt with 400', async () => {
      const req = makeJsonRequest('http://localhost/api/agent', { prompt: '   ' }, '10.0.0.2');
      const res = await agentPost(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });

    it('returns simulated response when using builtin model without external keys', async () => {
      const req = makeJsonRequest(
        'http://localhost/api/agent',
        {
          prompt: 'Build a landing page',
          modelId: 'arena-builtin',
          files: [],
        },
        '10.0.0.3'
      );
      const res = await agentPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.simulated).toBe(true);
    });
  });

  describe('/api/vercel', () => {
    it('POST deploy من مستخدم عادي ⟵ 403 forbidden (التفويض يسبق الموافقة)', async () => {
      // العقد تغيّر بقصد: النشر الإنتاجي لا يُنفَّذ بلا موافقة بشرية في الطلب،
      // والموافقة تُفحص **قبل** وجود أي توكن. الحالة القديمة (200 مع
      // configured:false) كانت تعني أن طلب نشرٍ مرّ بلا اعتراض.
      const req = makeJsonRequest('http://localhost/api/vercel', { action: 'deploy' }, '10.0.0.5');
      const res = await vercelPost(req);
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toBe('forbidden');
    });

    it('مشرف + موافقة موقّعة، بلا توكن ⟵ 200 configured:false (الحالة الصادقة)', async () => {
      vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
      const sha = 'a'.repeat(40);
      const consentRes = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'consent', sha }, '10.0.0.60')
      );
      const { consent } = await consentRes.json();
      const req = makeJsonRequest(
        'http://localhost/api/vercel',
        { action: 'deploy', sha, consent },
        '10.0.0.6'
      );
      const res = await vercelPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.connected).toBe(false);
      expect(data.configured).toBe(false);
    });

    it('denies non-admin users from deploying or reading status with the server VERCEL_TOKEN', async () => {
      vi.stubEnv('VERCEL_TOKEN', 'srv-vercel-secret');
      vi.stubEnv('ADMIN_USER_IDS', '00000000-0000-4000-8000-000000000099');
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/auth/v1/user')) {
          return Response.json(TEST_USER);
        }
        throw new Error(`Unexpected outbound fetch: ${String(input)}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      const deployRes = await vercelPost(
        makeJsonRequest(
          'http://localhost/api/vercel',
          { action: 'deploy', confirm: 'deploy-to-production' },
          '10.0.0.6'
        )
      );
      expect(deployRes.status).toBe(403);
      expect((await deployRes.json()).error).toBe('forbidden');

      const statusRes = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.7')
      );
      expect(statusRes.status).toBe(403);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('returns configured, state, and url at top level for resolveVercelStatus when admin checks status', async () => {
      vi.stubEnv('VERCEL_TOKEN', 'srv-vercel-secret');
      vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/v1/user')) return Response.json(TEST_USER);
        if (url.includes('/v2/user')) return Response.json({ user: { username: 'celia' } });
        if (url.includes('/v9/projects')) return Response.json({ projects: [{ id: 'p1', name: 'celasay', framework: 'nextjs' }] });
        if (url.includes('/v6/deployments')) {
          return Response.json({
            deployments: [
              { uid: 'd1', name: 'celasay', url: 'celasay.vercel.app', state: 'READY', created: 1700000000 },
            ],
          });
        }
        return new Response('', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const res = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.8')
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.connected).toBe(true);
      expect(data.configured).toBe(true);
      expect(data.state).toBe('READY');
      expect(data.url).toBe('https://celasay.vercel.app');
      expect(resolveVercelStatus(data, 'en').isLive).toBe(true);
    });

    it('rejects invalid teamId or projectId scope parameters with 400', async () => {
      const scopeUser = { ...TEST_USER, id: '00000000-0000-4000-8000-000000000101' };
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json(scopeUser))
      );
      const badTeam = await vercelPost(
        makeJsonRequest(
          'http://localhost/api/vercel',
          { action: 'status', teamId: 'team/../evil?x=1' },
          '10.0.0.11'
        )
      );
      expect(badTeam.status).toBe(400);
      expect((await badTeam.json()).error).toBe('invalid-scope-param');

      const badProj = await vercelPost(
        makeJsonRequest(
          'http://localhost/api/vercel',
          { action: 'status', projectId: 'prj bad!' },
          '10.0.0.12'
        )
      );
      expect(badProj.status).toBe(400);
      expect((await badProj.json()).error).toBe('invalid-scope-param');
    });

    it('scopes requests by teamId/slug, filters production deployments to celasay, and detects duplicate projects', async () => {
      const adminUser = { ...TEST_USER, id: '00000000-0000-4000-8000-000000000102' };
      vi.stubEnv('VERCEL_TOKEN', 'srv-vercel-secret');
            // الـslug ليس teamId: يجب ألّا يظهر `teamId=celasay-team` في أي طلب.
      // كان `SCOPE_ID_RE` يقبل الـslug (والقيمة المشوّهة) فيمرّرهما teamId.
      vi.stubEnv('VERCEL_TEAM_ID', 'celasay-team');
      vi.stubEnv('ADMIN_USER_IDS', adminUser.id);
      const requestedUrls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          requestedUrls.push(url);
          if (url.includes('/auth/v1/user')) return Response.json(adminUser);
          if (url.includes('/v2/user')) return Response.json({ user: { username: 'cela', limited: false } });
          if (url.includes('/v9/projects')) {
            return Response.json({
              projects: [
                { id: 'prj_primary', name: 'celasay', framework: 'nextjs', link: { repoId: 1482187308 } },
                { id: 'prj_dup', name: 'celasay-m63k', framework: 'nextjs', link: { repoId: '1482187308' } },
              ],
            });
          }
          if (url.includes('/v6/deployments')) {
            return Response.json({
              deployments: [
                {
                  uid: 'd_prod',
                  name: 'celasay',
                  url: 'celasay.vercel.app',
                  readyState: 'READY',
                  target: 'production',
                  meta: { githubCommitSha: '5C48CE68DF3FEE7EE2AD3ED21FB95C54AFEE6D2F' },
                  created: 1700000000,
                },
              ],
            });
          }
          return new Response('', { status: 404 });
        })
      );

      const res = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.13')
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.projectId).toBe('prj_primary');
      expect(data.duplicateProjects).toEqual(['celasay-m63k']);
      expect(data.commitSha).toBe('5c48ce68df3fee7ee2ad3ed21fb95c54afee6d2f');
      expect(data.state).toBe('READY');

      // كان هذا الاختبار يطالب بـ`slug=celasay-team` — لكن الشيفرة لا تُرسل
      // `slug` إطلاقًا، بل `teamId=`. كانت تمرّ لأن القيمة المشوّهة تمرّ من
      // SCOPE_ID_RE كأنها معرّف فريق، فيُبنى `teamId=httpsgithubcom…` ويُقارن
      // بـ`slug=…` فلا يتطابق... إلا أن الفحص كان يقع على رابط آخر. القاعدة
      // الصحيحة الآن: slug لا يُرسل كـteamId، ولا يُرسل teamId إطلاقًا هنا
      // لأن القيمة slug لا معرّف.
      const projUrl = requestedUrls.find((u) => u.includes('/v9/projects'))!;
      expect(projUrl).not.toContain('teamId=');
      expect(projUrl).not.toContain('slug=');
      const depUrl = requestedUrls.find((u) => u.includes('/v6/deployments'))!;
      expect(depUrl).toContain('projectId=prj_primary');
      expect(depUrl).toContain('target=production');
      expect(depUrl).not.toContain('teamId=');
      expect(depUrl).not.toContain('slug=');
    });

    it('surfaces honest errors for scope-access-denied, limited empty projects, project-not-found, and no-deployments', async () => {
      const errUser = { ...TEST_USER, id: '00000000-0000-4000-8000-000000000103' };
      vi.stubEnv('VERCEL_TOKEN', 'srv-vercel-secret');
      vi.stubEnv('ADMIN_USER_IDS', errUser.id);

      // 1) 403 on /v9/projects
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(errUser);
          if (url.includes('/v2/user')) return Response.json({ user: { username: 'cela', limited: true } });
          if (url.includes('/v9/projects')) return new Response('forbidden', { status: 403 });
          return new Response('', { status: 404 });
        })
      );
      const denied = await (
        await vercelPost(makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.14'))
      ).json();
      expect(denied.configured).toBe(false);
      expect(denied.error).toBe('scope-access-denied');
      expect(denied.limited).toBe(true);

      // 2) empty projects list (limited token)
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(errUser);
          if (url.includes('/v2/user')) return Response.json({ user: { username: 'cela', limited: true } });
          if (url.includes('/v9/projects')) return Response.json({ projects: [] });
          throw new Error(`Should not fetch deployments when no project matched: ${url}`);
        })
      );
      const empty = await (
        await vercelPost(makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.15'))
      ).json();
      expect(empty.configured).toBe(false);
      expect(empty.error).toBe('no-accessible-projects');

      // 3) projects exist, none matching celasay / repoId
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(errUser);
          if (url.includes('/v2/user')) return Response.json({ user: { username: 'cela' } });
          if (url.includes('/v9/projects')) return Response.json({ projects: [{ id: 'p_other', name: 'other-app', framework: 'vite' }] });
          throw new Error(`Unexpected fetch: ${url}`);
        })
      );
      const notFound = await (
        await vercelPost(makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.16'))
      ).json();
      expect(notFound.error).toBe('project-not-found');

      // 4) project exists, 403 on /v6/deployments
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(errUser);
          if (url.includes('/v2/user')) return Response.json({ user: { username: 'cela' } });
          if (url.includes('/v9/projects')) return Response.json({ projects: [{ id: 'p1', name: 'celasay', framework: 'nextjs' }] });
          if (url.includes('/v6/deployments')) return new Response('forbidden', { status: 403 });
          return new Response('', { status: 404 });
        })
      );
      const depDenied = await (
        await vercelPost(makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.17'))
      ).json();
      expect(depDenied.configured).toBe(false);
      expect(depDenied.error).toBe('scope-access-denied');

      // 5) project exists, zero production deployments
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(errUser);
          if (url.includes('/v2/user')) return Response.json({ user: { username: 'cela' } });
          if (url.includes('/v9/projects')) return Response.json({ projects: [{ id: 'p1', name: 'celasay', framework: 'nextjs' }] });
          if (url.includes('/v6/deployments')) return Response.json({ deployments: [] });
          return new Response('', { status: 404 });
        })
      );
      const noDeps = await (
        await vercelPost(makeJsonRequest('http://localhost/api/vercel', { action: 'status' }, '10.0.0.18'))
      ).json();
      expect(noDeps.configured).toBe(true);
      expect(noDeps.error).toBe('no-deployments');
    });

    it('sends vercel.json-aligned build/install commands, teamId, and project when deploying', async () => {
      const deployUser = { ...TEST_USER, id: '00000000-0000-4000-8000-000000000104' };
      vi.stubEnv('ADMIN_USER_IDS', deployUser.id);
      let capturedUrl = '';
      let capturedBody: Record<string, unknown> = {};
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(deployUser);
          if (url.includes('/v13/deployments')) {
            capturedUrl = url;
            capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
            return Response.json({ id: 'dpl_123', url: 'celasay-abc.vercel.app', readyState: 'QUEUED' });
          }
          return new Response('', { status: 404 });
        })
      );

      const sha = 'b'.repeat(40);
      const consentRes = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'consent', sha }, '10.0.0.180')
      );
      const { consent } = await consentRes.json();
      const res = await vercelPost(
        makeJsonRequest(
          'http://localhost/api/vercel',
          {
            action: 'deploy',
            sha,
            consent,
            token: 'user-transient-token',
            teamId: 'team_abc123',
            projectId: 'prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR',
          },
          '10.0.0.19'
        )
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.deployed).toBe(true);
      expect(data.url).toBe('https://celasay-abc.vercel.app');
      expect(capturedUrl).toContain('teamId=team_abc123');
      expect(capturedBody.project).toBe('prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR');
      expect(capturedBody.projectSettings).toEqual({
        framework: 'nextjs',
        buildCommand: 'npm run build',
        installCommand: 'npm ci',
      });
    });

    it('returns 401 when Vercel rejects the token and 502 on network failure', async () => {
      const authErrUser = { ...TEST_USER, id: '00000000-0000-4000-8000-000000000105' };
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(authErrUser);
          return Response.json({ error: { message: 'Invalid token' } }, { status: 401 });
        })
      );
      const unauth = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status', token: 'bad' }, '10.0.0.20')
      );
      expect(unauth.status).toBe(401);
      expect((await unauth.json()).connected).toBe(false);

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/auth/v1/user')) return Response.json(authErrUser);
          throw new Error('ECONNRESET');
        })
      );
      const netErr = await vercelPost(
        makeJsonRequest('http://localhost/api/vercel', { action: 'status', token: 'tok' }, '10.0.0.21')
      );
      expect(netErr.status).toBe(502);
      expect((await netErr.json()).error).toBe('vercel-unreachable');
    });
  });

  describe('/api/github', () => {
    it('rejects dot and parent-traversal repo slugs before calling GitHub API', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/auth/v1/user')) {
          return Response.json(TEST_USER);
        }
        throw new Error(`Unexpected GitHub fetch: ${String(input)}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      for (const bad of ['../users', './users', 'owner/..', 'owner/.', '../..']) {
        const req = new NextRequest(
          `http://localhost/api/github?repo=${encodeURIComponent(bad)}`,
          {
            headers: {
              Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
              'x-forwarded-for': '10.0.0.9',
            },
          }
        );
        const res = await githubGet(req);
        expect(res.status, bad).toBe(400);
        expect((await res.json()).error).toBe('invalid-repo-param');
      }
    });
  });
});
