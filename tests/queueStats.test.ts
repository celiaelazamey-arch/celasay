import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  QUEUE_STALE_AFTER_MS,
  QUEUE_TABLE,
  classifyQueueFailure,
  computeResumeRate,
  emptyQueueStats,
  getQueueStats,
  probeQueueTable,
  summariseFailureReasons,
  type QueueFailureClass,
} from '@/lib/queueStats';
import { parseContentRangeCount } from '@/lib/postgrestProbe';

/**
 * مقاييس الطابور — تُقاس عبر PostgREST مُستبدل بدقة، وتغطي الحالتين التي
 * يفرضها الواقع: الجدول غائب (قبل الترحيل 12) وحاضر بصفوف حقيقية.
 */

const ENV = { url: 'https://queue.supabase.co', serviceKey: 'sb_secret_test' };
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);

function countResponse(total: number, status = 200): Response {
  return new Response('[]', {
    status,
    headers: { 'Content-Type': 'application/json', 'Content-Range': `0-0/${total}` },
  });
}

function missingTableResponse(): Response {
  return new Response(
    JSON.stringify({
      code: 'PGRST205',
      message: `Could not find the table 'public.${QUEUE_TABLE}' in the schema cache`,
    }),
    { status: 404, headers: { 'Content-Type': 'application/json' } }
  );
}

function rowsResponse(rows: unknown[]): Response {
  return new Response(JSON.stringify(rows), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface StubOptions {
  counts?: Partial<Record<'queued' | 'processing' | 'completed' | 'failed' | 'stale', number>>;
  failStatus?: string;
  oldest?: string;
  failures?: { last_error: string | null }[];
  breakCount?: boolean;
}

/** يوجّه الطلبات بحسب الفلاتر الفعلية في الـURL — لا مطابقة نصية هشّة. */
function stubPostgrest(options: StubOptions = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      calls.push(url.toString());
      const status = url.searchParams.get('status');
      const select = url.searchParams.get('select');
      const order = url.searchParams.get('order');

      if (select === 'last_error') {
        return rowsResponse(options.failures ?? []);
      }
      if (order === 'created_at.asc') {
        return rowsResponse(options.oldest ? [{ created_at: options.oldest }] : []);
      }
      if (status === 'in.(queued,processing)') {
        return countResponse(options.counts?.stale ?? 0);
      }
      const map: Record<string, number | undefined> = {
        'eq.queued': options.counts?.queued,
        'eq.processing': options.counts?.processing,
        'eq.completed': options.counts?.completed,
        'eq.failed': options.counts?.failed,
      };
      if (status && status in map) {
        if (options.breakCount) return new Response('boom', { status: 500 });
        return countResponse(map[status] ?? 0);
      }
      // طلب التحقق من وجود الجدول.
      return options.failStatus === 'missing' ? missingTableResponse() : countResponse(0);
    })
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseContentRangeCount — قراءة العدد من الترويسة بصدق', () => {
  it.each([
    ['0-0/37', 37],
    ['*/0', 0],
    ['0-0/*', null],
    [null, null],
    ['garbage', null],
  ])('%s ⟵ %s', (header, expected) => {
    expect(parseContentRangeCount(header as string | null)).toBe(expected);
  });
});

describe('classifyQueueFailure — تصنيف مغلق بلا نصوص', () => {
  it.each<[string, QueueFailureClass]>([
    ['no-server-provider', 'no-server-provider'],
    ['upstream-http-429', 'quota'],
    ['upstream-http-402', 'quota'],
    ['insufficient_quota: please upgrade', 'quota'],
    ['upstream-timeout', 'timeout'],
    ['TimeoutError: request aborted', 'timeout'],
    ['empty-result', 'empty-result'],
    ['401 invalid api key', 'auth'],
    ['fetch failed', 'network'],
    ['ECONNRESET', 'network'],
    ['something-odd', 'other'],
    ['', 'other'],
  ])('%s ⟵ %s', (raw, expected) => {
    expect(classifyQueueFailure(raw)).toBe(expected);
  });

  it('null وundefined لا يكسران التصنيف', () => {
    expect(classifyQueueFailure(null)).toBe('other');
    expect(classifyQueueFailure(undefined)).toBe('other');
  });
});

describe('summariseFailureReasons — توزيع بلا كشف النصوص', () => {
  it('يجمّع الصفوف ويُبقي كل التصنيفات موجودة', () => {
    const { failureReasons, sampledFailures } = summariseFailureReasons([
      { last_error: 'upstream-http-429' },
      { last_error: 'upstream-http-429' },
      { last_error: 'no-server-provider' },
      { last_error: null },
    ]);
    expect(sampledFailures).toBe(4);
    expect(failureReasons.quota).toBe(2);
    expect(failureReasons['no-server-provider']).toBe(1);
    expect(failureReasons.other).toBe(1);
    expect(Object.keys(failureReasons)).toHaveLength(7);
    expect(JSON.stringify(failureReasons)).not.toContain('429');
  });
});

