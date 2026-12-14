import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  IDEMPOTENCY_KEY_PATTERN,
  MAX_QUEUED_PAYLOAD_BYTES,
  QUEUE_DRAIN_BATCH,
  QUEUE_MAX_ATTEMPTS,
  claimQueuedJobs,
  deriveIdempotencyKey,
  drainOfflineQueue,
  enqueueOfflineJob,
  isDeferrableFailure,
  isQueueEligible,
  markJobFailed,
  payloadByteSize,
  type OfflineJob,
  type OfflineJobPayload,
} from '@/lib/offlineQueue';

const ENV = { url: 'https://demo.supabase.co', serviceKey: 'sb_secret_test' };
const USER = '00000000-0000-4000-8000-00000000ff01';

const payload: OfflineJobPayload = {
  prompt: 'اكتب لي ملخصاً عن الذاكرة الدلالية',
  lang: 'ar',
  mode: 'agent',
  modelId: 'auto',
};

function job(overrides: Partial<OfflineJob> = {}): OfflineJob {
  return {
    id: 'job-1',
    user_id: USER,
    idempotency_key: 'k'.repeat(16),
    payload,
    status: 'processing',
    attempts: 1,
    max_attempts: QUEUE_MAX_ATTEMPTS,
    last_error: null,
    result_text: null,
    created_at: '2026-12-07T00:00:00.000Z',
    updated_at: '2026-12-07T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isDeferrableFailure — ما يستحق التأجيل وما لا يستحق', () => {
  it('نفاد الحصة والمهلة وانقطاع الشبكة قابلة للتأجيل', () => {
    for (const reason of ['upstream-http-429', 'upstream-http-402', 'upstream-timeout', 'external-llm-error']) {
      expect(isDeferrableFailure(reason), reason).toBe(true);
    }
  });

  it('أخطاء الإعداد/المفتاح ليست تأجيلاً بل إصلاحاً', () => {
    for (const reason of [
      'no-api-key-configured',
      'invalid-custom-base-url',
      'upstream-http-401',
      'upstream-http-400',
      'upstream-empty-response',
      'upstream-response-too-large',
      'loop-step-cap',
    ]) {
      expect(isDeferrableFailure(reason), reason).toBe(false);
    }
  });
});

describe('isQueueEligible — لا بثّ، لا PII، لا حمولة ضخمة', () => {
  const base = {
    wantsStream: false,
    mode: 'agent' as const,
    piiRedactions: 0,
    prompt: 'اكتب لي ملخصاً',
    payloadBytes: 500,
    optedOut: false,
  };

  it('الطلب العادي مؤهّل', () => {
    expect(isQueueEligible(base)).toBe(true);
  });

  it.each([
    ['بثّ حي', { wantsStream: true }],
    ['بيانات شخصية محجوبة', { piiRedactions: 1 }],
    ['وضع المواجهة', { mode: 'battle' as const }],
    ['إلغاء المستخدم للتأجيل', { optedOut: true }],
    ['موجّه فارغ', { prompt: '   ' }],
    ['حمولة أكبر من السقف', { payloadBytes: MAX_QUEUED_PAYLOAD_BYTES + 1 }],
  ])('يُستبعد: %s', (_label, patch) => {
    expect(isQueueEligible({ ...base, ...patch })).toBe(false);
  });
});

describe('معرف التكرار المشتقّ من المحتوى', () => {
  it('حتمي، صالح للقيد، ويتغيّر بالنص الأصلي والملفات', async () => {
    const a = await deriveIdempotencyKey(USER, payload);
    const same = await deriveIdempotencyKey(USER, { ...payload });
    const differentWhitespace = await deriveIdempotencyKey(USER, {
      ...payload,
      prompt: ` ${payload.prompt} `,
    });
    expect(a).toBe(same);
    expect(a).not.toBe(differentWhitespace); // النص الأصلي جزء من هوية الطلب
    expect(IDEMPOTENCY_KEY_PATTERN.test(a)).toBe(true);
    expect(await deriveIdempotencyKey(USER, { ...payload, modelId: 'other' })).not.toBe(a);
    expect(await deriveIdempotencyKey('other-user', payload)).not.toBe(a);

    const fileA = {
      path: 'a.ts',
      content: 'const a = 1;',
      language: 'typescript',
    };
    const fileB = { ...fileA, content: 'const a = 2;' };
    const withFileA = await deriveIdempotencyKey(USER, { ...payload, files: [fileA] });
    const withFileB = await deriveIdempotencyKey(USER, { ...payload, files: [fileB] });
    const withoutFiles = await deriveIdempotencyKey(USER, payload);
    expect(withFileA).not.toBe(withFileB);
    expect(withFileA).not.toBe(withoutFiles);
  });

  it('قياس الحمولة بالبايت UTF-8', () => {
    expect(payloadByteSize(payload)).toBeGreaterThan(payload.prompt.length);
  });
});

describe('enqueueOfflineJob — إدراج مع منع التكرار', () => {
  it('يُدرج مرة واحدة ويعيد المعرف', async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        bodies.push(String(init?.body));
        expect(url).toContain('on_conflict=user_id,idempotency_key');
        return Promise.resolve(Response.json([{ id: 'job-9' }]));
      })
    );

    const res = await enqueueOfflineJob(ENV, {
      userId: USER,
      idempotencyKey: 'a'.repeat(64),
      payload,
    });
    expect(res).toEqual({ id: 'job-9', deduplicated: false });
    const sent = JSON.parse(bodies[0]) as Record<string, unknown>;
    expect(sent.user_id).toBe(USER);
    expect(sent.max_attempts).toBe(QUEUE_MAX_ATTEMPTS);
    // مفتاح API لا يُخزَّن أبداً:
    expect(JSON.stringify(sent)).not.toContain('apiKey');
  });

  it('التكرار يعيد المهمة القائمة بدل إنشاء أخرى', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url.includes('on_conflict=') ? Response.json([]) : Response.json([{ id: 'job-existing' }])
        )
      )
    );
    const res = await enqueueOfflineJob(ENV, {
      userId: USER,
      idempotencyKey: 'b'.repeat(64),
      payload,
    });
    expect(res).toEqual({ id: 'job-existing', deduplicated: true });
  });

  it('مفتاح غير صالح أو فشل شبكة ⟵ null بلا رمي', async () => {
    expect(await enqueueOfflineJob(ENV, { userId: USER, idempotencyKey: 'short', payload })).toBeNull();
    expect(await enqueueOfflineJob(null, { userId: USER, idempotencyKey: 'c'.repeat(64), payload })).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(
      await enqueueOfflineJob(ENV, { userId: USER, idempotencyKey: 'd'.repeat(64), payload })
    ).toBeNull();
  });
});

