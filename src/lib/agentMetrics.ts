import { getRedis, isRedisConfigured } from '@/lib/redis';

/**
 * عدّادات تشغيلية للذاكرة الدلالية (Cache Observability).
 *
 * المشكلة التي يحلّها هذا الملف: جدول `response_cache` يخبرنا **كم** إجابة
 * خُزّنت، لكنه لا يخبرنا **هل الكاش يعمل**: نسبة الإصابة (hit rate) تحتاج
 * عدّ محاولات البحث، وهذه لا تُستنتج من الصفوف المخزّنة.
 *
 * مصدران متعاونان:
 * - عدّاد داخل العملية (`memory`): يعمل دائماً — حتى بلا Redis — لكنه يبدأ من
 *   الصفر مع كل نسخة/بارد. صادق في حدوده ومعلن كذلك في `source`/`window`.
 * - عدّاد Redis (`redis`): تراكم مشترك بين النسخ، على مفاتيح يومية (UTC) بعمر
 *   8 أيام، فنقرأ نافذة متجددة 7 أيام بدل عدّاد أبدي لا معنى له.
 *
 * قواعد صارمة:
 * - لا بيانات شخصية ولا معرّفات مستخدمين ولا أسرار: مفاتيح ثابتة + أعداد فقط.
 * - التسجيل لا يرمي ولا يؤخّر الاستجابة: زيادة في الذاكرة فوراً، وكتابة Redis
 *   «أطلق وانسَ» مع التقاط الخطأ. الكاش تحسين لا عقد، وقياسه كذلك.
 */

/** بادئة مفاتيح Redis — ثابتة، بلا أي معرّف مستخدم. */
export const METRICS_KEY_PREFIX = 'celasay:metrics:cache';

/** نافذة القراءة المتجددة (أيام UTC). */
export const METRICS_WINDOW_DAYS = 7;

/** عمر مفتاح اليوم: النافذة + يوم احتياطي (8 أيام). */
const METRICS_TTL_SECONDS = (METRICS_WINDOW_DAYS + 1) * 24 * 60 * 60;

const DAY_MS = 86_400_000;

/** نتائج بحث الكاش — محدودة ومغلقة. */
export type CacheOutcome = 'hit-exact' | 'hit-semantic' | 'miss' | 'skipped';

export const CACHE_OUTCOMES: CacheOutcome[] = ['hit-exact', 'hit-semantic', 'miss', 'skipped'];

export interface CacheStats {
  /** مصدر الأرقام: Redis (مشترك) أو الذاكرة (نسخة واحدة). */
  source: 'redis' | 'memory';
  /** نافذة القياس: 7 أيام متجددة (Redis) أو عمر العملية (الذاكرة). */
  window: 'rolling-7d' | 'process';
  /** محاولات البحث الفعلية = إصابات + تفويت (بلا الطلبات المستبعدة). */
  lookups: number;
  hits: number;
  exactHits: number;
  semanticHits: number;
  misses: number;
  /** طلبات لم يحقّ لها الكاش أصلاً (بيانات شخصية/سياق/بثّ). */
  skipped: number;
  /** نسبة الإصابة 0..1، أو null حين لا توجد محاولات (لا صفر كاذب). */
  hitRate: number | null;
}

/** عدّاد الذاكرة: مصدر دائم، بسيط، ومحوَّل إلى صفر عند بداية العملية. */
const memoryCounts: Record<CacheOutcome, number> = {
  'hit-exact': 0,
  'hit-semantic': 0,
  miss: 0,
  skipped: 0,
};

/** هل سُجِّل أي شكل من القياس في هذه العملية؟ (يعتمد عليه فحص الصحة) */
let memoryTouched = false;

