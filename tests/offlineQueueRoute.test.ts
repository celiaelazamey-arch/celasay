import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

import { POST as agentPost } from '@/app/api/agent/route';
import { POST as drainPost } from '@/app/api/agent/queue/drain/route';
import * as requireAuth from '@/lib/requireAuth';

/**
 * التكامل الفعلي: نفاد الحصة ⟵ 202 بمهمة مؤجلة، ومنع التكرار عبر المفتاح،
 * ثم تصريف الطابور عبر المعالج المحمي.
 */

const USER = '00000000-0000-4000-8000-00000000ab01';
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

interface Call {
  url: string;
  init?: RequestInit;
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response | null) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const res = handler(url, init);
      if (!res) throw new Error(`unexpected-fetch: ${url}`);
      return Promise.resolve(res);
    })
  );
  return calls;
}

const quotaResponse = () => Response.json({ error: { message: 'rate limited' } }, { status: 429 });

const llmOk = () =>
  Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({ thinking: 'ok', content: 'إجابة منفَّذة بعد التأجيل', files: [], suggestions: [] }),
        },
      },
    ],
  });

const agentRequest = (body: Record<string, unknown>) =>
  new NextRequest('https://celasay.vercel.app/api/agent', {
    method: 'POST',
    headers: { 'x-forwarded-for': '10.77.1.9' },
    body: JSON.stringify({
      lang: 'ar',
      mode: 'agent',
      prompt: 'اكتب لي ملخصاً عن طابور المهام غير المتصل',
      apiSettings: { provider: 'openai', apiKey: 'user-test-key-queue-fixture' },
      ...body,
    }),
  });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://queue.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test');
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: USER },
    applyCookies: <T extends Response>(res: T): T => res,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('/api/agent — الحفظ التلقائي عند نفاد الحصة', () => {
  it('ست 429 من المزوّد ⟵ 202 مع jobId ومعرف تكرار', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'queue.supabase.co') {
        if (url.includes('/rpc/match_response_cache')) return Response.json([]);
        if (url.includes('/rest/v1/response_cache?')) return Response.json([]);
        if (url.includes('/rest/v1/offline_agent_queue?on_conflict='))
          return Response.json([{ id: 'job-42' }]);
        return Response.json([]);
      }
      return quotaResponse();
    });

    const res = await agentPost(agentRequest({}));
    expect(res.status).toBe(202);
    const data = (await res.json()) as {
      queued: boolean;
      jobId: string;
      status: string;
      fallbackReason: string;
    };
    expect(data.queued).toBe(true);
    expect(data.jobId).toBe('job-42');
    expect(data.status).toBe('queued');
    expect(data.fallbackReason).toBe('upstream-http-429');

    const insert = calls.find((c) => c.url.includes('/rest/v1/offline_agent_queue?on_conflict='));
    expect(insert?.init?.method).toBe('POST');
    const body = JSON.parse(String(insert!.init!.body)) as { payload: Record<string, unknown> };
    // لا مفتاح API في القاعدة إطلاقاً:
    expect(JSON.stringify(body)).not.toContain('apiKey');
    expect(JSON.stringify(body)).not.toContain('user-test-key-queue-fixture');
    expect(body.payload.prompt).toContain('طابور المهام');
  });

  it('إعادة الطلب نفسه لا تُنشئ مهمة ثانية (نفس المفتاح المشتقّ)', async () => {
    const keys: string[] = [];
    stubFetch((url, init) => {
      if (hostOf(url) === 'queue.supabase.co') {
        if (url.includes('/rest/v1/offline_agent_queue?on_conflict=')) {
          keys.push((JSON.parse(String(init?.body)) as { idempotency_key: string }).idempotency_key);
          return Response.json(keys.length === 1 ? [{ id: 'job-1' }] : []);
        }
        if (url.includes('/rest/v1/offline_agent_queue?')) return Response.json([{ id: 'job-1' }]);
        return Response.json([]);
      }
      return quotaResponse();
    });

    const first = await agentPost(agentRequest({}));
    const second = await agentPost(agentRequest({}));

    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(((await second.json()) as { deduplicated: boolean }).deduplicated).toBe(true);
  });

  it('الميزانية: تقدير فوق السقف ⟵ 422 بالتقدير المعروض، بلا مزوّد وبلا إدراج', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'queue.supabase.co') return Response.json([]);
      return quotaResponse();
    });

    const res = await agentPost(
      agentRequest({ prompt: `اكتب مطولاً ${'س'.repeat(6_000)}`, budgetCapUnits: 1 })
    );
    expect(res.status).toBe(422);
    const data = (await res.json()) as {
      error: string;
      estimatedUnits: number;
      capUnits: number;
      basis: string;
    };
    expect(data.error).toBe('budget-exceeded');
    expect(data.capUnits).toBe(1);
    expect(data.estimatedUnits).toBeGreaterThan(1);
    expect(data.basis).toContain('تقدير داخلي');
    // الرفض قبل الحرق: لا اتصال بمزوّد ولا مهمة في الطابور.
    expect(calls.some((c) => hostOf(c.url) === 'api.openai.com')).toBe(false);
    expect(calls.some((c) => c.url.includes('/rest/v1/offline_agent_queue'))).toBe(false);
  });

  it('الميزانية: 202 يحمل التقدير والسقف ويحجز في الدفتر', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'queue.supabase.co') {
        if (url.includes('/rpc/match_response_cache')) return Response.json([]);
        if (url.includes('/rest/v1/response_cache?')) return Response.json([]);
        if (url.includes('/rest/v1/offline_agent_queue?on_conflict='))
          return Response.json([{ id: 'job-42' }]);
        return Response.json([]);
      }
      return quotaResponse();
    });

    const res = await agentPost(agentRequest({}));
    expect(res.status).toBe(202);
    const data = (await res.json()) as {
      budget: { estimatedUnits: number; capUnits: number; reservedRecorded: boolean };
    };
    expect(data.budget.estimatedUnits).toBeGreaterThanOrEqual(1);
    expect(data.budget.capUnits).toBe(200);
    expect(data.budget.reservedRecorded).toBe(true);

    const ledger = calls.find((c) => c.url.includes('/rest/v1/agent_spend_ledger'));
    expect(ledger).toBeTruthy();
    const ledgerBody = JSON.parse(String(ledger!.init?.body)) as Record<string, unknown>;
    expect(ledgerBody).toMatchObject({
      user_id: USER,
      job_id: 'job-42',
      kind: 'reserved',
      cap_units: 200,
      basis: 'reserved-at-enqueue',
    });

    const insert = calls.find((c) => c.url.includes('/rest/v1/offline_agent_queue?on_conflict='));
    const insertBody = JSON.parse(String(insert!.init!.body)) as {
      payload: { budget?: { estimatedUnits: number; capUnits: number } };
    };
    expect(insertBody.payload.budget).toMatchObject({ capUnits: 200 });
    expect(insertBody.payload.budget!.estimatedUnits).toBe(data.budget.estimatedUnits);
  });

  it('طلب فيه بيانات شخصية لا يُخزَّن في الطابور (يعود للمحرك المدمج)', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'queue.supabase.co') return Response.json([]);
      return quotaResponse();
    });

    const res = await agentPost(agentRequest({ prompt: 'راسلني على test.user@example.com بشأن الفاتورة' }));
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('/rest/v1/offline_agent_queue'))).toBe(false);
  });

  it('البثّ الحي لا يُؤجَّل، وإلغاء المستخدم يمنع الحفظ صراحةً', async () => {
    const calls = stubFetch((url) => {
      if (hostOf(url) === 'queue.supabase.co') return Response.json([]);
      return quotaResponse();
    });

    const res = await agentPost(agentRequest({ queueOnQuotaExhausted: false }));
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes('/rest/v1/offline_agent_queue'))).toBe(false);
  });
});

