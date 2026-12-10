import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { GET as healthGet } from '@/app/api/health/route';
import { GET as subsystemsGet } from '@/app/api/health/subsystems/route';
import { resetSubsystemStateCache } from '@/lib/subsystemStatus';
import { resetCacheMetrics } from '@/lib/agentMetrics';
import { recordConnectorMetric, resetConnectorMetrics } from '@/lib/connectorMetrics';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

/**
 * دمج المراقبة في `/api/health` والمسار المحمي `/api/health/subsystems`.
 *
 * المحور: الفحص العام يعرض **حالات** فقط (بلا أعداد) ويبقى بلا مصادقة؛ الأعداد
 * والتنبيهات محصورة في المسار العميق/المحمي. وقبل الترحيلين تُعلن الحالة
 * `pending-migration` بصراحة مع صفر تنبيهات.
 */

const CRON_SECRET = 'cron-secret-fixture-1234567890';

type TableMode = 'present' | 'missing' | 'error';

interface StubOptions {
  cacheTable?: TableMode;
  queueTable?: TableMode;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function stubFetch(options: StubOptions = {}) {
  const calls: string[] = [];
  const tableResponse = (mode: TableMode, table: string) => {
    if (mode === 'missing') {
      return json(
        {
          code: 'PGRST205',
          message: `Could not find the table 'public.${table}' in the schema cache`,
        },
        404
      );
    }
    if (mode === 'error') return json({ message: 'boom' }, 500);
    return json([], 200, { 'Content-Range': '0-0/0' });
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/auth/v1/user')) return json(TEST_USER);
      if (url.includes('/auth/v1/health')) return new Response('ok', { status: 200 });
      if (url.includes('/rest/v1/response_cache')) {
        return tableResponse(options.cacheTable ?? 'present', 'response_cache');
      }
      if (url.includes('/rest/v1/offline_agent_queue')) {
        return tableResponse(options.queueTable ?? 'present', 'offline_agent_queue');
      }
      throw new Error(`unexpected-fetch: ${url}`);
    })
  );
  return calls;
}

const healthRequest = (url = 'http://localhost/api/health') =>
  new NextRequest(url, { headers: { 'x-forwarded-for': '10.9.0.1' } });

const subsystemsRequest = (headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/health/subsystems', {
    method: 'GET',
    headers: { 'x-forwarded-for': '10.9.0.2', ...headers },
  });

beforeEach(() => {
  resetSubsystemStateCache();
  resetCacheMetrics();
  resetConnectorMetrics();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://probe.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_probe_fixture');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('ADMIN_USER_IDS', '');
  vi.stubEnv('CRON_SECRET', '');
  vi.stubEnv('SENTINEL_SECRET', '');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  vi.stubEnv('KV_REST_API_URL', '');
  vi.stubEnv('KV_REST_API_TOKEN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetSubsystemStateCache();
});

describe('GET /api/health — لوحة الأنظمة الفرعية (عامة، حالات فقط)', () => {
  it('يعرض الحالات بلا مصادقة ويتجاهل الأعداد', async () => {
    stubFetch({ cacheTable: 'missing', queueTable: 'missing' });
    const res = await healthGet(healthRequest());
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.ok).toBe(true);
    expect(data.subsystems).toEqual({
      piiGuard: 'active',
      semanticMemory: 'pending-migration',
      offlineQueue: 'pending-migration',
      metrics: 'memory',
      connectors: 'no-data',
    });
    expect(['active', 'no-data', 'degraded']).toContain(data.subsystems.connectors);
    // لا أعداد ولا تنبيهات في الفحص العام.
    expect(data.metrics).toBeUndefined();
    expect(data.alerts).toBeUndefined();
    expect(JSON.stringify(data.subsystems)).not.toMatch(/\d/);
  });

  it('حين يكون الجدولان منشأين تُعلن الحالة active', async () => {
    stubFetch({ cacheTable: 'present', queueTable: 'present' });
    const data = await (await healthGet(healthRequest())).json();
    expect(data.subsystems.semanticMemory).toBe('active');
    expect(data.subsystems.offlineQueue).toBe('active');
  });

  it('يعرض تدهور الموصلات كحالة مغلقة فقط، بلا أعداد أو نسب أو latency', async () => {
    stubFetch({ cacheTable: 'present', queueTable: 'present' });
    for (let index = 0; index < 5; index += 1) {
      recordConnectorMetric('github', 'timeout', 9000);
    }
    const data = await (await healthGet(healthRequest())).json();
    expect(data.subsystems.connectors).toBe('degraded');
    const publicSubsystems = JSON.stringify(data.subsystems);
    expect(publicSubsystems).not.toMatch(/outcomes|failureRate|latency|total|github|timeout/);
  });

  it('يحفظ ذاكرة 60 ثانية: لا يضرب القاعدة في كل نبضة', async () => {
    const calls = stubFetch({ cacheTable: 'present', queueTable: 'present' });
    await healthGet(healthRequest());
    const afterFirst = calls.length;
    await healthGet(healthRequest());
    expect(calls.length).toBe(afterFirst);
  });

  it('تعذّر القياس ⟵ error صريح، والفحص يبقى ok:true (المراقبة لا تُسقط الخدمة)', async () => {
    stubFetch({ cacheTable: 'error', queueTable: 'error' });
    const res = await healthGet(healthRequest());
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.subsystems.semanticMemory).toBe('error');
    expect(data.subsystems.offlineQueue).toBe('error');
  });

  it('لا يسرّب أي مفتاح أو رابط في قسم الأنظمة الفرعية', async () => {
    stubFetch({ cacheTable: 'present', queueTable: 'present' });
    const raw = await (await healthGet(healthRequest())).text();
    expect(raw).not.toContain('sb_secret_probe_fixture');
    expect(raw).not.toContain('probe.supabase.co/rest');
  });
});

