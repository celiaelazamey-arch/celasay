import { logStructuredEvent } from '@/lib/structuredLog';
import {
  releaseWorkspaceQuota,
  reserveWorkspaceQuota,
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

/** وحدة واحدة لكل محاولة — السقف اليومي هو ما يحدّ الاستهلاك، لا وزن الوضع. */
export const QUOTA_UNITS_PER_TURN = 1;

export interface QuotaDeps {
  reserve: (input: {
    userId: string;
    requestId: string;
    amount: number;
  }) => Promise<ReserveWorkspaceQuotaOutcome>;
  release: (input: { userId: string; requestId: string }) => Promise<ReleaseWorkspaceQuotaOutcome>;
}

const defaultDeps: QuotaDeps = {
  reserve: reserveWorkspaceQuota,
  release: releaseWorkspaceQuota,
};

export interface PendingQuota {
  userId: string;
  requestId: string;
}

export type QuotaDenial = {
  status: 429 | 503;
  error: string;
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

/** ثوانٍ حتى منتصف ليل UTC التالي — الترويسة `Retry-After` لهذا الغرض. */
export function secondsUntilNextUtcDay(now: Date = new Date()): number {
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextMidnight - now.getTime()) / 1000));
}

/**
 * ترجمة أسباب الحجز إلى استجابة — بلا تفاصيل مزوّد. `quota-exceeded` وحدها
 * تعني «السقف»، وما عداها تعني «لا نستطيع أن نضمن السقف» ⇒ فشل مغلق.
 */
export function quotaDenialFor(
  reason: ReserveWorkspaceQuotaFailure | 'exception',
  now: Date = new Date()
): QuotaDenial {
  if (reason === 'quota-exceeded') {
    return { status: 429, error: QUOTA_DENIED_CODE, retryAfterSec: secondsUntilNextUtcDay(now) };
  }
  return { status: 503, error: QUOTA_UNAVAILABLE_CODE };
}

/**
 * يحجز قبل أي نداء للمزوّد. يعيد `pending: null` حين يكون الفرض مطفأً أو الهوية
 * معفاة — وفارق `null` مقصود: «لا شيء يُستردّ لاحقًا» ليست «فشلًا».
 */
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
  const requestId =
    options.requestId ?? `agent:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
  const amount = options.amount ?? QUOTA_UNITS_PER_TURN;

  let reserved: ReserveWorkspaceQuotaOutcome;
  try {
    reserved = await deps.reserve({ userId, requestId, amount });
  } catch {
    // العميل لا يرمي بالعقد؛ وإن رمى فالحكم نفسه: لا نمرّر بلا سقف مضمون.
    reserved = { ok: false, reason: 'unavailable' };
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
