import {
  countRows,
  probeTableState,
  selectRows,
  type TableState,
} from '@/lib/postgrestProbe';
import { resolveServiceEnv, type SupabaseServiceEnv } from '@/lib/supabaseServiceEnv';

/**
 * مقاييس طابور المهام المؤجلة (قراءة فقط) — عين المراقبة على الميزة.
 *
 * لماذا؟ ميزة بلا قياس «صندوق أسود»: قد يتراكم `failed` بصمت أو تعلق مهام في
 * `processing` إلى الأبد، فيظن المستخدم أن طلبه سيُنفَّذ. هنا نقرأ التوزيع
 * الحقيقي وسبب الفشل المُصنَّف، ليراه Sentinel ونرى نحن.
 *
 * الصدق:
 * - قبل تطبيق الترحيل 12 يعود `state: 'pending-migration'` (لا صفر كاذب).
 * - الأعداد تُقرأ من `Content-Range` الفعلي؛ أي تعذّر يعود `null` ولا يُستبدل بصفر.
 * - نصوص `last_error` **لا تُعاد** أبداً — فقط تصنيفها العددي (لا تسريب تفاصيل
 *   داخلية أو مقاطع من ردود المزوّد إلى استجابة عامة).
 */

/** الجدول المُقاس (مطابق للترحيل 20261211000000_offline_queue.sql). */
export const QUEUE_TABLE = 'offline_agent_queue';

/** مهمة في `queued`/`processing` أقدم من هذا الحد = عالقة. */
export const QUEUE_STALE_AFTER_MS = 10 * 60_000;

/** سقف صفوف تصنيف الفشل — عيّنة كافية للاتجاه، لا مسح كامل للجدول. */
export const MAX_FAILURE_SAMPLE = 200;

export type QueueTableState = TableState;

/** تصنيفات أسباب الفشل — محدودة ومغلقة، فتُقارن وتُرسم بأمان. */
export type QueueFailureClass =
  | 'quota'
  | 'timeout'
  | 'no-server-provider'
  | 'empty-result'
  | 'auth'
  | 'network'
  | 'other';

export const QUEUE_FAILURE_CLASSES: QueueFailureClass[] = [
  'quota',
  'timeout',
  'no-server-provider',
  'empty-result',
  'auth',
  'network',
  'other',
];

export interface QueueStats {
  state: QueueTableState;
  /** هل الأعداد مقروءة فعلاً (false عند تعذّر القياس أو غياب الجدول)؟ */
  measured: boolean;
  counts: { queued: number; processing: number; completed: number; failed: number };
  /** مهام queued/processing تجاوزت QUEUE_STALE_AFTER_MS. */
  stale: number;
  /** عمر أقدم مهمة منتظرة بالثواني (null = لا منتظر أو تعذّر القياس). */
  oldestQueuedAgeSec: number | null;
  /** توزيع أسباب فشل المهام المنتهية بالفشل (عيّنة محدودة). */
  failureReasons: Record<QueueFailureClass, number>;
  /** عدد صفوف الفشل التي صُنِّفت فعلاً. */
  sampledFailures: number;
  /**
   * نسبة الاستئناف: من انتهى من الطابور فعلاً، كم نُفِّذ بنجاح؟
   * `completed / (completed + failed)` — أو null حين لا منتهيات بعد.
   */
  resumeRate: number | null;
}

/** توزيع صفري صريح — كل التصنيفات موجودة دائماً فلا يختل شكل الاستجابة. */
export function emptyFailureReasons(): Record<QueueFailureClass, number> {
  return {
    quota: 0,
    timeout: 0,
    'no-server-provider': 0,
    'empty-result': 0,
    auth: 0,
    network: 0,
    other: 0,
  };
}

export function emptyQueueStats(state: QueueTableState): QueueStats {
  return {
    state,
    measured: false,
    counts: { queued: 0, processing: 0, completed: 0, failed: 0 },
    stale: 0,
    oldestQueuedAgeSec: null,
    failureReasons: emptyFailureReasons(),
    sampledFailures: 0,
    resumeRate: null,
  };
}

/** نسبة الاستئناف من توزيع الحالات — null حين لا مهمة انتهت بعد. */
export function computeResumeRate(completed: number, failed: number): number | null {
  const finished = completed + failed;
  return finished > 0 ? completed / finished : null;
}

