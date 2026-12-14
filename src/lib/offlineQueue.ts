import { sunnahAnswer } from '@/lib/sunnah';
import { checkTurn } from '@/lib/quranCharter';
import { buildHeaders } from '@/app/api/supabase/route';
import { resolveServiceEnv, type SupabaseServiceEnv } from '@/lib/supabaseServiceEnv';
import type { TaskBudgetInfo } from '@/lib/taskBudget';
import type { AgentMode } from '@/types/arena';

/**
 * طابور المهام للوضع غير المتصل (Supabase، service_role فقط).
 *
 * المبدأ: عمل المستخدم لا يُرمى عند نفاد حصة المزوّد أو انقطاع الشبكة. يُحفظ
 * الطلب كمهمة مؤجلة ويُنفَّذ لاحقاً عبر معالج تصريف خفيف، مع معرفة تكرار
 * (idempotency_key) تمنع إنشاء مهمتين لنفس الطلب.
 *
 * أمان صريح:
 * - لا تُخزَّن مفاتيح API إطلاقاً (BYOK لا يُثبَّت في القاعدة). المهام المؤجلة
 *   تُنفَّذ بمزوّدي الخادم المهيّئين فقط؛ وإن لم يوجد مزوّد خادم تفشل المهمة
 *   برمز صادق `no-server-provider` بدل الادعاء بالنجاح.
 * - لا يُدرَج طلب فيه بيانات شخصية محجوبة (نفس قاعدة الكاش): لا PII في القاعدة.
 * - كل الدوال best-effort: فشل الشبكة/الإعداد يعيد null/false بلا رمي.
 */

const QUEUE_HTTP_TIMEOUT_MS = 1_500;

/** حدّ المحاولات لكل مهمة — يُحترم في السحب وفي وسم الفشل النهائي. */
export const QUEUE_MAX_ATTEMPTS = 3;
/** دفعة التصريف الافتراضية — صغيرة احتراماً لسقف 60 ثانية في Vercel. */
export const QUEUE_DRAIN_BATCH = 3;
/** سقف حجم الحمولة المؤجلة (بالبايت) — حماية من إغراق الجدول. */
export const MAX_QUEUED_PAYLOAD_BYTES = 32 * 1024;
/** نمط معرف التكرار — مطابق لقيد الجدول (8–128 محرفاً آمناً). */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

export type OfflineJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface OfflineJobFile {
  path: string;
  content: string;
  language: string;
}

/** حمولة المهمة المؤجلة — بلا أي بيانات اعتماد. */
export interface OfflineJobPayload {
  prompt: string;
  lang: 'ar' | 'en';
  mode: AgentMode;
  modelId: string;
  files?: OfflineJobFile[];
  /**
   * تقدير الكلفة وسقف المهمة وقت الإدراج (وحدات داخلية — انظر taskBudget).
   * اختياري للتوافق مع المهام المدرجة قبل الميزانية؛ التصريف يعيد تقدير
   * غيابها عند التسوية ويوسم الأساس صراحة.
   */
  budget?: TaskBudgetInfo;
}

export interface OfflineJob {
  id: string;
  user_id: string;
  idempotency_key: string;
  payload: OfflineJobPayload;
  status: OfflineJobStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  result_text: string | null;
  created_at: string;
  updated_at: string;
}

export function resolveQueueEnv(
  env: Record<string, string | undefined> = process.env
): SupabaseServiceEnv | null {
  return resolveServiceEnv(env);
}

/**
 * معرف تكرار مشتقّ من المحتوى: نفس المستخدم بنفس الطلب ⟵ نفس المفتاح، فلا
 * تتكرر المهمة عند إعادة الإرسال بعد 202 أو بعد انقطاع الرد.
 */
