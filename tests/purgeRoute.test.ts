import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { GET as purgeGet, POST as purgePost, PURGE_RATE_LIMIT } from '../src/app/api/supabase/purge/route';
import { resetRateLimits } from '../src/lib/rateLimit';
import { signPurgeToken } from '../src/lib/purgeToken';
import { hashPreviewTargets, resetPurgeOpsMemoryStore } from '../src/lib/purgeControl';
import { stubFetchWithAuth, TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

const SERVICE_KEY = 'service-role-key-for-test-only';
const PROJECT_REF = 'abcdefghijklmnopqrst';
const SUPABASE_URL = `https://${PROJECT_REF}.supabase.co`;
const PURGE_SECRET = createHash('sha256')
  .update('celasay/purge-token/test-fixture/v2')
  .digest('base64url');
const TARGETS = [
  'session:s-1',
  'message:m-1',
  'file:1',
  'connector:1',
  'idempotency:claim-key',
  'offline-queue:11111111-1111-4111-8111-111111111111',
  'drive-file:44444444-4444-4444-8444-444444444444',
];

function purgeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('http://localhost/api/supabase/purge', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function previewPayload(targets: string[], complete = true) {
  const count = (prefix: string) => targets.filter((target) => target.startsWith(prefix)).length;
  const content = (table: string, rows: number, required = true) => ({
    table,
    status: 'covered' as const,
    rows,
    required,
  });
  return {
    counts: {
      sessions: count('session:'),
      messages: count('message:'),
      files: count('file:'),
      connectors: count('connector:'),
      idempotencyRows: count('idempotency:'),
      responseCacheRows: count('response-cache:'),
      offlineQueueRows: count('offline-queue:'),
      driveFileRows: count('drive-file:'),
      totalTargets: targets.length,
    },
    targets,
    coverage: {
      version: 1 as const,
      complete,
      content: [
        content('agent_sessions', count('session:')),
        content('agent_messages', count('message:')),
        content('workspace_files', count('file:')),
        content('user_connectors', count('connector:')),
        content('session_op_idempotency', count('idempotency:')),
        content('response_cache', count('response-cache:'), false),
        content('offline_agent_queue', count('offline-queue:')),
        content('drive_file_index', count('drive-file:'), false),
      ],
      retained_account_data: [
        { table: 'account_entitlements', status: 'covered' as const, rows: 0, required: true, policy: 'retained_account_data' as const },
        { table: 'workspace_quotas', status: 'covered' as const, rows: 0, required: true, policy: 'retained_account_data' as const },
        { table: 'workspace_quota_reservations', status: 'covered' as const, rows: 0, required: true, policy: 'retained_account_data' as const },
      ],
      metadata: [
        { table: 'purge_tombstones', status: 'covered' as const, rows: 0, required: true, policy: 'retained_tombstone' as const },
      ],
      missing: [],
      optional_missing: [],
    },
  };
}

interface StubOptions {
  previews?: Array<{ status?: number; data?: unknown }>;
  purge?: { status?: number; data?: unknown; throws?: boolean };
}

function stubUpstream(options: StubOptions = {}) {
  const previews = options.previews ?? [
    { data: previewPayload(TARGETS) },
    { data: previewPayload([]) },
  ];
  let previewIndex = 0;
  const previewCalls: unknown[] = [];
  const purgeCalls: unknown[] = [];
  const fetchMock = stubFetchWithAuth((url, init) => {
    const body = JSON.parse(String(init?.body)) as unknown;
    if (url.endsWith('/rest/v1/rpc/preview_user_data')) {
      previewCalls.push(body);
      const item = previews[Math.min(previewIndex, previews.length - 1)]!;
      previewIndex += 1;
      return new Response(JSON.stringify(item.data ?? {}), {
        status: item.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/rest/v1/rpc/execute_previewed_purge')) {
      purgeCalls.push(body);
      if (options.purge?.throws) throw new TypeError('connection dropped');
      return new Response(
        JSON.stringify(
          options.purge?.data ?? {
            status: 'verified',
            deleted: {
              deletedSessions: 1,
              deletedConnectors: 1,
              deletedIdempotencyRows: 1,
            },
            remaining: previewPayload([]).counts,
            coverage: previewPayload([]).coverage,
          }
        ),
        { status: options.purge?.status ?? 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch in purge test: ${url}`);
  });
  return { fetchMock, previewCalls, purgeCalls };
}

async function approvalFor(targets = TARGETS, userId = TEST_USER.id, ttlMs?: number) {
  return signPurgeToken(userId, hashPreviewTargets(targets), ttlMs);
}

describe('/api/supabase/purge — controlled operations', () => {
  beforeEach(() => {
    resetRateLimits();
    resetPurgeOpsMemoryStore();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', PROJECT_REF);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
    vi.stubEnv('PURGE_TOKEN_SECRET', PURGE_SECRET);
    vi.stubEnv('PURGE_OPS_ENABLED', 'true');
    vi.stubEnv('PURGE_OPS_STORE', '');
    vi.stubEnv('ADMIN_USER_IDS', '');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('يربط العلم بالواجهة والمسار ويمنع كل شبكة عندما يكون معطّلًا', async () => {
    const { fetchMock } = stubUpstream();
    vi.stubEnv('PURGE_OPS_ENABLED', 'false');

    const status = await purgeGet();
    expect(await status.json()).toEqual({ ok: true, enabled: false });

    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: 'purge-disabled' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('يعلن للواجهة أن العلم مفعّل دون تنفيذ أي عملية', async () => {
    const res = await purgeGet();
    expect(await res.json()).toEqual({ ok: true, enabled: true });
  });

  it('يرفض طلبًا بلا هوية قبل أي preview', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    const req = new NextRequest('http://localhost/api/supabase/purge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'احذف' }),
    });
    const res = await purgePost(req);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
    expect(previewCalls).toHaveLength(0);
    expect(purgeCalls).toHaveLength(0);
  });

  it('يرفض أصلًا أجنبيًّا ولا يستهلك الحصة ولا يلمس RPC', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    for (let i = 0; i < PURGE_RATE_LIMIT + 1; i += 1) {
      const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'https://evil.example' }));
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe('csrf-origin-mismatch');
    }
    expect(previewCalls).toHaveLength(0);
    expect(purgeCalls).toHaveLength(0);

    const legit = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(legit.status).toBe(200);
    expect(previewCalls).toHaveLength(1);
  });

  it('يرفض عبارة تأكيد خاطئة قبل المعاينة', async () => {
    const { previewCalls } = stubUpstream();
    const res = await purgePost(purgeRequest({ confirm: 'أحذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('purge-confirmation-required');
    expect(previewCalls).toHaveLength(0);
  });

  it('ينشئ preview قراءة فقط ويعيد الأعداد لا معرّفات الأهداف', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({
      ok: true,
      step: 'preview',
      preview: { sessions: 1, messages: 1, totalTargets: TARGETS.length },
    });
    expect(typeof data.confirmToken).toBe('string');
    expect(data.previewFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(data)).not.toContain('session:s-1');
    expect(previewCalls).toEqual([{ p_user_id: TEST_USER.id }]);
    expect(purgeCalls).toHaveLength(0);
  });

  it('لا يعتبر المعاينة الفارغة أو الناقصة proof of purge', async () => {
    const { previewCalls, purgeCalls } = stubUpstream({
      previews: [{ data: previewPayload([], false) }],
    });
    const res = await purgePost(
      purgeRequest({ confirm: 'delete', step: 'preview' }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: 'purge-coverage-incomplete',
      outcome: 'not-executed',
    });
    expect(previewCalls).toHaveLength(1);
    expect(purgeCalls).toHaveLength(0);
  });

  it('ينفّذ بعد موافقة مطابقة ثم لا ينجح إلا بعد preview تحقق فارغة', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    const token = await approvalFor();
    const res = await purgePost(
      purgeRequest({ confirm: 'delete', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      step: 'done',
      outcome: 'verified',
      deleted: { deletedSessions: 1, deletedConnectors: 1, deletedIdempotencyRows: 1 },
    });
    expect(previewCalls).toHaveLength(2);
    expect(purgeCalls).toEqual([
      { p_user_id: TEST_USER.id, p_expected_targets: TARGETS },
    ]);
  });

  it('يستهلك jti مرة واحدة: إعادة الرمز لا تصل إلى preview أو الحذف', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    const token = await approvalFor();
    const body = { confirm: 'احذف', step: 'commit', confirmToken: token };
    const first = await purgePost(purgeRequest(body, { origin: 'http://localhost' }));
    expect(first.status).toBe(200);

    const replay = await purgePost(purgeRequest(body, { origin: 'http://localhost' }));
    expect(replay.status).toBe(409);
    expect((await replay.json()).error).toBe('purge-approval-already-used');
    expect(previewCalls).toHaveLength(2);
    expect(purgeCalls).toHaveLength(1);
  });

  it('يبقي سجل الاستهلاك خلال هامش الساعة فلا يفتح نافذة replay بعد exp', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T12:00:00.000Z'));
    const { previewCalls, purgeCalls } = stubUpstream();
    // انتهى exp منذ 3 ثوانٍ لكنه ما زال مقبولًا داخل هامش 5 ثوانٍ.
    const token = await approvalFor(TARGETS, TEST_USER.id, -3_000);
    const body = { confirm: 'احذف', step: 'commit', confirmToken: token };

    const first = await purgePost(purgeRequest(body, { origin: 'http://localhost' }));
    expect(first.status).toBe(200);

    // التنفيذ القديم كان يحفظ المفتاح ثانية واحدة فقط، مع بقاء الرمز مقبولًا
    // لنحو ثانيتين؛ هذه النقطة كانت تسمح بإعادة الموافقة نفسها.
    vi.advanceTimersByTime(1_100);
    const replay = await purgePost(purgeRequest(body, { origin: 'http://localhost' }));
    expect(replay.status).toBe(409);
    expect((await replay.json()).error).toBe('purge-approval-already-used');
    expect(previewCalls).toHaveLength(2);
    expect(purgeCalls).toHaveLength(1);
  });

  it('يستهلك الموافقة ويرفض التنفيذ إذا تغيّرت مجموعة الأهداف', async () => {
    const changed = [...TARGETS, 'session:new'];
    const { previewCalls, purgeCalls } = stubUpstream({ previews: [{ data: previewPayload(changed) }] });
    const token = await approvalFor(TARGETS);
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'purge-preview-changed', outcome: 'not-executed' });
    expect(previewCalls).toHaveLength(1);
    expect(purgeCalls).toHaveLength(0);
  });

  it('يحترم رفض SQL الذري إذا وقع تغيّر بعد إعادة فحص المسار', async () => {
    const { previewCalls, purgeCalls } = stubUpstream({
      purge: {
        data: {
          status: 'preview-changed',
          remaining: previewPayload([...TARGETS, 'session:raced']).counts,
        },
      },
    });
    const token = await approvalFor();
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: 'purge-preview-changed',
      outcome: 'not-executed',
      preview: { totalTargets: TARGETS.length + 1 },
    });
    expect(previewCalls).toHaveLength(1);
    expect(purgeCalls).toHaveLength(1);
  });

  it('لا يعلن نجاحًا عند بقاء صفوف بعد التنفيذ', async () => {
    const leftover = ['offline-queue:22222222-2222-4222-8222-222222222222'];
    const { purgeCalls } = stubUpstream({
      previews: [{ data: previewPayload(TARGETS) }, { data: previewPayload(leftover) }],
    });
    const token = await approvalFor();
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: 'purge-partial',
      outcome: 'partial',
      remaining: { totalTargets: 1 },
    });
    expect(purgeCalls).toHaveLength(1);
  });

  it('يصنّف تعذر التحقق بعد التنفيذ unknown ولا يدّعي أن شيئًا لم يُحذف', async () => {
    const { purgeCalls } = stubUpstream({
      previews: [{ data: previewPayload(TARGETS) }, { status: 500, data: { message: 'down' } }],
    });
    const token = await approvalFor();
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: 'purge-verification-unavailable', outcome: 'unknown' });
    expect(purgeCalls).toHaveLength(1);
  });

  it('يصنّف انقطاع استجابة الحذف unknown ولا يعيد المحاولة', async () => {
    const { previewCalls, purgeCalls } = stubUpstream({ purge: { throws: true } });
    const token = await approvalFor();
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: token }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: 'purge-outcome-unknown', outcome: 'unknown' });
    expect(previewCalls).toHaveLength(1);
    expect(purgeCalls).toHaveLength(1);
  });

  it('يرفض رمز مستخدم آخر قبل أي preview أو حذف', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    const foreign = await approvalFor(TARGETS, '22222222-2222-4222-8222-222222222222');
    const res = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: foreign }, { origin: 'http://localhost' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('token-user-mismatch');
    expect(previewCalls).toHaveLength(0);
    expect(purgeCalls).toHaveLength(0);
  });

  it('يرفض رمزًا منتهيًا أو ملفقًا قبل أي RPC', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    const expired = await approvalFor(TARGETS, TEST_USER.id, -60_000);
    const expiredRes = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: expired }, { origin: 'http://localhost' })
    );
    expect(expiredRes.status).toBe(403);
    expect((await expiredRes.json()).error).toBe('token-expired');

    resetRateLimits();
    const forged = await purgePost(
      purgeRequest({ confirm: 'احذف', step: 'commit', confirmToken: 'abc.def' }, { origin: 'http://localhost' })
    );
    expect(forged.status).toBe(403);
    expect((await forged.json()).error).toBe('invalid-token');
    expect(previewCalls).toHaveLength(0);
    expect(purgeCalls).toHaveLength(0);
  });

  it('يفشل مغلقًا حين يغيب سر الرمز', async () => {
    stubUpstream();
    vi.stubEnv('PURGE_TOKEN_SECRET', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('purge-not-configured');
  });

  it('يتطلب مخزنًا مشتركًا عند NODE_ENV=production', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    vi.stubEnv('NODE_ENV', 'production');
    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('purge-approval-store-not-ready');
    expect(previewCalls).toHaveLength(0);
    expect(purgeCalls).toHaveLength(0);
  });

  it('يحد المحاولات باثنتين في الساعة لكل مستخدم', async () => {
    stubUpstream({ previews: [{ data: previewPayload(TARGETS) }] });
    for (let i = 0; i < PURGE_RATE_LIMIT; i += 1) {
      const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
      expect(res.status).toBe(200);
    }
    const blocked = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body.error).toBe('rate-limited');
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('يعيد 503 إن غاب مفتاح الخدمة قبل أي preview', async () => {
    const { previewCalls, purgeCalls } = stubUpstream();
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const res = await purgePost(purgeRequest({ confirm: 'احذف' }, { origin: 'http://localhost' }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('supabase-not-configured');
    expect(previewCalls).toHaveLength(0);
    expect(purgeCalls).toHaveLength(0);
  });
});
