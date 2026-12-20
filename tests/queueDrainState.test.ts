import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';

import { POST as drainPost } from '@/app/api/agent/queue/drain/route';

/**
 * `queueState` في استجابة التصريف — حارس ضد «الصفر الصامت».
 *
 * المجدول (`.github/workflows/queue-drain.yml`) يعمل كل ساعة (كان كل 10 دقائق حتى خفّفه قياس 2026-12-20)؛ لو عاد
 * `claimed: 0` دائماً بلا تمييز، لبدا الطابور المعطّل سليماً إلى الأبد.
 */

const ENV_SECRET = 'cron-secret-fixture-drain-state-1234';

const request = (headers: Record<string, string> = {}) =>
  new NextRequest('https://celasay.vercel.app/api/agent/queue/drain?limit=3', {
    method: 'POST',
    headers: { 'x-forwarded-for': '10.55.0.7', 'x-cron-secret': ENV_SECRET, ...headers },
  });

/** يوجّه الطلبات بحسب المسار الفعلي: فحص الجدول ثم السحب الذرّي. */
function stubFetch(mode: 'active' | 'pending' | 'network') {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (mode === 'network') throw new TypeError('fetch failed');

      if (url.includes('/rest/v1/offline_agent_queue')) {
        if (mode === 'pending') {
          return new Response(
            JSON.stringify({
              code: 'PGRST205',
              message: "Could not find the table 'public.offline_agent_queue' in the schema cache",
            }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' },
        });
      }
      if (url.includes('/rpc/claim_offline_jobs')) {
        return new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`unexpected-fetch: ${url}`);
    })
  );
  return calls;
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://drain.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_drain_fixture');
  vi.stubEnv('CRON_SECRET', ENV_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/agent/queue/drain — حالة الجدول معلنة', () => {
  it('جدول غير منشأ ⟵ queueState=pending-migration (لا صفر صامت)', async () => {
    stubFetch('pending');
    const res = await drainPost(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.queueState).toBe('pending-migration');
    expect(body.claimed).toBe(0);
  });

  it('جدول حاضر ⟵ queueState=active', async () => {
    stubFetch('active');
    const body = await (await drainPost(request())).json();
    expect(body.queueState).toBe('active');
    expect(body.claimed).toBe(0);
    expect(body.scope).toBe('global');
  });

  it('تعذّر الفحص ⟵ queueState=error صريح، والتصريف يبقى آمناً', async () => {
    stubFetch('network');
    const res = await drainPost(request());
    expect(res.status).toBe(200);
    expect((await res.json()).queueState).toBe('error');
  });

  it('الاستجابة خالية من الأسرار', async () => {
    stubFetch('active');
    const raw = await (await drainPost(request())).text();
    expect(raw).not.toContain(ENV_SECRET);
    expect(raw).not.toContain('sb_secret_drain_fixture');
  });
});

describe('المجدول يرفض الصفر الغامض', () => {
  const workflow = readFileSync('.github/workflows/queue-drain.yml', 'utf8');

  it('يقرأ queueState ويفشل حين لا يكون active', () => {
    expect(workflow).toContain('queueState');
    expect(workflow).toContain('if [ "$STATE" != "active" ]');
    expect(workflow).toContain('apply migration 20261211000000_offline_queue.sql');
  });

  it('يحمل مهلة سقف ولا يستدعي أي فعل خارجي', () => {
    expect(workflow).toContain('timeout-minutes: 5');
    expect(workflow).not.toMatch(/^\s*-?\s*uses:/m);
  });
});
