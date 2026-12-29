import { logStructuredEvent } from '@/lib/structuredLog';
import {
  ensureWorkspaceQuota,
  releaseWorkspaceQuota,
  reserveWorkspaceQuota,
  UUID_PATTERN,
  type EnsureWorkspaceQuotaOutcome,
  type ReleaseWorkspaceQuotaOutcome,
  type ReserveWorkspaceQuotaFailure,
  type ReserveWorkspaceQuotaOutcome,
} from '@/lib/workspaceQuotas';

/**
 * سقف الاستهلاك في `/api/agent` — «مفتوح للجميع» لا يعني «مفتوح بلا سقف».
 *
 * ## لماذا هذا الملف موجود
 * `workspaceQuotas` و`quotaReservation` كُتبا واختُبرا، ولم يكن يستوردهما أي
 * مسار في `src/app/api`. فكان أي مستخدم جديد — بعد فتح التسجيل الذاتي — يستهلك
 * مفاتيح المزوّدين بلا سقف. هذا الملف هو الوصلة الوحيدة بين العقد القائم والمسار.
 *
 * ## العقد الذي نستخدمه كما هو (لا ننسخه)
 * `reserve` يخصم الوحدات **قبل** النداء، و`release` يستردّها بإعادة نداء واحدة
 * غير حساسة للتكرار (الدفتر في SQL يجعل أي تكرار no-op). فالنجاح = **بقاء الخصم**
 * (`quotaReservation` يوثّق ذلك: عملٌ اكتمل يُحتسب)، والفشل = استرداد صريح.
 * لا يوجد «نداء تثبيت» ثانٍ لأن الدفتر لا يحتاجه.
 *
 * ## الفشل المغلق
 * أي تعذّر في **الحجز** (جدول ناقص · شبكة · مدخلات) يمنع النداء ويُعيد 503
 * `quota-unavailable`، ولا يُمرّر الطلب إلى المزوّد. وأي تعذّر في **الاسترداد**
 * يُسجَّل ولا يمسخ الاستجابة الأصلية (المستخدم لا يخسر ردًّا بسبب تعطّل الاسترداد).
 *
 * ## العلم
 * `AGENT_QUOTA_ENFORCEMENT=1` يُشغّل الفرض. مطفأ افتراضيًا عن قصد: مشروع الإنتاج
 * لا يملك كل ترحيلات الحصص بحسب `docs/ENV-MATRIX.md`، وتشغيل الفرض قبل الترحيل
 * يُسقط كل نداء بـ503. الترتيب الصحيح: تحقّق من الجدول على الإنتاج ← ثم أَشعل العلم.
 */

export const QUOTA_ENFORCEMENT_ENV = 'AGENT_QUOTA_ENFORCEMENT';

/** بيئة الحصص: مفاتيح نصية فقط — تكفي ولا تُلزم الاختبار بـ`ProcessEnv`. */
export type QuotaEnv = Record<string, string | undefined>;
export const QUOTA_DENIED_CODE = 'quota_exceeded';
export const QUOTA_UNAVAILABLE_CODE = 'quota-unavailable';

/** وحدة واحدة لكل محاولة — السقف التراكمي هو ما يحدّ الاستهلاك، لا وزن الوضع. */
export const QUOTA_UNITS_PER_TURN = 1;

export interface QuotaDeps {
  reserve: (input: {
    userId: string;
    requestId: string;
    amount: number;
  }) => Promise<ReserveWorkspaceQuotaOutcome>;
  release: (input: { userId: string; requestId: string }) => Promise<ReleaseWorkspaceQuotaOutcome>;
  /** بذر الصفّ عند أول استخدام — يُستدعى فقط عند `quota-not-configured`. */
  ensure?: (userId: string) => Promise<EnsureWorkspaceQuotaOutcome>;
}

const defaultDeps: QuotaDeps = {
  reserve: reserveWorkspaceQuota,
  release: releaseWorkspaceQuota,
  ensure: ensureWorkspaceQuota,
};

export interface PendingQuota {
  userId: string;
  requestId: string;
}

export type QuotaDenial = {
  status: 429 | 503;
  error: string;
  /** legacy hint; cumulative workspace quota never populates it. */
  retryAfterSec?: number;
};

export type BeginQuotaOutcome =
  | { ok: true; pending: PendingQuota | null }
  | { ok: false; denial: QuotaDenial };

export function quotaEnforcementEnabled(env: QuotaEnv = process.env): boolean {
  return String(env[QUOTA_ENFORCEMENT_ENV] ?? '').trim() === '1';
}

/** قائمة المشرفين — تُقرأ من `ADMIN_USER_IDS` كما يفعل كل مسار إداري آخر. */
export function quotaAdmins(env: QuotaEnv = process.env): Set<string> {
  return new Set(
    String(env.ADMIN_USER_IDS ?? '')
      .split(/[\s,;]+/)
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isQuotaExempt(userId: string, env: QuotaEnv = process.env): boolean {
  if (!userId) return false;
  return quotaAdmins(env).has(userId.trim().toLowerCase());
}

/** ثوانٍ حتى منتصف ليل UTC التالي — للحدود الدورية فقط. */
export function secondsUntilNextUtcDay(now: Date = new Date()): number {
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextMidnight - now.getTime()) / 1000));
}