/**
 * تصنيف نص الخطأ إلى فئة مغلقة. الترتيب مقصود: `no-server-provider` رمزنا
 * الصريح أولاً، ثم نفاد الحصة، ثم المهلة، كي لا يبتلع تصنيفٌ عامٌّ رمزاً أدقّ.
 *
 * لا يُعاد النص نفسه أبداً — التصنيف فقط.
 */
export function classifyQueueFailure(raw: string | null | undefined): QueueFailureClass {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!text) return 'other';
  if (text.includes('no-server-provider')) return 'no-server-provider';
  if (/429|402|quota|rate.?limit|too many requests/.test(text)) return 'quota';
  if (/timeout|timed? ?out|etimedout|abort|504|deadline/.test(text)) return 'timeout';
  if (/empty-result|empty result|empty response/.test(text)) return 'empty-result';
  if (/401|403|unauthorized|invalid.?api.?key|invalid key|forbidden/.test(text)) return 'auth';
  if (/fetch failed|enotfound|eai_again|econnreset|enotconnected|network|502|503|socket/.test(text)) {
    return 'network';
  }
  return 'other';
}

/** يحوّل صفوف `last_error` إلى توزيع تصنيفات (بلا نصوص). */
export function summariseFailureReasons(
  rows: { last_error?: string | null }[]
): { failureReasons: Record<QueueFailureClass, number>; sampledFailures: number } {
  const failureReasons = emptyFailureReasons();
  for (const row of rows) {
    failureReasons[classifyQueueFailure(row?.last_error)] += 1;
  }
  return { failureReasons, sampledFailures: rows.length };
}

/** حالة جدول الطابور وحده (طلب واحد) — يستخدمه فحص الصحة العام. */
export async function probeQueueTable(
  env: SupabaseServiceEnv | null = resolveServiceEnv()
): Promise<QueueTableState> {
  return probeTableState(env, QUEUE_TABLE);
}

/**
 * لقطة كاملة للطابور: توزيع الحالات + المهام العالقة + أسباب الفشل.
 *
 * الأعداد الأربعة تُقرأ بتوازٍ عبر `count=exact` (رخيص ودقيق، بلا جلب صفوف)،
 * ثم عيّنة فشل محدودة للتصنيف. أي تعذّر جزئي يبقى ظاهراً في `measured`.
 */
export async function getQueueStats(
  env: SupabaseServiceEnv | null = resolveServiceEnv(),
  now: number = Date.now()
): Promise<QueueStats> {
  if (!env) return emptyQueueStats('unconfigured');

  const state = await probeTableState(env, QUEUE_TABLE);
  if (state !== 'active') return emptyQueueStats(state);

  const staleBefore = new Date(now - QUEUE_STALE_AFTER_MS).toISOString();
  const [queued, processing, completed, failed, stale, oldestRows, failedRows] = await Promise.all([
    countRows(env, QUEUE_TABLE, { status: 'eq.queued' }),
    countRows(env, QUEUE_TABLE, { status: 'eq.processing' }),
    countRows(env, QUEUE_TABLE, { status: 'eq.completed' }),
    countRows(env, QUEUE_TABLE, { status: 'eq.failed' }),
    countRows(env, QUEUE_TABLE, {
      status: 'in.(queued,processing)',
      updated_at: `lt.${staleBefore}`,
    }),
    selectRows<{ created_at?: string }>(env, QUEUE_TABLE, {
      columns: 'created_at',
      filters: { status: 'eq.queued' },
      order: 'created_at.asc',
      limit: 1,
    }),
    selectRows<{ last_error?: string | null }>(env, QUEUE_TABLE, {
      columns: 'last_error',
      filters: { status: 'eq.failed' },
      limit: MAX_FAILURE_SAMPLE,
    }),
  ]);

  const measured = [queued, processing, completed, failed].every((n) => n !== null);
  const oldestCreatedAt = oldestRows[0]?.created_at;
  const oldestAgeMs =
    typeof oldestCreatedAt === 'string' ? now - Date.parse(oldestCreatedAt) : Number.NaN;

  return {
    state,
    measured,
    counts: {
      queued: queued ?? 0,
      processing: processing ?? 0,
      completed: completed ?? 0,
      failed: failed ?? 0,
    },
    stale: stale ?? 0,
    oldestQueuedAgeSec:
      Number.isFinite(oldestAgeMs) && oldestAgeMs >= 0 ? Math.floor(oldestAgeMs / 1000) : null,
    ...summariseFailureReasons(failedRows),
    resumeRate: computeResumeRate(completed ?? 0, failed ?? 0),
  };
}