export async function deriveIdempotencyKey(
  userId: string,
  payload: Pick<OfflineJobPayload, 'prompt' | 'mode' | 'modelId' | 'lang' | 'files'>
): Promise<string> {
  // Do not normalize the prompt or discard files: two different requests must
  // never share an idempotency key merely because their normalized text matches.
  // JSON also keeps field boundaries unambiguous when content contains NULs or
  // other delimiter-like characters.
  const data = new TextEncoder().encode(
    JSON.stringify({
      userId,
      mode: payload.mode,
      modelId: payload.modelId,
      lang: payload.lang,
      prompt: payload.prompt,
      files: (payload.files ?? []).map((file) => ({
        path: file.path,
        content: file.content,
        language: file.language,
      })),
    })
  );
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * هل هذا الفشل «قابل للتأجيل»؟ نفاد الحصة (429)، المهلة، أو انقطاع الوصول
 * للمزوّد. أخطاء أخرى (مفتاح خاطئ، عنوان baseUrl غير صالح، رد فارغ) ليست
 * تأجيلاً بل إصلاحاً — فتُترك للمستخدم فوراً.
 */
export function isDeferrableFailure(reason: string): boolean {
  return (
    reason === 'upstream-http-429' ||
    reason === 'upstream-http-402' ||
    reason === 'upstream-timeout' ||
    reason === 'external-llm-error' ||
    reason === 'upstream-stream-error'
  );
}

export interface QueueEligibilityInput {
  wantsStream: boolean;
  mode: AgentMode;
  /** عدد ما حجبه piiGuard — أي قيمة > 0 تمنع التخزين. */
  piiRedactions: number;
  prompt: string;
  payloadBytes: number;
  /** المستخدم ألغى التأجيل صراحةً (queueOnQuotaExhausted: false). */
  optedOut: boolean;
}

export function isQueueEligible(input: QueueEligibilityInput): boolean {
  if (input.optedOut) return false;
  if (input.wantsStream) return false; // بثّ حي عاجل — لا يُؤجَّل
  if (input.mode === 'battle') return false;
  if (input.piiRedactions > 0) return false; // لا بيانات شخصية في القاعدة
  if (!input.prompt.trim()) return false;
  return input.payloadBytes <= MAX_QUEUED_PAYLOAD_BYTES;
}

/** حجم الحمولة بالبايت كما ستُخزَّن (UTF-8). */
export function payloadByteSize(payload: OfflineJobPayload): number {
  return new TextEncoder().encode(JSON.stringify(payload)).byteLength;
}

/**
 * إدراج مهمة — مع احترام معرف التكرار. يعيد `{id, deduplicated}` أو null عند
 * الفشل. التكرار يُكتشف بـ (user_id, idempotency_key) لا بنص الطلب.
 */
export async function enqueueOfflineJob(
  env: SupabaseServiceEnv | null,
  params: {
    userId: string;
    idempotencyKey: string;
    payload: OfflineJobPayload;
    maxAttempts?: number;
  }
): Promise<{ id: string; deduplicated: boolean } | null> {
  if (!env) return null;
  if (!IDEMPOTENCY_KEY_PATTERN.test(params.idempotencyKey)) return null;
  try {
    const res = await fetch(`${env.url}/rest/v1/offline_agent_queue?on_conflict=user_id,idempotency_key`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        ...buildHeaders(env.serviceKey),
        Prefer: 'resolution=ignore-duplicates,return=representation',
      },
      signal: AbortSignal.timeout(QUEUE_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        user_id: params.userId,
        idempotency_key: params.idempotencyKey,
        payload: params.payload,
        max_attempts: params.maxAttempts ?? QUEUE_MAX_ATTEMPTS,
      }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { id?: string }[];
    const inserted = Array.isArray(rows) ? rows[0] : undefined;
    if (inserted?.id) return { id: inserted.id, deduplicated: false };

    // صف موجود بنفس المفتاح (ignore-duplicates يعيد مصفوفة فارغة) — نعيده.
    const existing = await fetch(
      `${env.url}/rest/v1/offline_agent_queue?select=id&user_id=eq.${encodeURIComponent(
        params.userId
      )}&idempotency_key=eq.${encodeURIComponent(params.idempotencyKey)}&limit=1`,
      {
        method: 'GET',
        cache: 'no-store',
        redirect: 'error',
        headers: buildHeaders(env.serviceKey),
        signal: AbortSignal.timeout(QUEUE_HTTP_TIMEOUT_MS),
      }
    );
    if (!existing.ok) return null;
    const found = (await existing.json()) as { id?: string }[];
    const row = Array.isArray(found) ? found[0] : undefined;
    return row?.id ? { id: row.id, deduplicated: true } : null;
  } catch {
    return null;
  }
}

export type QueueClaimFailureReason = 'http' | 'network' | 'invalid-response';

/** A claim failure is not an empty queue; callers must not turn it into success. */
export class QueueClaimError extends Error {
  readonly reason: QueueClaimFailureReason;
  readonly status: number | null;

  constructor(reason: QueueClaimFailureReason, status: number | null = null) {
    super(`queue-claim-${reason}`);
    this.name = 'QueueClaimError';
    this.reason = reason;
    this.status = status;
  }
}

/**
 * سحب ذرّي لمهام معلّقة عبر `claim_offline_jobs` (for update skip locked):
 * معالجان متزامنان لا يأخذان المهمة نفسها، والحد الأقصى محترم في SQL أيضاً.
 * [] تعني نجاحاً حقيقياً بلا مهام؛ أي فشل يرفع QueueClaimError.
 */
export async function claimQueuedJobs(
  env: SupabaseServiceEnv | null,
  limit: number = QUEUE_DRAIN_BATCH,
  userId: string | null = null
): Promise<OfflineJob[]> {
  if (!env) return [];
  let res: Response;
  try {
    res = await fetch(`${env.url}/rest/v1/rpc/claim_offline_jobs`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(QUEUE_HTTP_TIMEOUT_MS),
      body: JSON.stringify({ p_limit: limit, p_user_id: userId }),
    });
  } catch {
    throw new QueueClaimError('network');
  }
  if (!res.ok) throw new QueueClaimError('http', res.status);

  let rows: unknown;
  try {
    rows = await res.json();
  } catch {
    throw new QueueClaimError('invalid-response');
  }
  if (!Array.isArray(rows)) throw new QueueClaimError('invalid-response');
  return rows as OfflineJob[];
}

