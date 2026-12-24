import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as agentPost } from '@/app/api/agent/route';
import { GET as healthGet } from '@/app/api/health/route';
import * as requireAuth from '@/lib/requireAuth';
import { approvePlan, planFingerprint, type PlanStep } from '@/lib/planVerifier';
import type { WorkspaceFile } from '@/types/arena';

/**
 * المرحلة 2 (§10) — سلوك بطاقة الخطة عند تفعيل `CELASAY_PLAN_CARD=on` في
 * بيئة اختبار (handler حقيقي + مزود مُموَّه)، بلا أي مساس بالإنتاج:
 * 1) اقتراح الخطة يعرض الخطوات قبل أي تنفيذ ولا ينفّذ شيئًا.
 * 2) التنفيذ باعتماد مطابق يُنفّذ الخطوات المعتمدة كما هي.
 * 3) تعديل الخطة بعد الاعتماد (أو اعتماد بلا خطوات) ⟵ صفر تنفيذ.
 * 4) إطفاء العلم ⟵ كل حقول الخطة تُتجاهل والمسار القديم حرفيًا.
 */

const FILES: WorkspaceFile[] = [
  {
    path: 'app.js',
    content: 'console.log(1)',
    originalContent: '',
    language: 'javascript',
    updatedAt: '2026-12-07T00:00:00.000Z',
  },
];

const STEPS: PlanStep[] = [
  { stepId: 's1', toolName: 'read_file', params: { path: 'app.js' }, dependsOn: [] },
];

function envelope(payload: unknown): Response {
  return Response.json({
    choices: [
      { message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } },
    ],
  });
}

const finalEnv = (content: string) => ({
  action: 'final',
  thinking: 'انتهيت',
  content,
  files: [],
  suggestions: [],
});

function queueFetch(queue: (() => Response)[]) {
  const bodies: string[] = [];
  const mock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
    bodies.push(String(init.body ?? ''));
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(next());
  });
  vi.stubGlobal('fetch', mock);
  return { mock, bodies };
}

let ipSeq = 0;
function post(body: Record<string, unknown>) {
  ipSeq += 1;
  return agentPost(
    new NextRequest('https://celasay.vercel.app/api/agent', {
      method: 'POST',
      headers: { 'x-forwarded-for': `10.99.0.${ipSeq}` },
      body: JSON.stringify(body),
    })
  );
}

const baseBody = () => ({
  prompt: 'لخص app.js',
  lang: 'ar',
  mode: 'agent',
  stream: false,
  files: FILES,
  apiSettings: { provider: 'openai', apiKey: 'user-test-key-loop-fixture' },
});

beforeEach(() => {
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: '00000000-0000-4000-8000-00000000aa02' },
    applyCookies: <T extends Response>(res: T): T => res,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('بطاقة الخطة في /api/agent — العلم مفعّل (on)', () => {
  it('planOnly: يُعيد الخطة وبصمتها ولا ينفّذ أي خطوة', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const { bodies } = queueFetch([
      () =>
        envelope(
          JSON.stringify({ steps: [{ tool: 'read_file', args: { path: 'app.js' } }] })
        ),
    ]);
    const res = await post({ ...baseBody(), planOnly: true });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      plan?: { steps: PlanStep[]; fingerprint: string };
      toolCalls?: unknown[];
    };
    expect(data.plan?.steps).toHaveLength(1);
    expect(data.plan?.steps[0].toolName).toBe('read_file');
    expect(data.plan?.fingerprint).toBe(planFingerprint(data.plan!.steps));
    // نداء مزود واحد فقط (الاقتراح) — لا دورات تنفيذ ولا نتائج أدوات.
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain('approved_plan_results');
    expect(data.toolCalls ?? []).toHaveLength(0);
  });

  it('تنفيذ باعتماد مطابق: الخطوات المعتمدة تُنفَّذ كما هي ثم التلخيص', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const { bodies } = queueFetch([() => envelope(finalEnv('نُفّذت الخطة المعتمدة'))]);
    const res = await post({
      ...baseBody(),
      planSteps: STEPS,
      planApproval: approvePlan(STEPS),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      content: string;
      toolCalls: { status: string }[];
    };
    expect(data.content).toBe('نُفّذت الخطة المعتمدة');
    expect(data.toolCalls).toHaveLength(1);
    expect(data.toolCalls[0].status).toBe('completed');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain('approved_plan_results');
  });

  it('خطة معدّلة بعد الاعتماد: صفر تنفيذ وصفر نداءات مزود', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const { bodies } = queueFetch([]);
    const tampered: PlanStep[] = [{ ...STEPS[0], params: { path: 'other.js' } }];
    const res = await post({
      ...baseBody(),
      planSteps: tampered,
      planApproval: approvePlan(STEPS),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; toolCalls: unknown[] };
    expect(data.content).toContain('غير مطابق لنسخة الخطة الحالية');
    expect(data.toolCalls).toHaveLength(0);
    expect(bodies).toHaveLength(0);
  });

  it('اعتماد بلا خطوات مرفقة: صفر تنفيذ (لا خطة موثقة ⟵ لا تنفيذ)', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const { bodies } = queueFetch([]);
    const res = await post({ ...baseBody(), planApproval: { fingerprint: 'anything000000' } });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; toolCalls: unknown[] };
    expect(data.content).toContain('غير مطابق لنسخة الخطة الحالية');
    expect(data.toolCalls).toHaveLength(0);
    expect(bodies).toHaveLength(0);
  });
});

