import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  createQuotaRequestId,
  isReservableRequestId,
  type QuotaDeps,
  QUOTA_DENIED_CODE,
  QUOTA_UNAVAILABLE_CODE,
  beginAgentQuota,
  isQuotaExempt,
  quotaDenialFor,
  secondsUntilNextUtcDay,
  settleAgentQuota,
} from '@/lib/agentQuota';

/**
 * سقف الاستهلاك — السيناريوهات الأربعة المطلوبة:
 * (١) نجاح: حجز واحد ولا استرداد. (٢) فشل: استرداد واحد.
 * (٣) معفى (ADMIN_USER_IDS): لا حجز أصلًا. (٤) فشل مغلق: تعذّر الحجز يمنع النداء.
 * والقياس كله بدوال محقونة — لا شبكة ولا قاعدة بيانات.
 */

const ENFORCED: Record<string, string> = { AGENT_QUOTA_ENFORCEMENT: '1', ADMIN_USER_IDS: 'owner-id' };

const QUOTA = {} as never; // شكل الحصة لا يهمّ هنا؛ الحارس هو القرار لا الحقول.

function deps(overrides: Partial<QuotaDeps> = {}) {
  const reserve = vi.fn<QuotaDeps['reserve']>(async () => ({
    ok: true,
    quota: QUOTA,
    remaining_units: 9,
    replayed: false,
  }));
  const release = vi.fn<QuotaDeps['release']>(async () => ({
    ok: true,
    quota: QUOTA,
    remaining_units: 9,
    released: true,
  }));
  return {
    reserve: overrides.reserve ?? reserve,
    release: overrides.release ?? release,
    reserveMock: reserve,
    releaseMock: release,
  } as QuotaDeps & { reserveMock: typeof reserve; releaseMock: typeof release };
}

describe('العلم والاستثناء', () => {
  it('العلم مطفأ ⇒ لا حجز ولا استرداد إطلاقًا', async () => {
    const d = deps();
    const out = await beginAgentQuota('user-1', { env: {}, deps: d });
    expect(out).toEqual({ ok: true, pending: null });
    expect(d.reserveMock).not.toHaveBeenCalled();
  });

  it('مشرف في ADMIN_USER_IDS ⇒ لا حجز', async () => {
    const d = deps();
    const out = await beginAgentQuota('OWNER-ID', { env: ENFORCED, deps: d });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.pending).toBeNull();
    expect(d.reserveMock).not.toHaveBeenCalled();
    expect(isQuotaExempt('owner-id', ENFORCED)).toBe(true);
    expect(isQuotaExempt('someone-else', ENFORCED)).toBe(false);
  });

  it('قائمة المشرفين تُقرأ بفواصل متعددة وبلا حساسية لحالة الأحرف', () => {
    const env: Record<string, string> = { ADMIN_USER_IDS: 'A, b ;C\nD' };
    expect(isQuotaExempt('a', env)).toBe(true);
    expect(isQuotaExempt(' c ', env)).toBe(true);
    expect(isQuotaExempt('e', env)).toBe(false);
  });
});

describe('النجاح: الحجز يبقى', () => {
  it('٢٠٠ ⇒ حجز مرة واحدة، وصفر استرداد', async () => {
    const d = deps();
    const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: d, requestId: 'r1' });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(d.reserveMock).toHaveBeenCalledTimes(1);
    expect(d.reserveMock).toHaveBeenCalledWith({ userId: 'user-1', requestId: 'r1', amount: 1 });

    const settled = await settleAgentQuota(out.pending, 200, { deps: d });
    expect(settled).toBe('kept');
    expect(d.releaseMock).not.toHaveBeenCalled();
  });

  it('لا شيء يُسوّى حين لا حجز (فرض مطفأ أو معفى)', async () => {
    const d = deps();
    expect(await settleAgentQuota(null, 500, { deps: d })).toBe('none');
    expect(d.releaseMock).not.toHaveBeenCalled();
  });
});