async function patchJob(
  env: SupabaseServiceEnv,
  id: string,
  patch: Record<string, unknown>
): Promise<boolean> {
  try {
    const res = await fetch(
      `${env.url}/rest/v1/offline_agent_queue?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        cache: 'no-store',
        redirect: 'error',
        headers: { ...buildHeaders(env.serviceKey), Prefer: 'return=minimal' },
        signal: AbortSignal.timeout(QUEUE_HTTP_TIMEOUT_MS),
        body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function markJobCompleted(
  env: SupabaseServiceEnv | null,
  id: string,
  resultText: string
): Promise<boolean> {
  if (!env) return false;
  return patchJob(env, id, { status: 'completed', result_text: resultText.slice(0, 200_000), last_error: null });
}

/**
 * وسم فشل: ما دامت المحاولات تحت السقف تعود المهمة إلى `queued` ليأخذها
 * تصريف لاحق؛ وعند بلوغ السقف تصبح `failed` نهائياً (لا حلقات لا نهائية).
 */
export async function markJobFailed(
  env: SupabaseServiceEnv | null,
  id: string,
  error: string,
  attempts: number,
  maxAttempts: number = QUEUE_MAX_ATTEMPTS
): Promise<boolean> {
  if (!env) return false;
  const exhausted = attempts >= maxAttempts;
  return patchJob(env, id, {
    status: exhausted ? 'failed' : 'queued',
    last_error: error.slice(0, 500),
  });
}

export interface DrainSummary {
  claimed: number;
  completed: number;
  failed: number;
  ids: string[];
}

/**
 * تصريف دفعة: سحب ← تنفيذ ← وسم النتيجة. المنفّذ يُمرَّر من المسار (يفصل
 * منطق النموذج عن التخزين، ويجعل الاختبار حتمياً).
 */
export interface DrainJobOutcome {
  status: 'completed' | 'failed';
  reason?: string;
  /** أُنجزت من سجل محلي ($0) لا من مزوّد — لا تُسوّى في دفتر الإنفاق. */
  local?: boolean;
}

export async function drainOfflineQueue(
  env: SupabaseServiceEnv | null,
  options: {
    limit?: number;
    /** حصر التصريف في مهام مستخدم واحد (مسار الطلب المعتاد) — null = كل الطابور. */
    userId?: string | null;
    run: (job: OfflineJob) => Promise<string>;
    /**
     * إشعار بنتيجة نهائية مؤكدة (نجاح موثّق أو فشل مستنفد المحاولات).
     * لا يُستدعى للمهام المعاد جدولتها — حجزها ما زال قائمًا. فشله لا
     * يكسر التصريف أبدًا (يُبتلع هنا عمدًا: الدفتر تابع لا قائد).
     */
    onOutcome?: (job: OfflineJob, outcome: DrainJobOutcome) => void | Promise<void>;
  }
): Promise<DrainSummary> {
  const summary: DrainSummary = { claimed: 0, completed: 0, failed: 0, ids: [] };
  if (!env) return summary;

  const jobs = await claimQueuedJobs(env, options.limit ?? QUEUE_DRAIN_BATCH, options.userId ?? null);
  summary.claimed = jobs.length;

  const notify = async (job: OfflineJob, outcome: DrainJobOutcome): Promise<void> => {
    try {
      await options.onOutcome?.(job, outcome);
    } catch {
      // الدفتر تابع: أي فشل في الإشعار لا يُسقط تصريف بقية الدفعة.
    }
  };

  for (const job of jobs) {
    summary.ids.push(job.id);
    try {
      // Legacy jobs may predate the charter. Never auto-retry a human decision.
      const stop = checkTurn(job.payload.prompt, job.payload.files);
      if (stop) {
        await markJobFailed(env, job.id, `charter-${stop.decision}:${stop.rule}`, job.attempts, 0);
        summary.failed += 1;
        await notify(job, { status: 'failed', reason: `charter-${stop.decision}` });
        continue;
      }
      const localText = sunnahAnswer(job.payload.prompt, job.payload.lang);
      const text = localText ?? await options.run(job);
      if (!text.trim()) throw new Error('empty-result');
      const ok = await markJobCompleted(env, job.id, text);
      if (ok) {
        summary.completed += 1;
        await notify(job, { status: 'completed', local: localText !== null });
      } else summary.failed += 1;
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'execution-failed';
      await markJobFailed(env, job.id, reason, job.attempts, job.max_attempts);
      summary.failed += 1;
      // نتيجة نهائية فقط عند استنفاد المحاولات — غيرها إعادة جدولة وحجزها قائم.
      if (job.attempts >= job.max_attempts) {
        await notify(job, { status: 'failed', reason });
      }
    }
  }

  return summary;
}