describe('computeResumeRate — نسبة الاستئناف الفعلية', () => {
  it('null حين لا مهمة انتهت، ونسبة صحيحة بعدها', () => {
    expect(computeResumeRate(0, 0)).toBeNull();
    expect(computeResumeRate(3, 1)).toBeCloseTo(0.75, 5);
    expect(computeResumeRate(0, 4)).toBe(0);
  });
});

describe('getQueueStats — قبل الترحيل وبعده', () => {
  it('بلا بيئة خدمة: unconfigured بلا أي طلب شبكة', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const stats = await getQueueStats(null, NOW);
    expect(stats.state).toBe('unconfigured');
    expect(stats.measured).toBe(false);
    expect(stats.counts).toEqual({ queued: 0, processing: 0, completed: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('جدول غائب (PGRST205) ⟵ pending-migration، لا صفر كاذب', async () => {
    stubPostgrest({ failStatus: 'missing' });
    const stats = await getQueueStats(ENV, NOW);
    expect(stats.state).toBe('pending-migration');
    expect(stats.measured).toBe(false);
    expect(stats.resumeRate).toBeNull();
    expect(stats.sampledFailures).toBe(0);
  });

  it('فشل شبكة ⟵ error صريح لا انهيار', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    expect(await probeQueueTable(ENV)).toBe('error');
    const stats = await getQueueStats(ENV, NOW);
    expect(stats.state).toBe('error');
  });

  it('معرّف جدول غير آمن لا يُرسَل إلى الشبكة', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    // اسم غير مطابق للنمط الآمن ⟵ استثناء داخلي يُلتقط ويعود error.
    const { probeTableState } = await import('@/lib/postgrestProbe');
    expect(await probeTableState(ENV, 'users; drop table x')).toBe('error');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('جدول حاضر: توزيع الحالات + العالقة + أقدم منتظر + أسباب الفشل', async () => {
    stubPostgrest({
      counts: { queued: 3, processing: 1, completed: 12, failed: 6, stale: 2 },
      oldest: new Date(NOW - 90_000).toISOString(),
      failures: [
        { last_error: 'upstream-http-429' },
        { last_error: 'upstream-timeout' },
        { last_error: 'no-server-provider' },
      ],
    });

    const stats = await getQueueStats(ENV, NOW);
    expect(stats.state).toBe('active');
    expect(stats.measured).toBe(true);
    expect(stats.counts).toEqual({ queued: 3, processing: 1, completed: 12, failed: 6 });
    expect(stats.stale).toBe(2);
    expect(stats.oldestQueuedAgeSec).toBe(90);
    expect(stats.sampledFailures).toBe(3);
    expect(stats.failureReasons.quota).toBe(1);
    expect(stats.failureReasons.timeout).toBe(1);
    expect(stats.failureReasons['no-server-provider']).toBe(1);
    expect(stats.resumeRate).toBeCloseTo(12 / 18, 5);
  });

  it('يستخدم فاصل «عالقة» صحيحاً في الفلتر (10 دقائق قبل الآن)', async () => {
    const calls = stubPostgrest({ counts: { stale: 0 } });
    await getQueueStats(ENV, NOW);
    const staleCall = calls.find((c) => c.includes('updated_at='));
    expect(staleCall).toBeDefined();
    const updatedAt = new URL(staleCall as string).searchParams.get('updated_at') ?? '';
    const cutoff = Date.parse(updatedAt.replace(/^lt\./, ''));
    expect(cutoff).toBe(NOW - QUEUE_STALE_AFTER_MS);
  });

  it('فشل قراءة عدد واحد ⟵ measured=false مع بقاء الحالة active', async () => {
    stubPostgrest({ breakCount: true, counts: { queued: 1 } });
    const stats = await getQueueStats(ENV, NOW);
    expect(stats.state).toBe('active');
    expect(stats.measured).toBe(false);
  });

  it('الاستجابة لا تحمل أي نص خطأ خام', async () => {
    // نص داخلي شبيه برد مزوّد — يجب ألا يظهر أبداً في اللقطة (تصنيف فقط).
    stubPostgrest({
      failures: [{ last_error: 'INTERNAL-DETAIL-should-never-leak: raw upstream body' }],
    });
    const stats = await getQueueStats(ENV, NOW);
    expect(JSON.stringify(stats)).not.toContain('INTERNAL-DETAIL');
    expect(stats.failureReasons.other).toBe(1);
  });
});

describe('emptyQueueStats — شكل ثابت في كل الحالات', () => {
  it('كل التصنيفات موجودة بصفر ونسبة الاستئناف null', () => {
    const stats = emptyQueueStats('pending-migration');
    expect(Object.keys(stats.failureReasons)).toHaveLength(7);
    expect(stats.resumeRate).toBeNull();
    expect(stats.measured).toBe(false);
  });
});
