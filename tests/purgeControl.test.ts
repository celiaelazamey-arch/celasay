import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  isPurgeOpsEnabled,
  resolvePurgeOpsStoreMode,
  isPurgeOpsRuntimeStoreReady,
  consumePurgeApprovalOnce,
  resetPurgeOpsMemoryStore,
  hashPreviewTargets,
  computeApprovalBinding,
  isTargetSetImmutable,
  canTransition,
  assertTransition,
  allowedTransitions,
  isTerminalState,
  PurgeOpTransitionError,
  evaluatePostExecute,
  normalizePurgeCoverage,
  PURGE_CONTENT_TABLES,
  RETAINED_ACCOUNT_TABLES,
  PURGE_OPS_STATES,
} from '../src/lib/purgeControl';

const USER = '11111111-1111-4111-8111-111111111111';
const SECRET = createHash('sha256').update('celasay/purge-ops/unit/v1').digest('base64url');

function fakeStore(results: Array<'OK' | null>) {
  const calls: string[] = [];
  let i = 0;
  return {
    calls,
    set: async (key: string): Promise<'OK' | null> => {
      calls.push(key);
      const r = results[Math.min(i, results.length - 1)];
      i += 1;
      return r;
    },
  };
}

describe('purgeControl — العلم الخامل', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('معطّل افتراضيًا وبالقيم غير الحرفية (لم يفعّله إلا true)', () => {
    expect(isPurgeOpsEnabled({})).toBe(false);
    expect(isPurgeOpsEnabled({ PURGE_OPS_ENABLED: '' })).toBe(false);
    expect(isPurgeOpsEnabled({ PURGE_OPS_ENABLED: '1' })).toBe(false);
    expect(isPurgeOpsEnabled({ PURGE_OPS_ENABLED: 'TRUE' })).toBe(false);
    expect(isPurgeOpsEnabled({ PURGE_OPS_ENABLED: 'yes' })).toBe(false);
    expect(isPurgeOpsEnabled({ PURGE_OPS_ENABLED: 'true' })).toBe(true);
    expect(isPurgeOpsEnabled({ PURGE_OPS_ENABLED: ' true ' })).toBe(true);
  });
});