describe('GET /api/health?deep=true — الأعداد والتنبيهات للمسؤول', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_USER_IDS', TEST_USER.id);
    stubFetch({ cacheTable: 'missing', queueTable: 'missing' });
  });

  it('يتضمن مقاييس الكاش والطابور وتنبيهات (صفر قبل الترحيل)', async () => {
    const res = await healthGet(
      new NextRequest('http://localhost/api/health?deep=true', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.deep).toBe(true);
    expect(data.subsystems.offlineQueue).toBe('pending-migration');
    expect(data.metrics.cache).toMatchObject({ source: 'memory', lookups: 0, hitRate: null });
    expect(data.metrics.queue).toMatchObject({ state: 'pending-migration', measured: false });
    expect(data.metrics.connectors).toMatchObject({
      source: 'memory',
      window: 'process',
      state: 'no-data',
      total: 0,
    });
    expect(data.metrics.connectors.services.github.outcomes.success).toBe(0);
    expect(data.metrics.connectors.services.github.failureRate).toBeNull();
    expect(data.alerts).toEqual({ level: 'ok', alerts: [] });
  });

  it('يبقى محظوراً على غير المسؤول', async () => {
    vi.stubEnv('ADMIN_USER_IDS', '');
    const res = await healthGet(
      new NextRequest('http://localhost/api/health?deep=true', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(res.status).toBe(403);
  });
});

describe('GET /api/health/subsystems — المسار المحمي الذي يقرأه Sentinel', () => {
  it('يفرض المصادقة: بلا بدن ولا سر ⟵ 401', async () => {
    stubFetch();
    const res = await subsystemsGet(subsystemsRequest());
    expect(res.status).toBe(401);
  });

  it('يقبل سر التصريف المجدول ويعيد النطاق sentinel', async () => {
    vi.stubEnv('CRON_SECRET', CRON_SECRET);
    stubFetch({ cacheTable: 'present', queueTable: 'present' });
    const res = await subsystemsGet(subsystemsRequest({ 'x-cron-secret': CRON_SECRET }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.scope).toBe('sentinel');
    expect(data.ok).toBe(true);
    expect(data.subsystems.offlineQueue).toBe('active');
    expect(data.alerts.level).toBe('ok');
  });

  it('سر خاطئ لا يُقبل ويسقط إلى مسار المستخدم (401 بلا توكن)', async () => {
    vi.stubEnv('CRON_SECRET', CRON_SECRET);
    stubFetch();
    const res = await subsystemsGet(subsystemsRequest({ 'x-cron-secret': 'wrong-secret-value' }));
    expect(res.status).toBe(401);
  });

  it('يقبل SENTINEL_SECRET أيضاً (نفس سر المراقب)', async () => {
    vi.stubEnv('SENTINEL_SECRET', CRON_SECRET);
    stubFetch();
    const res = await subsystemsGet(
      subsystemsRequest({ Authorization: `Bearer ${CRON_SECRET}` })
    );
    expect(res.status).toBe(200);
    expect((await res.json()).scope).toBe('sentinel');
  });

  it('مستخدم موثَّق غير مسؤول ⟵ 403', async () => {
    stubFetch();
    const res = await subsystemsGet(
      subsystemsRequest({ Authorization: `Bearer ${TEST_ACCESS_TOKEN}` })
    );
    expect(res.status).toBe(403);
  });

  it('مستخدم مسؤول ⟵ 200 بنطاق admin ولقطة كاملة', async () => {
    vi.stubEnv('ADMIN_USER_IDS', `${TEST_USER.id},another-admin`);
    stubFetch({ cacheTable: 'present', queueTable: 'present' });
    const res = await subsystemsGet(
      subsystemsRequest({ Authorization: `Bearer ${TEST_ACCESS_TOKEN}` })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.scope).toBe('admin');
    expect(data.metrics.queue.counts).toEqual({ queued: 0, processing: 0, completed: 0, failed: 0 });
    expect(data.metrics.queue.resumeRate).toBeNull();
    expect(Object.keys(data.metrics.queue.failureReasons)).toHaveLength(7);
    expect(data.metrics.connectors).toMatchObject({
      source: 'memory',
      window: 'process',
      state: 'no-data',
      total: 0,
    });
    expect(Object.keys(data.metrics.connectors.services)).toHaveLength(10);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('الحمولة خالية من الأسرار', async () => {
    vi.stubEnv('CRON_SECRET', CRON_SECRET);
    stubFetch();
    const raw = await (
      await subsystemsGet(subsystemsRequest({ 'x-cron-secret': CRON_SECRET }))
    ).text();
    expect(raw).not.toContain(CRON_SECRET);
    expect(raw).not.toContain('sb_secret_probe_fixture');
  });
});

describe('GET /api/health/subsystems — التشخيص محصور بطلب صريح', () => {
  function subsystemsRequest(url: string, secret?: string): NextRequest {
    return new NextRequest(url, {
      method: 'GET',
      headers: secret ? { 'x-cron-secret': secret } : {},
    });
  }

  const BASE = 'https://celasay.vercel.app/api/health/subsystems';

  // الحدّ الأعلى مُهيّأ هنا: الحارس الذي يقيس «هل يُقرأ التشخيص بلا سر؟» يجب أن
  // يعمل وسرٌّ موجود، وإلا صار 401 نتيجة غياب السر لا نتيجة الحارس.
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', CRON_SECRET);
  });

  it('بلا diagnostics: الاستجابة كما كانت — لا مفتاح diagnostics إطلاقاً', async () => {
    stubFetch({ cacheTable: 'missing', queueTable: 'missing' });
    const res = await subsystemsGet(subsystemsRequest(BASE, CRON_SECRET));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.diagnostics).toBeUndefined();
    expect(data.subsystems.semanticMemory).toBe('pending-migration');
  });

  it('بـ diagnostics=1 من حامل السر: التشخيص موجود ويصنّف ذاكرة المخطّط', async () => {
    stubFetch({ cacheTable: 'missing', queueTable: 'missing' });
    const res = await subsystemsGet(
      subsystemsRequest(`${BASE}?diagnostics=1`, CRON_SECRET)
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.diagnostics.cache).toMatchObject({
      table: 'response_cache',
      status: 404,
      kind: 'schema-cache',
      code: 'PGRST205',
    });
    expect(data.diagnostics.queue).toMatchObject({
      table: 'offline_agent_queue',
      kind: 'schema-cache',
    });
  });

  it('الرابط العام بلا سر: 401 ولا تسريب تشخيص', async () => {
    stubFetch({ cacheTable: 'missing', queueTable: 'missing' });
    const res = await subsystemsGet(subsystemsRequest(`${BASE}?diagnostics=1`));
    expect(res.status).toBe(401);
    const raw = await res.text();
    expect(raw).not.toContain('diagnostics');
    expect(raw).not.toContain('PGRST');
  });

  it('التشخيص لا يحمل رابطاً ولا مفتاحاً حتى في حالة النجاح', async () => {
    stubFetch({ cacheTable: 'error', queueTable: 'error' });
    const res = await subsystemsGet(
      subsystemsRequest(`${BASE}?diagnostics=1`, CRON_SECRET)
    );
    const raw = await res.text();
    expect(raw).not.toContain('sb_secret_probe_fixture');
    expect(raw).not.toContain('supabase.co');
    expect(raw).not.toContain('probe.supabase.co/rest');
  });
});
