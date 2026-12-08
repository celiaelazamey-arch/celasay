import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  classifyProbeFailure,
  isMissingRelationResponse,
  probeTableWithDiagnostic,
  projectRefFingerprint,
} from '@/lib/postgrestProbe';
import type { SupabaseServiceEnv } from '@/lib/supabaseServiceEnv';

/**
 * التشخيص المميّز للفشل: يفرّق «مخطّط قديم» عن «مضيف خاطئ» عن «مفتاح مرفوض».
 *
 * المحور: الإضافة يجب أن **توسّع التمييز ولا توسّع التسريب**. فكل اختبار هنا
 * يقيس أحد الأمرين: هل التصنيف صحيح؟ وهل المخرجات خالية من المفتاح والرابط
 * ونصوص الاستجابة؟
 */

const ENV: SupabaseServiceEnv = {
  url: 'https://yqzhogmtscoqejuxplv.supabase.co',
  serviceKey: 'sb_secret_probe_fixture',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('projectRefFingerprint — بصمة المشروع بلا كشف', () => {
  it('يعيد أول 6 أحرف من معرّف مشروع Supabase', () => {
    expect(projectRefFingerprint('https://yqzhogmtscoqejuxplv.supabase.co')).toEqual({
      ref6: 'yqzhog',
      supabaseHost: true,
    });
  });

  it('يقبل مضيف db.<ref>.supabase.co', () => {
    expect(projectRefFingerprint('https://db.abcdefghij.supabase.co')).toEqual({
      ref6: 'abcdef',
      supabaseHost: true,
    });
  });

  it('لا يخمّن مشروعاً من مضيف غريب', () => {
    expect(projectRefFingerprint('https://example.com')).toEqual({
      ref6: null,
      supabaseHost: false,
    });
  });

  it('لا يرمي على رابط غير صالح', () => {
    expect(projectRefFingerprint('not a url')).toEqual({ ref6: null, supabaseHost: false });
  });

  it('لا يعيد الرابط الكامل ولا المفتاح', () => {
    const { ref6 } = projectRefFingerprint(ENV.url);
    expect(ref6).toBe('yqzhog');
    expect(ref6).not.toContain('yqzhogmtscoqejuxplv');
    expect(JSON.stringify(projectRefFingerprint(ENV.url))).not.toContain('supabase.co');
  });
});

describe('classifyProbeFailure — تصنيف مغلق', () => {
  it('يميّز ذاكرة المخطّط (PGRST205 / schema cache)', () => {
    expect(classifyProbeFailure(404, '{"code":"PGRST205"}')).toBe('schema-cache');
    expect(classifyProbeFailure(404, 'Could not find the table in the schema cache')).toBe(
      'schema-cache'
    );
  });

  it('يميّز جدولاً غير معرّف في القاعدة (42P01)', () => {
    expect(classifyProbeFailure(404, '{"code":"42P01"}')).toBe('pg-undefined-table');
    expect(classifyProbeFailure(400, 'relation does not exist')).toBe('pg-undefined-table');
  });

  it('يميّز رفض المفتاح/الصلاحية', () => {
    expect(classifyProbeFailure(401, '{"message":"no key"}')).toBe('auth');
    expect(classifyProbeFailure(403, '{"code":"42501"}')).toBe('auth');
  });

  it('يميّز إعادة التوجيه — الرابط يذهب لمضيف آخر', () => {
    expect(classifyProbeFailure(301, '')).toBe('redirect');
  });

  it('يميّز عطل الخادم والخطأ المجهول', () => {
    expect(classifyProbeFailure(503, '')).toBe('server');
    expect(classifyProbeFailure(418, 'teapot')).toBe('other');
  });

  it('42501 لا يُصنَّف «جدول مفقود» — ولا يولّد pending-migration', () => {
    // الحرج: لو خلط الاثنان لعادت الحالة pending-migration عن فشل صلاحيات.
    expect(isMissingRelationResponse(403, '{"code":"42501"}')).toBe(false);
    expect(classifyProbeFailure(403, '{"code":"42501"}')).toBe('auth');
  });
});

describe('probeTableWithDiagnostic — التشخيص عند الطلب فقط', () => {
  const stub = (status: number, body: string) => {
    const spy = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal('fetch', spy);
    return spy;
  };

  it('ينجح: الحالة active وبلا تشخيص', async () => {
    stub(200, '[]');
    const r = await probeTableWithDiagnostic(ENV, 'response_cache', { diagnostic: true });
    expect(r.state).toBe('active');
    expect(r.diagnostic).toBeNull();
  });

  it('يفشل بـ PGRST205: pending-migration + kind=schema-cache + ref6', async () => {
    stub(404, '{"code":"PGRST205","message":"Could not find the table"}');
    const r = await probeTableWithDiagnostic(ENV, 'response_cache', { diagnostic: true });
    expect(r.state).toBe('pending-migration');
    expect(r.diagnostic).toMatchObject({
      table: 'response_cache',
      status: 404,
      kind: 'schema-cache',
      code: 'PGRST205',
      hostRef: 'yqzhog',
      supabaseHost: true,
    });
  });

  it('يفشل بـ 401: error (لا pending-migration) + kind=auth', async () => {
    stub(401, '{"message":"Invalid API key"}');
    const r = await probeTableWithDiagnostic(ENV, 'offline_agent_queue', { diagnostic: true });
    expect(r.state).toBe('error');
    expect(r.diagnostic?.kind).toBe('auth');
    expect(r.diagnostic?.code).toBeNull();
  });

  it('بلا طلب تشخيص: لا diagnostic ولا جسم استجابة محفوظ', async () => {
    stub(500, '{"message":"boom"}');
    const r = await probeTableWithDiagnostic(ENV, 'response_cache');
    expect(r.diagnostic).toBeNull();
    expect(r.state).toBe('error');
  });

  it('مهلة الشبكة ⟵ timeout لا error مجهول', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const e = new Error('timed out');
        e.name = 'TimeoutError';
        throw e;
      })
    );
    const r = await probeTableWithDiagnostic(ENV, 'response_cache', { diagnostic: true });
    expect(r.state).toBe('error');
    expect(r.diagnostic?.kind).toBe('timeout');
    expect(r.diagnostic?.status).toBe(0);
  });

  it('بيئة غائبة ⟵ unconfigured بلا تشخيص', async () => {
    const r = await probeTableWithDiagnostic(null, 'response_cache', { diagnostic: true });
    expect(r).toEqual({ state: 'unconfigured', diagnostic: null });
  });

  it('لا يسرّب المفتاح ولا الرابط الكامل في التشخيص', async () => {
    stub(404, '{"code":"PGRST205"}');
    const r = await probeTableWithDiagnostic(ENV, 'response_cache', { diagnostic: true });
    const raw = JSON.stringify(r.diagnostic);
    expect(raw).not.toContain('sb_secret_probe_fixture');
    expect(raw).not.toContain('supabase.co');
    expect(raw).not.toContain('yqzhogmtscoqejuxplv');
  });
});