/** مفتاح اليوم بتوقيت UTC — تجزئة يومية تمنع عدّاداً أبدياً بلا دلالة. */
export function utcDayKey(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** مفتاح Redis لنتيجة بحث في يوم محدد. */
export function cacheMetricKey(day: string, outcome: CacheOutcome): string {
  return `${METRICS_KEY_PREFIX}:${day}:${outcome}`;
}

/**
 * تسجيل نتيجة بحث واحدة. الزيادة في الذاكرة متزامنة (تُقرأ فوراً في الاختبارات
 * وفي طلب الصحة التالي)، وكتابة Redis غير محجوبة.
 *
 * لا يرمي أبداً: أي خطأ Redis يُبتلع — فقدان عدّاد لا يجوز أن يفقد إجابة.
 */
export function recordCacheLookup(outcome: CacheOutcome): void {
  memoryCounts[outcome] += 1;
  memoryTouched = true;

  if (!isRedisConfigured()) return;
  const redis = getRedis();
  if (!redis) return;
  const key = cacheMetricKey(utcDayKey(), outcome);
  // «أطلق وانسَ» مقصود: مهلة Redis (2.5s) أطول من استجابة الكاش نفسها.
  void redis
    .incr(key)
    .then((value) => (value === 1 ? redis.expire(key, METRICS_TTL_SECONDS) : 0))
    .catch(() => 0);
}

/** تصفير عدّادات العملية — للاختبارات فقط. */
export function resetCacheMetrics(): void {
  for (const outcome of CACHE_OUTCOMES) memoryCounts[outcome] = 0;
  memoryTouched = false;
}

/** هل سُجِّل قياس في هذه العملية؟ */
export function hasMemoryMetrics(): boolean {
  return memoryTouched;
}

function statsFromCounts(
  counts: Record<CacheOutcome, number>,
  source: 'redis' | 'memory',
  window: 'rolling-7d' | 'process'
): CacheStats {
  const exactHits = counts['hit-exact'];
  const semanticHits = counts['hit-semantic'];
  const hits = exactHits + semanticHits;
  const misses = counts.miss;
  const lookups = hits + misses;
  return {
    source,
    window,
    lookups,
    hits,
    exactHits,
    semanticHits,
    misses,
    skipped: counts.skipped,
    hitRate: lookups > 0 ? hits / lookups : null,
  };
}

/**
 * قراءة السبعة أيام الأخيرة من Redis. `null` تعني: غير مهيّأ أو تعذّرت القراءة
 * — وحينها يرجع القارئ إلى عدّاد الذاكرة بصدق بدل تلفيق أرقام.
 */
async function readRedisCacheCounts(
  now: number
): Promise<Record<CacheOutcome, number> | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const keys: string[] = [];
    for (let offset = 0; offset < METRICS_WINDOW_DAYS; offset += 1) {
      const day = utcDayKey(now - offset * DAY_MS);
      for (const outcome of CACHE_OUTCOMES) keys.push(cacheMetricKey(day, outcome));
    }
    const values = await redis.mget<(number | string | null)[]>(...keys);
    // عدد قيم مختلف عن عدد المفاتيح = لقطة ناقصة لا تُجمَع ولا تُصدَّق.
    if (!Array.isArray(values) || values.length !== keys.length) return null;
    const counts: Record<CacheOutcome, number> = {
      'hit-exact': 0,
      'hit-semantic': 0,
      miss: 0,
      skipped: 0,
    };
    keys.forEach((key, index) => {
      const outcome = key.slice(key.lastIndexOf(':') + 1) as CacheOutcome;
      const n = Number(values[index]);
      if (Number.isFinite(n) && n > 0) counts[outcome] += n;
    });
    return counts;
  } catch {
    return null;
  }
}

/**
 * لقطة إحصاءات الكاش. تفضّل Redis (مشترك بين النسخ) وترتد إلى الذاكرة بهدوء.
 */
export async function getCacheStats(now: number = Date.now()): Promise<CacheStats> {
  const redisCounts = await readRedisCacheCounts(now);
  if (redisCounts) return statsFromCounts(redisCounts, 'redis', 'rolling-7d');
  return statsFromCounts({ ...memoryCounts }, 'memory', 'process');
}