describe('الفشل: استرداد', () => {
  it.each([400, 401, 403, 429, 500, 503])('الحالة %i ⇒ استرداد واحد وبنفس المعرّف', async (status) => {
    const d = deps();
    const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: d, requestId: 'r2' });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const settled = await settleAgentQuota(out.pending, status, { deps: d });
    expect(settled).toBe('released');
    expect(d.releaseMock).toHaveBeenCalledWith({ userId: 'user-1', requestId: 'r2' });
  });

  it('تعذّر الاسترداد لا يرمي ولا يمسخ الاستجابة', async () => {
    const reserve = vi.fn<QuotaDeps['reserve']>(async () => ({
      ok: true,
      quota: QUOTA,
      remaining_units: 1,
      replayed: false,
    }));
    const release = vi.fn<QuotaDeps['release']>(async () => ({ ok: false, reason: 'unavailable' }));
    const out = await beginAgentQuota('user-1', {
      env: ENFORCED,
      deps: { reserve, release },
      requestId: 'r3',
    });
    if (!out.ok) throw new Error('unexpected denial');
    await expect(settleAgentQuota(out.pending, 500, { deps: { reserve, release } })).resolves.toBe(
      'kept'
    );
  });
});

describe('الفشل المغلق', () => {
  it('quota-exceeded ⇒ ٤٢٩ برمز مخصّص وRetry-After', async () => {
    const d = deps({ reserve: vi.fn<QuotaDeps['reserve']>(async () => ({ ok: false, reason: 'quota-exceeded' })) });
    const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: d });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.denial.status).toBe(429);
    expect(out.denial.error).toBe(QUOTA_DENIED_CODE);
    expect(out.denial.retryAfterSec).toBeGreaterThan(0);
  });

  it.each(['not-configured', 'quota-not-configured', 'unavailable', 'invalid-input'] as const)(
    '%s ⇒ ٥٠٣ فشل مغلق لا تمرير للمزوّد',
    async (reason) => {
      const d = deps({ reserve: vi.fn<QuotaDeps['reserve']>(async () => ({ ok: false, reason })) });
      const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: d });
      expect(out.ok).toBe(false);
      if (out.ok) return;
      expect(out.denial.status).toBe(503);
      expect(out.denial.error).toBe(QUOTA_UNAVAILABLE_CODE);
      expect(out.denial.retryAfterSec).toBeUndefined();
    }
  );

  it('رمي من طبقة الحجز ⇒ فشل مغلق لا استثناء', async () => {
    const d = deps({
      reserve: vi.fn<QuotaDeps['reserve']>(async () => {
        throw new Error('socket hang up');
      }),
    });
    const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: d });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.denial.status).toBe(503);
  });

  it('الرسالة لا تحمل أي تفصيل من المزوّد', () => {
    const denial = quotaDenialFor('unavailable');
    expect(Object.keys(denial).sort()).toEqual(['error', 'status']);
    expect(JSON.stringify(denial)).not.toMatch(/postgres|supabase|rpc|http/i);
  });

  it('Retry-After يحسب حتى منتصف ليل UTC التالي', () => {
    const at = new Date('2026-12-26T23:59:30Z');
    expect(secondsUntilNextUtcDay(at)).toBe(30);
    expect(secondsUntilNextUtcDay(new Date('2026-12-26T00:00:00Z'))).toBe(86400);
  });
});

describe('الربط بالمسار — لا يعود بلا حجز', () => {
  const route = readFileSync('src/app/api/agent/route.ts', 'utf8');

  it('يستورد الحجز ويستدعيه قبل أي مزوّد', () => {
    expect(route).toContain("from '@/lib/agentQuota'");
    expect(route).toContain('await beginAgentQuota(auth.user.id)');
  });

  it('كل خروج يمرّ من withCookies التي تُسوّي الحصة', () => {
    expect(route).toMatch(/const withCookies = async <T extends Response>/);
    expect(route).toContain('await settleAgentQuota(settled, res.status)');
  });

  it('ترويسة Retry-After تُرسل مع ٤٢٩ الحصة', () => {
    expect(route).toContain("quotaHeaders.set('Retry-After'");
  });
});