describe('بطاقة الخطة — العلم مطفأ: المسار القديم حرفيًا', () => {
  it('planOnly يُتجاهل: الحلقة التفاعلية تنفّذ tool_call كالمعتاد', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', '');
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }),
      () => envelope(finalEnv('مسار قديم يعمل')),
    ]);
    const res = await post({ ...baseBody(), planOnly: true });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; plan?: unknown };
    expect(data.content).toBe('مسار قديم يعمل');
    expect(data.plan).toBeUndefined();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toContain('tool_result');
  });

  it('حقول الخطة تُتجاهل مع العلم المطفأ مهما وُجدت', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', '');
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'read_file', args: { path: 'app.js' } }),
      () => envelope(finalEnv('تجاهل كامل للخطة')),
    ]);
    const res = await post({
      ...baseBody(),
      planSteps: STEPS,
      planApproval: approvePlan(STEPS),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string };
    expect(data.content).toBe('تجاهل كامل للخطة');
    expect(bodies[1]).toContain('tool_result');
    expect(bodies.join('')).not.toContain('approved_plan_results');
  });
});

describe('/api/health — إعلان حالة العلم للعميل', () => {
  it('on ⟵ planCardEnabled=true', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const res = await healthGet(new NextRequest('http://localhost/api/health'));
    const data = (await res.json()) as { checks: { planCardEnabled?: boolean } };
    expect(data.checks.planCardEnabled).toBe(true);
  });

  it('بلا العلم ⟵ planCardEnabled=false', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', '');
    const res = await healthGet(new NextRequest('http://localhost/api/health'));
    const data = (await res.json()) as { checks: { planCardEnabled?: boolean } };
    expect(data.checks.planCardEnabled).toBe(false);
  });
});

describe('بطاقة الخطة — مدخلات مشوهة عند التفعيل (G3: fail-safe)', () => {
  it('عنصر مشوّه واحد في planSteps يُسقط الخطة كلها: صفر تنفيذ وصفر نداءات مزود', async () => {
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const { bodies } = queueFetch([]);
    const res = await post({
      ...baseBody(),
      planSteps: [STEPS[0], { stepId: 's2', toolName: 42, params: {} }],
      planApproval: approvePlan(STEPS),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; toolCalls: unknown[] };
    expect(data.content).toContain('غير مطابق لنسخة الخطة الحالية');
    expect(data.toolCalls).toHaveLength(0);
    expect(bodies).toHaveLength(0);
  });

  it('أداة خارج سجل LOOP_TOOLS تُرفض عند حدّ الـRoute نفسه: صفر تنفيذ وصفر نداءات مزود', async () => {
    // عقد الطبقات: readApprovedSteps يشترط toolName ∈ LOOP_TOOLS فيسقط
    // الخطة كلها قبل المحرك — أشد أمانًا من مسار unknown-tool الداخلي.
    vi.stubEnv('CELASAY_PLAN_CARD', 'on');
    const { bodies } = queueFetch([]);
    const ghostSteps: PlanStep[] = [
      { stepId: 'g1', toolName: 'ghost_tool_xyz', params: {}, dependsOn: [] },
    ];
    const res = await post({
      ...baseBody(),
      planSteps: ghostSteps,
      planApproval: approvePlan(ghostSteps),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { content: string; toolCalls: unknown[] };
    expect(data.content).toContain('غير مطابق لنسخة الخطة الحالية');
    expect(data.toolCalls).toHaveLength(0);
    expect(bodies).toHaveLength(0);
  });
});