describe('claimQueuedJobs — سحب ذرّي بحدّ صغير', () => {
  it('يمرّر الحد ومعرّف المستخدم إلى الدالة', async () => {
    let sent: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Promise.resolve(Response.json([job()]));
      })
    );

    const jobs = await claimQueuedJobs(ENV, QUEUE_DRAIN_BATCH, USER);
    expect(jobs).toHaveLength(1);
    expect(sent).toEqual({ p_limit: QUEUE_DRAIN_BATCH, p_user_id: USER });
  });

  it('فشل السحب يرفع خطأً صريحًا بدل مصفوفة فارغة', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({}, { status: 503 })));
    await expect(claimQueuedJobs(ENV)).rejects.toMatchObject({
      name: 'QueueClaimError',
      reason: 'http',
    });
  });
});

describe('markJobFailed — احترام سقف المحاولات', () => {
  it('تحت السقف تعود المهمة للطابور، وعنده تصبح فاشلة نهائياً', async () => {
    const patches: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        patches.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    await markJobFailed(ENV, 'job-1', 'upstream-http-429', 1, 3);
    await markJobFailed(ENV, 'job-1', 'upstream-http-429', 2, 3);
    await markJobFailed(ENV, 'job-1', 'upstream-http-429', 3, 3);

    expect(patches.map((p) => p.status)).toEqual(['queued', 'queued', 'failed']);
    expect(patches[2].last_error).toBe('upstream-http-429');
  });
});

