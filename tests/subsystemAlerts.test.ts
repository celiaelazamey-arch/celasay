import { describe, expect, it } from 'vitest';

import type { CacheStats } from '@/lib/agentMetrics';
import { emptyQueueStats, emptyFailureReasons, type QueueStats } from '@/lib/queueStats';
import {
  CACHE_LOW_HIT_RATE,
  CACHE_MIN_LOOKUPS_FOR_RATE,
  QUEUE_BACKLOG_WARN,
  QUEUE_FAILED_CRITICAL,
  QUEUE_STALE_CRITICAL,
  alertCodes,
  evaluateSubsystemAlerts,
} from '@/lib/subsystemAlerts';

/** عتبات التنبيه — منطق نقي، فلا حاجة لشبكة ولا بيئة لاختباره. */

function activeQueue(overrides: Partial<QueueStats> = {}): QueueStats {
  return {
    ...emptyQueueStats('active'),
    measured: true,
    ...overrides,
  };
}

function cacheStats(overrides: Partial<CacheStats> = {}): CacheStats {
  return {
    source: 'memory',
    window: 'process',
    lookups: 0,
    hits: 0,
    exactHits: 0,
    semanticHits: 0,
    misses: 0,
    skipped: 0,
    hitRate: null,
    ...overrides,
  };
}

describe('evaluateSubsystemAlerts — الهدوء قبل الترحيل', () => {
  it.each(['pending-migration', 'unconfigured'] as const)(
    'حالة %s لا تُنتج أي تنبيه (بند عمل معلن لا عطل)',
    (state) => {
      const report = evaluateSubsystemAlerts({ queue: emptyQueueStats(state) });
      expect(report.level).toBe('ok');
      expect(report.alerts).toEqual([]);
    }
  );

  it('فشل القياس مع بيئة مهيّأة = تحذير صادق unmeasurable', () => {
    const report = evaluateSubsystemAlerts({ queue: emptyQueueStats('error') });
    expect(report.level).toBe('warn');
    expect(alertCodes(report)).toContain('warn:queue-unmeasurable');
  });

  it('لقطة بلا أي مدخل لا ترمي', () => {
    expect(evaluateSubsystemAlerts({})).toEqual({ level: 'ok', alerts: [] });
  });
});

describe('evaluateSubsystemAlerts — عتبات الطابور', () => {
  it('failed أقل من العتبة لا ينبّه، وعند العتبة يصبح حرجاً', () => {
    const below = evaluateSubsystemAlerts({
      queue: activeQueue({ counts: { queued: 0, processing: 0, completed: 9, failed: QUEUE_FAILED_CRITICAL - 1 } }),
    });
    expect(below.level).toBe('ok');

    const at = evaluateSubsystemAlerts({
      queue: activeQueue({ counts: { queued: 0, processing: 0, completed: 9, failed: QUEUE_FAILED_CRITICAL } }),
    });
    expect(at.level).toBe('critical');
    expect(at.alerts[0].code).toBe('queue-failed-accumulating');
  });

  it('المهام العالقة حرجة، وتراكم المنتظرين تحذير لا أكثر', () => {
    const stale = evaluateSubsystemAlerts({ queue: activeQueue({ stale: QUEUE_STALE_CRITICAL }) });
    expect(stale.level).toBe('critical');
    expect(stale.alerts.map((a) => a.code)).toContain('queue-stale-jobs');

    const backlog = evaluateSubsystemAlerts({
      queue: activeQueue({ counts: { queued: QUEUE_BACKLOG_WARN, processing: 0, completed: 0, failed: 0 } }),
    });
    expect(backlog.level).toBe('warn');
    expect(backlog.alerts.map((a) => a.code)).toEqual(['queue-backlog']);
  });

  it('تصنيف السبب يُترجم إلى تنبيهات قابلة للتنفيذ', () => {
    const quota = evaluateSubsystemAlerts({
      queue: activeQueue({
        counts: { queued: 0, processing: 0, completed: 1, failed: 2 },
        failureReasons: { ...emptyFailureReasons(), quota: 2 },
      }),
    });
    expect(quota.alerts.map((a) => a.code)).toContain('queue-quota-pressure');

    const noProvider = evaluateSubsystemAlerts({
      queue: activeQueue({
        counts: { queued: 0, processing: 0, completed: 0, failed: 1 },
        failureReasons: { ...emptyFailureReasons(), 'no-server-provider': 1 },
      }),
    });
    expect(noProvider.alerts.map((a) => a.code)).toContain('queue-no-server-provider');
    expect(noProvider.level).toBe('warn');
  });

  it('لا يُقاس شيء حين تكون اللقطة غير مقيسة (measured=false)', () => {
    const report = evaluateSubsystemAlerts({
      queue: activeQueue({
        measured: false,
        counts: { queued: 99, processing: 0, completed: 0, failed: 99 },
        stale: 99,
      }),
    });
    expect(report.level).toBe('ok');
  });

  it('التفاصيل رقمية فقط — لا نصوص أخطاء ولا معرّفات', () => {
    const report = evaluateSubsystemAlerts({
      queue: activeQueue({ counts: { queued: 0, processing: 0, completed: 0, failed: 9 } }),
    });
    const detail = report.alerts[0].detail;
    expect(detail).toMatch(/^\w+=/);
    expect(detail).not.toMatch(/sk-|eyJ|@/);
  });
});