describe('البذر عند أول استخدام — لا 503 لمن لا صفّ له', () => {
  const notConfigured = vi.fn<QuotaDeps['reserve']>(async () => ({
    ok: false,
    reason: 'quota-not-configured',
  }));

  it('quota-not-configured ⇒ بذر مرة واحدة ثم إعادة حجز بنفس المفتاح', async () => {
    const reserve = vi.fn<QuotaDeps['reserve']>();
    reserve
      .mockResolvedValueOnce({ ok: false, reason: 'quota-not-configured' })
      .mockResolvedValueOnce({ ok: true, quota: QUOTA, remaining_units: 49, replayed: false });
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({ ok: true, quota_limit: 50 }));

    const out = await beginAgentQuota('user-1', {
      env: ENFORCED,
      deps: { reserve, ensure, release: deps().release },
      requestId: 'prov-1',
    });

    expect(out.ok).toBe(true);
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(ensure).toHaveBeenCalledWith('user-1');
    expect(reserve).toHaveBeenCalledTimes(2);
    expect(reserve.mock.calls[0]).toEqual(reserve.mock.calls[1]);
  });

  it('لا بذر إن نجح الحجز من أول مرة', async () => {
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({ ok: true, quota_limit: 50 }));
    const d = deps();
    const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: { ...d, ensure }, requestId: 'prov-2' });
    expect(out.ok).toBe(true);
    expect(ensure).not.toHaveBeenCalled();
  });

  it('عطل الشبكة عند الحجز لا يُبذر عميانًا', async () => {
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({ ok: true, quota_limit: 50 }));
    const d = deps({ reserve: vi.fn<QuotaDeps['reserve']>(async () => ({ ok: false, reason: 'unavailable' })) });
    const out = await beginAgentQuota('user-1', { env: ENFORCED, deps: { ...d, ensure } });
    expect(out.ok).toBe(false);
    expect(ensure).not.toHaveBeenCalled();
  });

  it('بلا صفّ سياسة (البذر نفسه quota-not-configured) ⇒ ٥٠٣ فشل مغلق', async () => {
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({
      ok: false,
      reason: 'quota-not-configured',
    }));
    const out = await beginAgentQuota('user-1', {
      env: ENFORCED,
      deps: { reserve: notConfigured, ensure, release: deps().release },
    });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.denial.status).toBe(503);
    expect(out.denial.error).toBe(QUOTA_UNAVAILABLE_CODE);
    expect(ensure).toHaveBeenCalledTimes(1);
  });

  it('البذر يرمي ⇒ ٥٠٣ بلا استثناء', async () => {
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => {
      throw new Error('boom');
    });
    const out = await beginAgentQuota('user-1', {
      env: ENFORCED,
      deps: { reserve: notConfigured, ensure, release: deps().release },
    });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.denial.status).toBe(503);
  });

  it('بذر ناجح لكن الحجز ما زال منكورًا ⇒ ٥٠٣ (لا يُمرَّر بلا سقف)', async () => {
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({ ok: true, quota_limit: 50 }));
    const out = await beginAgentQuota('user-1', {
      env: ENFORCED,
      deps: { reserve: notConfigured, ensure, release: deps().release },
    });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.denial.status).toBe(503);
  });

  it('السياسة صفر ⇒ ٤٢٩ لا ٥٠٣: سقف مُختار ومُنفَّذ', async () => {
    const reserve = vi.fn<QuotaDeps['reserve']>();
    reserve
      .mockResolvedValueOnce({ ok: false, reason: 'quota-not-configured' })
      .mockResolvedValueOnce({ ok: false, reason: 'quota-exceeded' });
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({ ok: true, quota_limit: 0 }));
    const out = await beginAgentQuota('user-1', {
      env: ENFORCED,
      deps: { reserve, ensure, release: deps().release },
      now: new Date('2026-12-26T10:00:00Z'),
    });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.denial.status).toBe(429);
    expect(out.denial.error).toBe(QUOTA_DENIED_CODE);
  });

  it('المشرف لا يُبذر ولا يُحجز له', async () => {
    const ensure = vi.fn<NonNullable<QuotaDeps['ensure']>>(async () => ({ ok: true, quota_limit: 50 }));
    const out = await beginAgentQuota('owner-id', { env: ENFORCED, deps: { ...deps(), ensure } });
    expect(out.ok).toBe(true);
    expect(ensure).not.toHaveBeenCalled();
  });
});

describe('معرّف الحجز — UUID أو لا حجز', () => {
  it('المعرّف المولَّد يطابق نمط العميل نفسه (وإلا لصار كل نداء 503)', () => {
    for (let i = 0; i < 20; i += 1) {
      const id = createQuotaRequestId();
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(isReservableRequestId(id)).toBe(true);
    }
  });

  it('الصيغة القديمة المزخرفة مرفوضة صراحةً', () => {
    expect(isReservableRequestId('agent:m3k2:ab12cd34')).toBe(false);
  });

  it('beginAgentQuota بلا معرّف يُمرّر معرّفًا صالحًا للعميل', async () => {
    const d = deps();
    await beginAgentQuota('user-1', { env: ENFORCED, deps: d });
    const passed = d.reserveMock.mock.calls[0]![0] as { requestId: string };
    expect(isReservableRequestId(passed.requestId)).toBe(true);
  });
});