describe('POST /api/agent/queue/drain — معالج التصريف', () => {
  const drainRequest = (headers: Record<string, string> = {}) =>
    new NextRequest('https://celasay.vercel.app/api/agent/queue/drain?limit=3', {
      method: 'POST',
      headers,
    });

  it('بمفتاح Cron: تصريف كامل بلا حصر مستخدم، مع تحديث الحالة والنتيجة', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret-fixture-123456');
    // المهمة المؤجلة تُنفَّذ بمزوّد الخادم المهيّأ فقط (لا BYOK مخزَّن):
    vi.stubEnv('OPENAI_API_KEY', 'server-test-key-queue');
    const calls = stubFetch((url) => {
      if (url.includes('/rpc/claim_offline_jobs'))
        return Response.json([
          {
            id: 'job-1',
            user_id: USER,
            idempotency_key: 'k'.repeat(16),
            payload: { prompt: 'اكتب ملخصاً', lang: 'ar', mode: 'direct', modelId: 'auto' },
            status: 'processing',
            attempts: 1,
            max_attempts: 3,
            last_error: null,
            result_text: null,
            created_at: '2026-12-07T00:00:00Z',
            updated_at: '2026-12-07T00:00:00Z',
          },
        ]);
      if (url.includes('/rest/v1/offline_agent_queue?id=eq.')) return new Response(null, { status: 204 });
      if (hostOf(url) === 'api.openai.com') return llmOk();
      return null;
    });

    const res = await drainPost(drainRequest({ authorization: 'Bearer cron-secret-fixture-123456' }));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { scope: string; claimed: number; completed: number };
    expect(data.scope).toBe('global');
    expect(data.claimed).toBe(1);
    expect(data.completed).toBe(1);

    const claimCall = calls.find((c) => c.url.includes('/rpc/claim_offline_jobs'));
    expect(JSON.parse(String(claimCall!.init!.body))).toEqual({ p_limit: 3, p_user_id: null });
    const patch = calls.find((c) => c.url.includes('/rest/v1/offline_agent_queue?id=eq.'));
    expect(JSON.parse(String(patch!.init!.body)).status).toBe('completed');
  });

  it('الميزانية: تصريف ناجح ⟵ تسوية settled بتقدير المهمة المخزّن', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret-fixture-123456');
    vi.stubEnv('OPENAI_API_KEY', 'server-test-key-queue');
    const calls = stubFetch((url) => {
      if (url.includes('/rpc/claim_offline_jobs'))
        return Response.json([
          {
            id: 'job-7',
            user_id: USER,
            idempotency_key: 'k'.repeat(16),
            payload: {
              prompt: 'اكتب ملخصاً',
              lang: 'ar',
              mode: 'direct',
              modelId: 'auto',
              budget: { estimatedUnits: 7, capUnits: 200 },
            },
            status: 'processing',
            attempts: 1,
            max_attempts: 3,
            last_error: null,
            result_text: null,
            created_at: '2026-12-07T00:00:00Z',
            updated_at: '2026-12-07T00:00:00Z',
          },
        ]);
      if (url.includes('/rest/v1/agent_spend_ledger')) return new Response(null, { status: 201 });
      if (url.includes('/rest/v1/offline_agent_queue?id=eq.')) return new Response(null, { status: 204 });
      if (hostOf(url) === 'queue.supabase.co') return Response.json([]);
      if (hostOf(url) === 'api.openai.com') return llmOk();
      return null;
    });

    const res = await drainPost(drainRequest({ authorization: 'Bearer cron-secret-fixture-123456' }));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { claimed: number; completed: number };
    expect(data).toMatchObject({ claimed: 1, completed: 1 });

    const ledger = calls.find((c) => c.url.includes('/rest/v1/agent_spend_ledger'));
    expect(ledger).toBeTruthy();
    const body = JSON.parse(String(ledger!.init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      user_id: USER,
      job_id: 'job-7',
      kind: 'settled',
      units: 7,
      estimated_units: 7,
      cap_units: 200,
      basis: 'queue-estimate',
    });
  });

  it('بمستخدم موثَّق: التصريف محصور في مهامه', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret-fixture-123456');
    const calls = stubFetch((url) => {
      if (url.includes('/rpc/claim_offline_jobs')) return Response.json([]);
      return null;
    });

    const res = await drainPost(drainRequest());
    expect(res.status).toBe(200);
    const data = (await res.json()) as { scope: string; claimed: number };
    expect(data.scope).toBe('user');
    expect(data.claimed).toBe(0);
    const claimCall = calls.find((c) => c.url.includes('/rpc/claim_offline_jobs'));
    expect((JSON.parse(String(claimCall!.init!.body)) as { p_user_id: string }).p_user_id).toBe(USER);
  });

  it('فشل claim يعيد 503 ويسجّله بدل ok:true مع claimed:0', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret-fixture-123456');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch((url) => {
      if (url.includes('/rpc/claim_offline_jobs')) {
        return Response.json({ error: 'claim unavailable' }, { status: 503 });
      }
      if (url.includes('/rest/v1/offline_agent_queue')) return Response.json([]);
      return null;
    });

    const res = await drainPost(
      drainRequest({ authorization: 'Bearer cron-secret-fixture-123456' })
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, error: 'queue-claim-failed' });
    expect(log).toHaveBeenCalled();
  });

  it('بمفتاح cron خاطئ أو بلا هوية: 401 ولا تصريف', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret-fixture-123456');
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: 'unauthorized' }, { status: 401 }),
    });
    const calls = stubFetch(() => null);

    const res = await drainPost(drainRequest({ authorization: 'Bearer wrong-secret' }));
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('بلا إعداد Supabase: 503 صريح بدل نجاح كاذب', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    stubFetch(() => null);
    const res = await drainPost(drainRequest());
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('queue-not-configured');
  });
});