/**
 * ترجمة أسباب الحجز إلى استجابة — بلا تفاصيل مزوّد. `quota-exceeded` وحدها
 * تعني «السقف»، وما عداها تعني «لا نستطيع أن نضمن السقف» ⇒ فشل مغلق.
 * السقف التراكمي بلا إعادة ضبط دورية، لذا لا `Retry-After` حتى منتصف UTC.
 */
export function quotaDenialFor(
  reason: ReserveWorkspaceQuotaFailure | 'exception',
  now: Date = new Date()
): QuotaDenial {
  // Keep the old optional time argument for callers of daily-quota helpers.
  void now;
  if (reason === 'quota-exceeded') {
    return { status: 429, error: QUOTA_DENIED_CODE };
  }
  return { status: 503, error: QUOTA_UNAVAILABLE_CODE };
}

/**
 * يحجز قبل أي نداء للمزوّد. يعيد `pending: null` حين يكون الفرض مطفأً أو الهوية
 * معفاة — وفارق `null` مقصود: «لا شيء يُستردّ لاحقًا» ليست «فشلًا».
 */
async function tryReserve(
  deps: QuotaDeps,
  input: { userId: string; requestId: string; amount: number }
): Promise<ReserveWorkspaceQuotaOutcome> {
  try {
    return await deps.reserve(input);
  } catch {
    // العميل لا يرمي بالعقد؛ وإن رمى فالحكم نفسه: لا نمرّر بلا سقف مضمون.
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * معرّف حجز **بصيغة UUID** — لا سلسلة مزخرفة.
 *
 * عمود `workspace_quota_reservations.request_id` من نوع `uuid`، و`reserveWorkspaceQuota`
 * يرفض أي معرّف لا يطابق `UUID_PATTERN` بـ`invalid-input` — الذي يُترجَم هنا إلى
 * 503 فشل مغلق. أي صيغة أخرى (`agent:<ts>:<rand>`) كانت ستُسقط **كل** نداء وكيل
 * لحظة تشغيل العلم. الاختبار يمنع رجوعها.
 */
export function createQuotaRequestId(): string {
  return globalThis.crypto.randomUUID().toLowerCase();
}

/** هل يصلح هذا المعرّف للحجز فعلًا؟ مصدر الحكم هو نمط العميل نفسه لا نسخة ثانية. */
export function isReservableRequestId(value: string): boolean {
  return UUID_PATTERN.test(value.trim().toLowerCase());
}

export async function beginAgentQuota(
  userId: string,
  options: {
    env?: QuotaEnv;
    deps?: Partial<QuotaDeps>;
    requestId?: string;
    now?: Date;
    amount?: number;
  } = {}
): Promise<BeginQuotaOutcome> {
  const env = options.env ?? process.env;
  if (!quotaEnforcementEnabled(env)) return { ok: true, pending: null };
  if (isQuotaExempt(userId, env)) return { ok: true, pending: null };
  if (!userId) return { ok: false, denial: quotaDenialFor('invalid-input', options.now) };

  const deps: QuotaDeps = { ...defaultDeps, ...options.deps };
  const requestId = options.requestId ?? createQuotaRequestId();
  const amount = options.amount ?? QUOTA_UNITS_PER_TURN;

  let reserved = await tryReserve(deps, { userId, requestId, amount });

  // حساب بلا صفّ حصة (تسجيل جديد، أو حساب أقدم من البذر): نبذره مرة واحدة بسقف
  // المالك، ثم نعيد الحجز بنفس المفتاح. `ensure` لا يفعل شيئًا إن كان الصفّ قائمًا،
  // وإعادة الحجز بنفس المعرّف غير حساسة للتكرار في الدفتر.
  if (!reserved.ok && reserved.reason === 'quota-not-configured' && deps.ensure) {
    let ensured: EnsureWorkspaceQuotaOutcome;
    try {
      ensured = await deps.ensure(userId);
    } catch {
      ensured = { ok: false, reason: 'unavailable' };
    }
    if (ensured.ok) {
      logStructuredEvent('quota.provisioned', 'ok', { requestId, quotaLimit: ensured.quota_limit });
      reserved = await tryReserve(deps, { userId, requestId, amount });
    } else {
      logStructuredEvent('quota.ensure_failed', ensured.reason, { requestId });
    }
  }

  if (!reserved.ok) {
    logStructuredEvent('quota.reserve_failed', reserved.reason, { requestId });
    return { ok: false, denial: quotaDenialFor(reserved.reason, options.now) };
  }
  return { ok: true, pending: { userId, requestId } };
}

/**
 * يُستدعى مرة واحدة عند المخرج النهائي للمسار. النجاح لا يفعل شيئًا (الخصم قائم
 * بالحجز)، والفشل يستردّ. لا يرمي أبدًا: مسار خطأ لا يجوز أن يفشل بسبب الاسترداد.
 */
export async function settleAgentQuota(
  pending: PendingQuota | null,
  status: number,
  options: { deps?: Partial<QuotaDeps> } = {}
): Promise<'none' | 'kept' | 'released'> {
  if (!pending) return 'none';
  if (status < 400) return 'kept';
  const deps: QuotaDeps = { ...defaultDeps, ...options.deps };
  try {
    const outcome = await deps.release({ userId: pending.userId, requestId: pending.requestId });
    if (!outcome.ok) {
      logStructuredEvent('quota.release_failed', outcome.reason, { requestId: pending.requestId });
      return 'kept';
    }
    return 'released';
  } catch {
    logStructuredEvent('quota.release_failed', 'exception', { requestId: pending.requestId });
    return 'kept';
  }
}
