import { getRedis, isRedisConfigured } from '@/lib/redis';

/**
 * مفتاح إيقاف MFA — يُقرأ **وقت الطلب**، لا وقت البناء.
 *
 * لماذا لا يكفي متغيّر بيئة؟ لأن قيم بيئة Vercel تُخبز في عملية النشر: تغييرها
 * ثم انتظار redeploy يعني أن مفتاح الإيقاف ليس مفتاحًا، بل قرار نشر جديد.
 * يقرأ هذا الملف الحالة من Upstash فيسري تغيير واحد خلال ثوانٍ.
 *
 * ## اقتصادات القراءة (بند مراجعة)
 *
 * القراءة من Redis في كل طلب موثّق تهدر quota الخطة المجانية وتضيف latency
 * لكل طلب — ومعظم المستخدمين بلا عامل، فلا قيمة للقراءة أصلًا.
 *
 * لذلك: **لا يُقرأ المخزن إلا حين يكون القرار على وشك الاعتماد عليه**
 * (`shouldEnforceAal2 && requiresAal2`). من لا تظهر له شاشة تحدٍّ لا يُكلَّف
 * قراءة. وفوق ذلك ذاكرة قصيرة (5 ثوانٍ) تمنع موجة قراءات عند كل تسجيل دخول،
 * وقيمة `false` تُمسك مدة أطول (30 ثانية) لأنها القرار الحسّاس.
 *
 * ## عند فشل القراءة
 *
 * يُفعَّل **enforce** (fail-closed للحماية): قراءة فاشلة تعني أننا لا نعرف
 * إن كان المفتاح قد سُحب، فالمضيّ بالمصادقة هو الخيار الآمن. ويبقى
 * `MFA_FEATURE_DISABLED=1` في البيئة خطَّ دفاع أخيرًا متاحًا دائمًا، لأنه يُقرأ
 * محليًا بلا شبكة.
 *
 * التعطيل العالمي عملية حساسة، فلا يُنصح بمفتاح بلا TTL: تعطيل منسي يبقى
 * للأبد. هذا الملف لا يكتب المفتاح ولا يعطّل المصادقة نفسها — AAL2 فقط.
 */

export const MFA_KILL_ENV = 'MFA_FEATURE_DISABLED';
/** المفتاح الموجود = معطّل. الحذف = مفعّل. لا تُحفظ فيه قيمة. */
export const MFA_KILL_REDIS_KEY = 'celasay:mfa:disabled';
/**
 * سقف عمر أي تعطيل: ساعتان. قراءة مفتاح بلا انتهاء تعني تعطيلًا منسيًّا يبقى
 * للأبد — وهذا أخطر من الميزة نفسها. القيمة تُقرأ من TTL المخزن (`TTL` في
 * Redis)، والقيمة الغائبة (−1 تعني «بلا انتهاء») تُعامل كمنتهية.
 */
export const MAX_KILL_TTL_SECONDS = 2 * 60 * 60;
const READ_TIMEOUT_MS = 1200;
/**
 * مدة واحدة لكلا القرارين، عمدًا.
 *
 * كان "معطّل" يُمسك 30 ثانية: أي أن إعادة تفعيل MFA تترك نافذة تصل إلى نصف
 * دقيقة لا يُطلب فيها AAL2 ممن عليه عامل. التماثل يُلغي تلك النافذة ويجعل
 * زمن انتشار أي تغيير واحدًا وسهل الشرح: 5 ثوانٍ.
 */
const CACHE_MS = 5_000;

export type MfaFlagSource = 'env' | 'redis' | 'cache' | 'default';

export interface MfaFlagState {
  enabled: boolean;
  source: MfaFlagSource;
}

function envKillSwitch(env: Record<string, string | undefined>): boolean {
  const raw = (env[MFA_KILL_ENV] || '').trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

// Cache is keyed by nothing: one deployment, one switch. Stored per process.
let cached: { state: MfaFlagState; until: number } | null = null;

/** Visible to tests; never called from application code. */
export function __resetMfaFlagCache(): void {
  cached = null;
}

export async function mfaFlagState(
  env: Record<string, string | undefined> = process.env,
  redisFactory: () => ReturnType<typeof getRedis> = () => getRedis(env),
  now: number = Date.now()
): Promise<MfaFlagState> {
  // Cheapest and always available, and it must win over a stale cache: an
  // operator who sets this expects it to apply on the next request.
  if (envKillSwitch(env)) return { enabled: false, source: 'env' };

  if (cached && now < cached.until) return { ...cached.state, source: 'cache' };

  if (!isRedisConfigured(env)) return { enabled: true, source: 'default' };
  const redis = redisFactory();
  if (!redis) return { enabled: true, source: 'default' };

  try {
    const timeout = Symbol('timeout');
    const probe = Promise.all([
      redis.get(MFA_KILL_REDIS_KEY),
      redis.ttl(MFA_KILL_REDIS_KEY),
    ]);
    const value: unknown = await Promise.race([
      probe,
      new Promise<typeof timeout>((resolve) => setTimeout(() => resolve(timeout), READ_TIMEOUT_MS)),
    ]);
    // A slow store is an unreadable switch, not a set key: the sentinel must be
    // distinguished by identity, never by comparing the returned string.
    if (value === timeout) {
      // Unreadable: enforce. Do not cache — the next request may read fine.
      return { enabled: true, source: 'default' };
    }
    const [key, ttl] = value as [string | null, number | null];
    const present = key !== null && key !== undefined;
    // TTL semantics from Redis: -1 = no expiry, -2 = missing key.
    // A kill key with no expiry, or one asking for longer than the cap, is not
    // honoured: an unexpiring global off-switch is the failure it prevents.
    const ttlNumber = typeof ttl === 'number' ? ttl : -1;
    const withinCap = ttlNumber > 0 && ttlNumber <= MAX_KILL_TTL_SECONDS;
    const state: MfaFlagState =
      present && withinCap
        ? { enabled: false, source: 'redis' }
        : { enabled: true, source: 'redis' };
    // A present-but-ignored key deserves a signal: it looks disabled to a human
    // reading Redis and is treated as enabled by the app.
    if (present && !withinCap) {
      // The message carries the exact command: an operator in an incident who
      // forgot EX needs the fix, not a description of the problem.
      console.error(
        `[mfa] kill key ignored: ttl=${ttlNumber} must be 1..${MAX_KILL_TTL_SECONDS}s. ` +
        `Fix: redis-cli SET ${MFA_KILL_REDIS_KEY} 1 EX 7200`
      );
    }
    cached = { state, until: now + CACHE_MS };
    return state;
  } catch {
    // Unreadable store: enforce rather than assume MFA was switched off.
    return { enabled: true, source: 'default' };
  }
}

export async function isMfaEnabled(
  env: Record<string, string | undefined> = process.env,
  redisFactory?: () => ReturnType<typeof getRedis>
): Promise<boolean> {
  return (await mfaFlagState(env, redisFactory)).enabled;
}
