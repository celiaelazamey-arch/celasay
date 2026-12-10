import { getCacheStats, type CacheStats } from '@/lib/agentMetrics';
import {
  getConnectorMetrics,
  type ConnectorMetricsReport,
  type ConnectorMetricsState,
} from '@/lib/connectorMetrics';
import {
  QUEUE_TABLE,
  getQueueStats,
  probeQueueTable,
  type QueueStats,
  type QueueTableState,
} from '@/lib/queueStats';
import {
  RESPONSE_CACHE_TABLE,
  probeResponseCacheTable,
  resolveResponseCacheEnv,
} from '@/lib/responseCache';
import {
  probeTableWithDiagnostic,
  type ProbeDiagnostic,
} from '@/lib/postgrestProbe';
import { isRedisConfigured } from '@/lib/redis';
import { resolveServiceEnv } from '@/lib/supabaseServiceEnv';
import { evaluateSubsystemAlerts, type AlertReport } from '@/lib/subsystemAlerts';

/**
 * لوحة الأنظمة الفرعية: حالة كل ميزة + مقاييسها + تنبيهاتها.
 *
 * الطبقات:
 * - `getSubsystemStates`: حالتان فقط (كاش / طابور) عبر طلب واحد لكل جدول،
 *   مع ذاكرة 60 ثانية — فحص الصحة العام يبقى رخيصاً ولا يلمس القاعدة كل طلب.
 * - `getSubsystemReport`: اللقطة الكاملة (أعداد، أسباب فشل، تنبيهات) للمسار
 *   العميق المحمي فقط.
 *
 * قبل تطبيق الترحيلين 11 و12 تُعلن الحالة `pending-migration` بصراحة — لا صفر
 * كاذب ولا «سليم» وهمي، ولا تنبيهات على ما لم يُفعَّل بعد.
 */

/** حالة نظام فرعي كما تُعرض في فحص الصحة. */
export type SubsystemState = 'active' | 'pending-migration' | 'unconfigured' | 'error' | 'unknown';

export interface SubsystemStates {
  /** حارس البيانات الشخصية داخل العملية — لا تبعية خارجية، فعّال دائماً. */
  piiGuard: 'active';
  semanticMemory: SubsystemState;
  offlineQueue: SubsystemState;
  /** مصدر عدّادات الكاش: مشترك (Redis) أو نسخة واحدة (الذاكرة). */
  metrics: 'redis' | 'memory';
  /** حالة تشغيل الموصلات فقط؛ الأعداد محصورة في التقرير المحمي. */
  connectors: ConnectorMetricsState;
}

export interface SubsystemReport {
  states: SubsystemStates;
  cache: CacheStats;
  queue: QueueStats;
  connectors: ConnectorMetricsReport;
  alerts: AlertReport;
}

/**
 * تشخيص فشل القياس لكل نظام فرعي — **للقراءة المحمية فقط**.
 *
 * لماذا منفصل عن `getSubsystemReport`؟ لأن التقرير يُقرأ في كل تشغيل مراقبة،
 * والتشخيص يضيف طلباً واحداً لكل جدول. فصله يعني: المراقبة الروتينية تدفع
 * كلفتها الحالية بالضبط، والتشخيص يُطلب عند الحاجة.
 *
 * المحتوى: تصنيف + رمز HTTP + رمز PostgREST + بصمة 6 أحرف من المشروع.
 * **لا نصوص استجابات، ولا مفاتيح، ولا رابط كامل** — القرار البشري يحتاج
 * «أي نوع من الفشل وأي مشروع»، لا نص رد المزوّد.
 */
export interface SubsystemDiagnostics {
  cache: ProbeDiagnostic | null;
  queue: ProbeDiagnostic | null;
}

export async function getSubsystemDiagnostics(): Promise<SubsystemDiagnostics> {
  const [cacheProbe, queueProbe] = await Promise.all([
    probeTableWithDiagnostic(resolveResponseCacheEnv(), RESPONSE_CACHE_TABLE, {
      diagnostic: true,
    }),
    probeTableWithDiagnostic(resolveServiceEnv(), QUEUE_TABLE, { diagnostic: true }),
  ]);
  return { cache: cacheProbe.diagnostic, queue: queueProbe.diagnostic };
}

/** صلاحية ذاكرة الحالات — تُبقي الفحص العام رخيصاً أثناء ذروة المراقبة. */
export const SUBSYSTEM_STATE_TTL_MS = 60_000;

let cachedStates: { at: number; states: SubsystemStates } | null = null;

/** تصفير ذاكرة الحالات — للاختبارات فقط. */
export function resetSubsystemStateCache(): void {
  cachedStates = null;
}

function toState(tableState: QueueTableState): SubsystemState {
  return tableState === 'active' ||
    tableState === 'pending-migration' ||
    tableState === 'unconfigured' ||
    tableState === 'error'
    ? tableState
    : 'unknown';
}

/**
 * حالة النظامين الفرعيين مع تخزين مؤقت 60 ثانية.
 *
 * أي فشل قياس يعود `error` ولا يُخفي الحالة السابقة كـ`active`؛ والذاكرة تُحدَّث
 * بالنتيجة الجديدة حتى لو كانت `error` فلا تتجمّد على «سليم» قديم.
 */
export async function getSubsystemStates(
  now: number = Date.now(),
  ttlMs: number = SUBSYSTEM_STATE_TTL_MS,
  connectorState?: ConnectorMetricsState
): Promise<SubsystemStates> {
  if (cachedStates && now - cachedStates.at < ttlMs) return cachedStates.states;

  const serviceEnv = resolveServiceEnv();
  const [cacheState, queueState, resolvedConnectorState] = await Promise.all([
    probeResponseCacheTable(resolveResponseCacheEnv()),
    probeQueueTable(serviceEnv),
    connectorState
      ? Promise.resolve(connectorState)
      : getConnectorMetrics(now).then((metrics) => metrics.state),
  ]);

  const states: SubsystemStates = {
    piiGuard: 'active',
    semanticMemory: toState(cacheState),
    offlineQueue: toState(queueState),
    metrics: isRedisConfigured() ? 'redis' : 'memory',
    connectors: resolvedConnectorState,
  };
  cachedStates = { at: now, states };
  return states;
}

/**
 * اللقطة الكاملة: حالة + مقاييس + تنبيهات. تُستخدم في المسار العميق والـSentinel.
 * لا تُخزَّن مؤقتاً: المراقب يريد اللحظة الحالية لا ذاكرة دقيقة.
 */
export async function getSubsystemReport(now: number = Date.now()): Promise<SubsystemReport> {
  const connectorMetrics = getConnectorMetrics(now);
  const [states, cache, queue, connectors] = await Promise.all([
    connectorMetrics.then((metrics) =>
      getSubsystemStates(now, SUBSYSTEM_STATE_TTL_MS, metrics.state)
    ),
    getCacheStats(now),
    getQueueStats(resolveServiceEnv(), now),
    connectorMetrics,
  ]);
  const resolvedStates: SubsystemStates = {
    ...states,
    metrics: isRedisConfigured() ? 'redis' : 'memory',
    connectors: connectors.state,
  };
  return {
    states: resolvedStates,
    cache,
    queue,
    connectors,
    alerts: evaluateSubsystemAlerts({ queue, cache }),
  };
}
