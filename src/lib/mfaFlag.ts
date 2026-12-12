import { getRedis, isRedisConfigured } from '@/lib/redis';

/**
 * مفتاح إيقاف MFA — يُقرأ **وقت الطلب**، لا وقت البناء.
 *
 * لماذا لا يكفي متغيّر بيئة؟ لأن قيم بيئة Vercel تُخبز في عملية النشر: تغييرها
 * ثم انتظار redeploy يعني أن مفتاح الإيقاف ليس مفتاحًا، بل قرار نشر جديد. هذا
 * الملف يقرأ الحالة من Upstash (الموجود أصلًا في هذا المشروع لـ rate limiting)
 * في كل طلب، فتغيير مفتاح Redis واحد يسري خلال ثوانٍ.
 *
 * ترتيب الأولوية، وكل فرع مقصود:
 * 1. `MFA_FEATURE_DISABLED=1` في البيئة ⟵ يُعطّل فورًا، حتى لو Redis يقول مفعّل.
 *    (خط الدفاع الأخير حين يتعذّر الوصول إلى Redis.)
 * 2. وجود مفتاح `celasay:mfa:disabled` في Redis ⟵ معطّل.
 * 3. تعذّر قراءة Redis ⟵ **يفتح** الميزة (fail-open هنا مقصود: مفتاح إيقاف
 *    لا يمكن قراءته ليس سببًا لتعطيل تسجيل الدخول بالبريد لكل المستخدمين.
 *    العكس — fail-closed — يحوّل عطل Redis إلى إغلاق كامل للتطبيق.)
 *
 * لا يقرأ هذا الملف أسرارًا ولا يعيدها؛ يعيد حالة فقط.
 */

export const MFA_KILL_ENV = 'MFA_FEATURE_DISABLED';
/** المفتاح الموجود = معطّل. الحذف = مفعّل. لا تُحفظ فيه قيمة. */
export const MFA_KILL_REDIS_KEY = 'celasay:mfa:disabled';
const READ_TIMEOUT_MS = 1200;

export type MfaFlagSource = 'env' | 'redis' | 'default';

export interface MfaFlagState {
  /** false ⟵ الميزة معطّلة: تُرفض إجراءات الإدارة، ويلتزم الدخول AAL1. */
  enabled: boolean;
  source: MfaFlagSource;
}

function envKillSwitch(env: Record<string, string | undefined>): boolean {
  const raw = (env[MFA_KILL_ENV] || '').trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

/**
 * يقرأ الحالة الفعلية. `redis` قابل للحقن للاختبار، ولا يُنشأ عند غياب الإعداد.
 */
export async function mfaFlagState(
  env: Record<string, string | undefined> = process.env,
  redisFactory: () => ReturnType<typeof getRedis> = () => getRedis(env)
): Promise<MfaFlagState> {
  if (envKillSwitch(env)) return { enabled: false, source: 'env' };
  if (!isRedisConfigured(env)) return { enabled: true, source: 'default' };

  const redis = redisFactory();
  if (!redis) return { enabled: true, source: 'default' };

  try {
    const timeout = Symbol('timeout');
    const value: unknown = await Promise.race([
      redis.get(MFA_KILL_REDIS_KEY),
      new Promise<typeof timeout>((resolve) => setTimeout(() => resolve(timeout), READ_TIMEOUT_MS)),
    ]);
    // A slow store is an unreadable switch, not a set key: the sentinel must be
    // distinguished by identity, never by comparing the returned string.
    if (value === timeout) return { enabled: true, source: 'default' };
    return value === null || value === undefined
      ? { enabled: true, source: 'redis' }
      : { enabled: false, source: 'redis' };
  } catch {
    // A kill switch we cannot read must not take the whole login flow down.
    return { enabled: true, source: 'default' };
  }
}

export async function isMfaEnabled(
  env: Record<string, string | undefined> = process.env,
  redisFactory?: () => ReturnType<typeof getRedis>
): Promise<boolean> {
  return (await mfaFlagState(env, redisFactory)).enabled;
}