describe('purgeControl — دورة الحياة', () => {
  it('المسار الشرعي الكامل يمرّ انتقالًا انتقالًا', () => {
    const path = ['REQUESTED', 'INSPECTING', 'PREVIEW_READY', 'AWAITING_APPROVAL', 'APPROVED', 'EXECUTING', 'VERIFYING', 'COMPLETED'] as const;
    for (let i = 0; i < path.length - 1; i += 1) {
      expect(canTransition(path[i], path[i + 1])).toBe(true);
      expect(() => assertTransition(path[i], path[i + 1])).not.toThrow();
    }
  });

  it('يرفض القفز إلى EXECUTING من أي حالة غير APPROVED', () => {
    for (const from of PURGE_OPS_STATES) {
      if (from === 'APPROVED') continue;
      expect(canTransition(from, 'EXECUTING')).toBe(false);
      expect(() => assertTransition(from, 'EXECUTING')).toThrow(PurgeOpTransitionError);
    }
  });

  it('الموافقة تنتهي صلاحيتها، والإلغاء مسموح قبل التنفيذ فقط', () => {
    expect(canTransition('APPROVED', 'EXPIRED')).toBe(true);
    expect(canTransition('AWAITING_APPROVAL', 'CANCELLED')).toBe(true);
    // بعد EXECUTING لا يوجد إلغاء — فقط VERIFYING أو FAILED.
    expect(canTransition('EXECUTING', 'CANCELLED')).toBe(false);
  });

  it('الحالات الطرفية بلا مخارج', () => {
    for (const terminal of ['COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'RECOVERY_REVIEW'] as const) {
      expect(allowedTransitions(terminal)).toHaveLength(0);
      expect(isTerminalState(terminal)).toBe(true);
    }
    expect(isTerminalState('EXECUTING')).toBe(false);
  });

  it('PARTIAL و FAILED ينتقلان إلى RECOVERY_REVIEW فقط', () => {
    expect(allowedTransitions('PARTIAL')).toEqual(['RECOVERY_REVIEW']);
    expect(allowedTransitions('FAILED')).toEqual(['RECOVERY_REVIEW']);
  });
});

describe('purgeControl — بصمة المعاينة وربط الموافقة', () => {
  const sample = ['conn-b', 'file-a', 'sess-9'];

  it('حتمية عبر ترتيب مختلف وإزالة التكرار', () => {
    const a = hashPreviewTargets(sample);
    const b = hashPreviewTargets([...sample].reverse());
    const c = hashPreviewTargets([...sample, 'sess-9', '  ', 'file-a']);
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('أي تغيّر في العضوية يغيّر البصمة', () => {
    expect(hashPreviewTargets(sample)).not.toBe(hashPreviewTargets([...sample, 'extra']));
    expect(hashPreviewTargets(sample)).not.toBe(hashPreviewTargets(sample.slice(0, -1)));
  });

  it('مجموعة فارغة مرفوضة — لا موافقة على المجهول', () => {
    expect(() => hashPreviewTargets([])).toThrow('preview-targets-empty');
    expect(() => hashPreviewTargets(['   '])).toThrow('preview-targets-empty');
  });

  it('ترميز JSON يمنع التباس حدود المعرّفات التي تحتوي أسطرًا جديدة', () => {
    expect(hashPreviewTargets(['a', 'b'])).not.toBe(hashPreviewTargets(['a\nb']));
  });

  it('isTargetSetImmutable يرفض أي انحراف عن المعاينة المعتمدة', () => {
    const approved = hashPreviewTargets(sample);
    expect(isTargetSetImmutable(approved, [...sample].reverse())).toBe(true);
    expect(isTargetSetImmutable(approved, [...sample.slice(0, -1)])).toBe(false);
    expect(isTargetSetImmutable(approved, [])).toBe(false);
  });

  it('computeApprovalBinding حتمي ومختلف باختلاف المستخدم/الرمز/البصمة', () => {
    const h = hashPreviewTargets(sample);
    const b1 = computeApprovalBinding(USER, 'jti-1', h);
    expect(b1).toBe(computeApprovalBinding(USER, 'jti-1', h));
    expect(b1).not.toBe(computeApprovalBinding(USER, 'jti-2', h));
    expect(b1).not.toBe(computeApprovalBinding('other-user', 'jti-1', h));
    expect(b1).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('purgeControl — المخزن الذرّي ووضعه', () => {
  beforeEach(() => resetPurgeOpsMemoryStore());
  afterEach(() => vi.unstubAllEnvs());

  it('resolvePurgeOpsStoreMode: الوضع المشترك يطلب اعتماديات صالحة', () => {
    expect(resolvePurgeOpsStoreMode({})).toBe('memory'); // تطوير/اختبار
    expect(resolvePurgeOpsStoreMode({ PURGE_OPS_STORE: 'off' })).toBe('off');
    expect(resolvePurgeOpsStoreMode({ PURGE_OPS_STORE: 'shared' })).toBe('misconfigured');
    expect(
      resolvePurgeOpsStoreMode({
        PURGE_OPS_STORE: 'shared',
        UPSTASH_REDIS_REST_URL: 'not-a-url',
        UPSTASH_REDIS_REST_TOKEN: 't',
      }),
    ).toBe('misconfigured');
    expect(
      resolvePurgeOpsStoreMode({
        UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 't',
      }),
    ).toBe('shared');
  });

  it('المسار الإنتاجي يرفض ذاكرة النسخة ويطلب مخزنًا مشتركًا', () => {
    expect(isPurgeOpsRuntimeStoreReady({ NODE_ENV: 'test' })).toBe(true);
    expect(isPurgeOpsRuntimeStoreReady({ NODE_ENV: 'development' })).toBe(true);
    expect(isPurgeOpsRuntimeStoreReady({ NODE_ENV: 'production' })).toBe(false);
    expect(
      isPurgeOpsRuntimeStoreReady({
        NODE_ENV: 'production',
        PURGE_OPS_STORE: 'shared',
        UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'token',
      }),
    ).toBe(true);
  });

  it('الذاكرة: استهلاك واحد فقط لكل مفتاح ثم already-used', async () => {
    const env = {}; // وضع الذاكرة
    const binding = computeApprovalBinding(USER, 'jti-x', hashPreviewTargets(['a']));
    expect(await consumePurgeApprovalOnce(binding, 60_000, env)).toEqual({ ok: true, store: 'memory' });
    expect(await consumePurgeApprovalOnce(binding, 60_000, env)).toEqual({ ok: false, reason: 'already-used' });
  });

  it('الذاكرة: مفاتيح مختلفة لا تتصارع', async () => {
    const env = {};
    const h = hashPreviewTargets(['target']);
    expect((await consumePurgeApprovalOnce(computeApprovalBinding(USER, 'a', h), 1000, env)).ok).toBe(true);
    expect((await consumePurgeApprovalOnce(computeApprovalBinding(USER, 'b', h), 1000, env)).ok).toBe(true);
  });

  it('shared عبر عميل محقون: أول استهلاك يفوز والثاني يرفض', async () => {
    const env = {
      PURGE_OPS_STORE: 'shared',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    };
    const store = fakeStore(['OK', null]);
    const binding = computeApprovalBinding(USER, 'jti-s', hashPreviewTargets(['only']));
    const first = await consumePurgeApprovalOnce(binding, 60_000, env, store);
    const second = await consumePurgeApprovalOnce(binding, 60_000, env, store);
    expect(first).toEqual({ ok: true, store: 'shared' });
    expect(second).toEqual({ ok: false, reason: 'already-used' });
    expect(store.calls).toHaveLength(2);
    expect(store.calls[0]).toMatch(/^celasay:purge-ops:consumed:/);
  });

  it('shared: فشل المخزن = منع صريح store-error، لا تنفيذ', async () => {
    const env = {
      PURGE_OPS_STORE: 'shared',
      UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    };
    const throwing = {
      set: async (): Promise<'OK'> => {
        throw new Error('redis-down');
      },
    };
    const binding = computeApprovalBinding(USER, 'jti-e', hashPreviewTargets(['only']));
    expect(await consumePurgeApprovalOnce(binding, 60_000, env, throwing)).toEqual({
      ok: false,
      reason: 'store-error',
    });
  });

  it('mode off: يرفض الاستهلاك كليًا', async () => {
    expect(await consumePurgeApprovalOnce('b', 1000, { PURGE_OPS_STORE: 'off' })).toEqual({
      ok: false,
      reason: 'store-off',
    });
  });

  it('shared بلا اعتماديات: no-shared-store لا رجوع للذاكرة', async () => {
    expect(await consumePurgeApprovalOnce('b', 1000, { PURGE_OPS_STORE: 'shared' })).toEqual({
      ok: false,
      reason: 'no-shared-store',
    });
  });

  it('SECRET لا يتسرب لأي قيمة مُعادة', async () => {
    const binding = computeApprovalBinding(USER, 'jti-sec', hashPreviewTargets(['x']));
    const env = { UPSTASH_REDIS_REST_URL: 'https://example.upstash.io', UPSTASH_REDIS_REST_TOKEN: SECRET };
    const store = fakeStore(['OK']);
    const res = await consumePurgeApprovalOnce(binding, 1000, env, store);
    expect(JSON.stringify(res)).not.toContain(SECRET);
  });
});

describe('purgeControl — التحقق بعد التنفيذ', () => {
  it('صفر صفوف متبقية = verified؛ أي بقاء = partial؛ تغطية ناقصة = fail closed', () => {
    expect(evaluatePostExecute(0)).toBe('verified');
    expect(evaluatePostExecute(3)).toBe('partial');
    expect(evaluatePostExecute(0, false)).toBe('coverage-incomplete');
  });

  it('يتحقق من inventory كامل قبل قبول complete=true', () => {
    const entry = (table: string, required = true) => ({
      table,
      status: 'covered' as const,
      rows: 0,
      required,
    });
    const coverage = {
      version: 1 as const,
      complete: true,
      content: PURGE_CONTENT_TABLES.map((table) => entry(table, table !== 'response_cache' && table !== 'drive_file_index')),
      retained_account_data: RETAINED_ACCOUNT_TABLES.map((table) => ({
        ...entry(table),
        policy: 'retained_account_data' as const,
      })),
      metadata: [{ ...entry('purge_tombstones'), policy: 'retained_tombstone' as const }],
      missing: [],
      optional_missing: [],
    };
    expect(normalizePurgeCoverage(coverage)?.complete).toBe(true);
    expect(normalizePurgeCoverage({ ...coverage, content: coverage.content.slice(1) })).toBeNull();
    expect(normalizePurgeCoverage({
      ...coverage,
      content: coverage.content.map((item) => item.table === 'agent_sessions'
        ? { ...item, status: 'missing' as const, required: true }
        : item),
      missing: ['agent_sessions'],
    })).toBeNull();
    expect(normalizePurgeCoverage(undefined)).toBeNull();
  });
});
