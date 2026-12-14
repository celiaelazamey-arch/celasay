import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  probeSpendLedgerTable,
  readUserSpendTotals,
  recordSpendEntry,
  spendDayUtc,
} from '@/lib/spendLedger';

/**
 * دفتر الإنفاق: قيد best-effort يُعلن فشله، وقراءة لا تكذب بصفر عند
 * غياب الجدول (pending-migration) — نفس عقد الصدق في queueStats.
 */

const ENV = { url: 'https://demo.supabase.co', serviceKey: 'sb_secret_test' };
const USER = '00000000-0000-4000-8000-00000000ff02';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('recordSpendEntry — قيد الدفتر', () => {
  it('يكتب الصف كاملًا بلا أي محتوى طلب (معرفات وعددات فقط)', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return Promise.resolve(new Response(null, { status: 201 }));
      }),
    );

    const ok = await recordSpendEntry(ENV, {
      userId: USER,
      jobId: 'job-9',
      kind: 'reserved',
      units: 12,
      estimatedUnits: 12,
      capUnits: 200,
      mode: 'agent',
      basis: 'reserved-at-enqueue',
      day: '2026-12-13',
    });

    expect(ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/rest/v1/agent_spend_ledger');
    const body = JSON.parse(String(calls[0].init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      user_id: USER,
      job_id: 'job-9',
      kind: 'reserved',
      units: 12,
      estimated_units: 12,
      cap_units: 200,
      mode: 'agent',
      day: '2026-12-13',
      basis: 'reserved-at-enqueue',
    });
    expect(JSON.stringify(body)).not.toContain('prompt');
  });

  it('فشل الشبكة أو رفض PostgREST ⟵ false بلا رمي', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('network-down')),
    );
    await expect(
      recordSpendEntry(ENV, { userId: USER, kind: 'settled', units: 1, basis: 'x' }),
    ).resolves.toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ message: 'missing' }, { status: 404 })),
    );
    await expect(
      recordSpendEntry(ENV, { userId: USER, kind: 'settled', units: 1, basis: 'x' }),
    ).resolves.toBe(false);
  });

  it('بلا بيئة ⟵ false وبلا أي طلب', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      recordSpendEntry(null, { userId: USER, kind: 'settled', units: 1, basis: 'x' }),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('readUserSpendTotals — قراءة صادقة', () => {
  it('يُلخّص صفوف اليوم: منفَّذ ومحجوز وفاشل منفصلة', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        // مسبار الحالة: GET …?select=id&limit=1
        if (url.includes('select=id')) return Promise.resolve(Response.json([{ id: 'x' }]));
        // قراءة الصفوف: select=kind,units …
        return Promise.resolve(
          Response.json([
            { kind: 'settled', units: 12 },
            { kind: 'settled', units: 3 },
            { kind: 'reserved', units: 40 },
            { kind: 'failed', units: 0 },
          ]),
        );
      }),
    );

    const totals = await readUserSpendTotals(ENV, USER, '2026-12-13');
    expect(totals).toMatchObject({
      settledUnits: 15,
      reservedUnits: 40,
      failedCount: 1,
      settledCount: 2,
      truncated: false,
    });
  });

  it('جدول غائب (404/42P01) ⟵ null لا صفر كاذب', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          { code: '42P01', message: 'relation "agent_spend_ledger" does not exist' },
          { status: 404 },
        ),
      ),
    );
    expect(await probeSpendLedgerTable(ENV)).toBe('pending-migration');
    expect(await readUserSpendTotals(ENV, USER, '2026-12-13')).toBeNull();
  });

  it('بلا بيئة ⟵ null', async () => {
    expect(await readUserSpendTotals(null, USER)).toBeNull();
  });
});

describe('spendDayUtc', () => {
  it('يوم UTC بصيغة ISO القصيرة', () => {
    expect(spendDayUtc(new Date('2026-12-13T23:59:59.000Z'))).toBe('2026-12-13');
    expect(spendDayUtc(new Date('2026-12-14T00:00:01.000Z'))).toBe('2026-12-14');
  });
});