describe('evaluateSubsystemAlerts — عائد الكاش', () => {
  it('عيّنة صغيرة لا تُحكم على الكاش', () => {
    const report = evaluateSubsystemAlerts({
      cache: cacheStats({ lookups: CACHE_MIN_LOOKUPS_FOR_RATE - 1, hits: 0, misses: CACHE_MIN_LOOKUPS_FOR_RATE - 1, hitRate: 0 }),
    });
    expect(report.alerts).toEqual([]);
  });

  it('نسبة إصابة منخفضة بعيّنة كافية = الكاش بلا عائد', () => {
    const report = evaluateSubsystemAlerts({
      cache: cacheStats({ lookups: 40, hits: 1, misses: 39, hitRate: 0.025 }),
    });
    expect(report.level).toBe('warn');
    expect(report.alerts.map((a) => a.code)).toEqual(['cache-ineffective']);
    expect(report.alerts[0].detail).toContain('<');
  });

  it('نسبة الإصابة عند العتبة تماماً لا تنبّه', () => {
    const report = evaluateSubsystemAlerts({
      cache: cacheStats({ lookups: 30, hits: 6, misses: 24, hitRate: CACHE_LOW_HIT_RATE }),
    });
    expect(report.alerts).toEqual([]);
  });

  it('hitRate = null لا ينتج تنبيهاً (لا قياس بعد)', () => {
    const report = evaluateSubsystemAlerts({ cache: cacheStats({ lookups: 100, hitRate: null }) });
    expect(report.alerts).toEqual([]);
  });
});

describe('evaluateSubsystemAlerts — ترتيب الشدة', () => {
  it('الحرج أولاً ثم التحذيري، والمستوى يأخذ الأخطر', () => {
    const report = evaluateSubsystemAlerts({
      queue: activeQueue({
        counts: { queued: QUEUE_BACKLOG_WARN, processing: 0, completed: 0, failed: QUEUE_FAILED_CRITICAL },
        stale: QUEUE_STALE_CRITICAL,
      }),
      cache: cacheStats({ lookups: 50, hits: 0, misses: 50, hitRate: 0 }),
    });
    expect(report.level).toBe('critical');
    const severities = report.alerts.map((a) => a.severity);
    const firstWarn = severities.indexOf('warn');
    expect(firstWarn).toBeGreaterThan(0);
    expect(severities.slice(firstWarn).every((s) => s === 'warn')).toBe(true);
    // failed + stale + backlog + cache-ineffective
    expect(report.alerts).toHaveLength(4);
  });
});
