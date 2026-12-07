import type { CacheStats } from '@/lib/agentMetrics';
import type { QueueStats } from '@/lib/queueStats';

/**
 * قواعد التنبيه للأنظمة الفرعية — منطق نقي بلا شبكة ولا وقت ولا بيئة.
 *
 * لماذا ملف مستقل؟ كي تُقاس العتبات في اختبارات حتمية، ويستخدمها **مصدر واحد**
 * كلٌّ من `/api/health` وSentinel، فلا تختلف «الحقيقة» بين الخادم والمراقب.
 *
 * فلسفة العتبات: لا تنبيه قبل قياس. النظام في حالة `pending-migration` أو
 * `unconfigured` ليس تعطّلاً — هو بندُ عملٍ مفتوح؛ لذا لا يُنبَّه عليه إطلاقاً
 * كي لا يتحول Sentinel إلى ضجيج يومي قبل تطبيق الترحيلين.
 */

/** تراكم مهام فاشلة نهائياً بهذا العدد = عطل يستحق تدخلاً. */
export const QUEUE_FAILED_CRITICAL = 5;
/** مهام عالقة (queued/processing أقدم من 10 دقائق) بهذا العدد = عطل. */
export const QUEUE_STALE_CRITICAL = 5;
/** تراكم منتظرين بهذا العدد = ضغط (تحذير: قد يكون ذروة استهلاك لا عطلاً). */
export const QUEUE_BACKLOG_WARN = 50;
/** عدد مهام فاشلة بسبب نفاد الحصة قبل اعتباره ضغطاً على الخطة المجانية. */
export const QUEUE_QUOTA_PRESSURE_WARN = 2;
/** أقل عدد بحث في الكاش قبل الحكم على نسبة الإصابة. */
export const CACHE_MIN_LOOKUPS_FOR_RATE = 20;
/** نسبة إصابة أدنى من هذا مع عيّنة كافية = الكاش بلا عائد. */
export const CACHE_LOW_HIT_RATE = 0.1;

export type AlertSeverity = 'warn' | 'critical';

export interface SubsystemAlert {
  /** رمز ثابت (بالإنجليزية) يُستخدم في Sentinel وIssue والاختبارات. */
  code: string;
  severity: AlertSeverity;
  /** تفصيل رقمي موجز — بلا نصوص أخطاء أو معرّفات. */
  detail: string;
}

export interface AlertReport {
  level: 'ok' | 'warn' | 'critical';
  alerts: SubsystemAlert[];
}

export interface AlertInput {
  queue?: QueueStats | null;
  cache?: CacheStats | null;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { warn: 1, critical: 2 };

/** يعيد مصفوفة تنبيهات مرتّبة (الأخطر أولاً) مع المستوى الإجمالي. */
export function evaluateSubsystemAlerts(input: AlertInput): AlertReport {
  const alerts: SubsystemAlert[] = [];
  const queue = input.queue ?? null;
  const cache = input.cache ?? null;

  if (queue) {
    if (queue.state === 'error') {
      // البيئة موجودة لكن القياس فشل — تصريح صادق لا عطل مؤكد.
      alerts.push({
        code: 'queue-unmeasurable',
        severity: 'warn',
        detail: 'queue table probe failed while service env is configured',
      });
    }
    if (queue.state === 'active' && queue.measured) {
      if (queue.counts.failed >= QUEUE_FAILED_CRITICAL) {
        alerts.push({
          code: 'queue-failed-accumulating',
          severity: 'critical',
          detail: `failed=${queue.counts.failed} threshold=${QUEUE_FAILED_CRITICAL}`,
        });
      }
      if (queue.stale >= QUEUE_STALE_CRITICAL) {
        alerts.push({
          code: 'queue-stale-jobs',
          severity: 'critical',
          detail: `stale=${queue.stale} threshold=${QUEUE_STALE_CRITICAL}`,
        });
      }
      if (queue.counts.queued >= QUEUE_BACKLOG_WARN) {
        alerts.push({
          code: 'queue-backlog',
          severity: 'warn',
          detail: `queued=${queue.counts.queued} threshold=${QUEUE_BACKLOG_WARN}`,
        });
      }
      if (queue.failureReasons.quota >= QUEUE_QUOTA_PRESSURE_WARN) {
        alerts.push({
          code: 'queue-quota-pressure',
          severity: 'warn',
          detail: `quota=${queue.failureReasons.quota} threshold=${QUEUE_QUOTA_PRESSURE_WARN}`,
        });
      }
      if (queue.failureReasons['no-server-provider'] >= 1) {
        // إعدادٌ ناقص لا عطل عابر: المهمة لن تنجح أبداً بلا مزوّد خادم.
        alerts.push({
          code: 'queue-no-server-provider',
          severity: 'warn',
          detail: `no-server-provider=${queue.failureReasons['no-server-provider']}`,
        });
      }
    }
  }

  if (cache && cache.hitRate !== null && cache.lookups >= CACHE_MIN_LOOKUPS_FOR_RATE) {
    if (cache.hitRate < CACHE_LOW_HIT_RATE) {
      alerts.push({
        code: 'cache-ineffective',
        severity: 'warn',
        detail: `hitRate=${cache.hitRate.toFixed(3)} < ${CACHE_LOW_HIT_RATE} over ${cache.lookups} lookups`,
      });
    }
  }

  alerts.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
  const level = alerts.some((a) => a.severity === 'critical')
    ? 'critical'
    : alerts.length > 0
      ? 'warn'
      : 'ok';
  return { level, alerts };
}

/** أسماء رموز التنبيهات الحرجة فقط — يستخدمها Sentinel في حمولة الفشل. */
export function alertCodes(report: AlertReport): string[] {
  return report.alerts.map((a) => `${a.severity}:${a.code}`);
}