describe('drainOfflineQueue — تصريف دفعة واحدة', () => {
  it('ينفّذ المهام، يوسم النجاح، ويحترم الحد', async () => {
    const seen: string[] = [];
    const patches: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes('/rpc/claim_offline_jobs')) {
          return Promise.resolve(Response.json([job({ id: 'j1' }), job({ id: 'j2' })]));
        }
        patches.push({ ...(JSON.parse(String(init?.body)) as Record<string, unknown>), url });
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    const summary = await drainOfflineQueue(ENV, {
      limit: 3,
      run: async (j) => {
        seen.push(j.id);
        return `نتيجة ${j.id}`;
      },
    });

    expect(summary).toMatchObject({ claimed: 2, completed: 2, failed: 0 });
    expect(seen).toEqual(['j1', 'j2']);
    expect(patches.every((p) => p.status === 'completed')).toBe(true);
    expect(patches[0].result_text).toBe('نتيجة j1');
  });

  it('مهمة تفشل تُوسم فشلاً بلا إسقاط الدفعة، وتُحترم محاولاتها', async () => {
    const patches: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes('/rpc/claim_offline_jobs')) {
          return Promise.resolve(Response.json([job({ id: 'bad', attempts: 3, max_attempts: 3 })]));
        }
        patches.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    const summary = await drainOfflineQueue(ENV, {
      run: async () => {
        throw new Error('provider-down');
      },
    });

    expect(summary).toMatchObject({ claimed: 1, completed: 0, failed: 1 });
    expect(patches[0].status).toBe('failed');
    expect(patches[0].last_error).toBe('provider-down');
  });

  it('نتيجة فارغة تُعدّ فشلاً لا نجاحاً', async () => {
    const patches: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes('/rpc/claim_offline_jobs')) return Promise.resolve(Response.json([job()]));
        patches.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    const summary = await drainOfflineQueue(ENV, { run: async () => '   ' });
    expect(summary).toMatchObject({ claimed: 1, completed: 0, failed: 1 });
    expect(patches[0].last_error).toBe('empty-result');
  });

  it('بلا بيئة: لا شيء يحدث ولا رمي', async () => {
    expect(
      await drainOfflineQueue(null, { run: async () => 'x' })
    ).toEqual({ claimed: 0, completed: 0, failed: 0, ids: [] });
  });

  it('onOutcome: نجاح موثّق ⟵ إشعار completed مرة واحدة', async () => {
    const outcomes: { id: string; status: string; local?: boolean }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/rpc/claim_offline_jobs')) return Promise.resolve(Response.json([job()]));
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    const summary = await drainOfflineQueue(ENV, {
      run: async () => 'نتيجة',
      onOutcome: (j, o) => {
        outcomes.push({ id: j.id, status: o.status, local: o.local });
      },
    });

    expect(summary.completed).toBe(1);
    expect(outcomes).toEqual([{ id: 'job-1', status: 'completed', local: false }]);
  });

  it('onOutcome: فشل مستنفد ⟵ failed، ومعاد الجدولة ⟵ لا إشعار', async () => {
    const outcomes: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/rpc/claim_offline_jobs')) {
          return Promise.resolve(
            Response.json([
              job({ id: 'final', attempts: 3, max_attempts: 3 }),
              job({ id: 'retry', attempts: 1, max_attempts: 3 }),
            ])
          );
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    const summary = await drainOfflineQueue(ENV, {
      run: async () => {
        throw new Error('provider-down');
      },
      onOutcome: (j, o) => {
        outcomes.push(`${j.id}:${o.status}:${o.reason ?? ''}`);
      },
    });

    expect(summary).toMatchObject({ claimed: 2, failed: 2 });
    expect(outcomes).toEqual(['final:failed:provider-down']);
  });

  it('onOutcome يرمي ⟵ لا يكسر التصريف أبدًا', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/rpc/claim_offline_jobs')) return Promise.resolve(Response.json([job()]));
        return Promise.resolve(new Response(null, { status: 204 }));
      })
    );

    const summary = await drainOfflineQueue(ENV, {
      run: async () => 'نتيجة',
      onOutcome: () => {
        throw new Error('ledger-down');
      },
    });
    expect(summary).toMatchObject({ claimed: 1, completed: 1, failed: 0 });
  });
});
