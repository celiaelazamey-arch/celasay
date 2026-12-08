/**
 * semanticProbe.ts — تسجيل عينات قياس الكاش الدلالي، بلا نصوص.
 *
 * المشكلة التي يحلها: عتبة 0.92 مقيسة على 42 زوجاً صناعياً. لمعرفة تكرار
 * الفخاخ في الواقع (وثمن خطأها) نحتاج قياساً على استعلامات حقيقية — بلا أن
 * نصبح مخزناً لمحتوى المستخدم.
 *
 * المبدأ: **لا نص يغادر هذا الملف.** ما يُحسب هنا (بصمة الزوج، التشابه، عدد
 * الكلمات الفارقة) هو كل ما يُرسل إلى القاعدة. النص يُستخدم في الذاكرة فقط،
 * ثم يُهمل. تفريغ الكلمة الوظيفية والترتيب والنفي يحدث قبل أي حساب، وإلا
 * صار عدّ «الكلمات الفارقة» كاذباً: سؤالان متكافئان يختلفان في ترتيب الكلمات
 * أو في توكيد سلبي كانا سيُحسبان فخّين، فيرتفع معدل الإنذار بلا سبب.
 *
 * القرارات والحدود: docs/SEMANTIC-SAMPLE-COLLECTION-AR.md
 */

import { buildHeaders } from '@/app/api/supabase/route';
import { lightStemWord, normalizeForEmbedding } from '@/lib/semanticMemory';

/** سقف الصفوف اليومي — مطابق لقيد الترحيل 20261212000000. */
export const MAX_PROBE_ROWS_DAILY = 5_000;
/** العينة العشوائية: ربع الطلبات المؤهلة، لا كلها. */
export const PROBE_SAMPLE_RATE = 0.25;
/** أقل تشابه يستحق التسجيل: ما دون ذلك ليس قريباً من العتبة أصلاً. */
export const MIN_PROBE_SIMILARITY = 0.6;
/** مهلة الكتابة — الكاش لا ينتظر القياس. */
const PROBE_HTTP_TIMEOUT_MS = 1_000;

/**
 * كلمات وظيفية: لا تحمل موضوعاً. تُحذف قبل مقارنة مجموعتي الكلمات.
 * تشمل أدوات النفي لأن الفخ الحقيقي (إثبات/نفي) يجب أن يُحسب — والنفي هنا
 * كلمة محتوى لا كلمة وظيفية، وإلا لخفى أخطر أنواع الفخاخ.
 */
const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'do', 'does', 'did',
  'how', 'what', 'when', 'where', 'why', 'which', 'i', 'me', 'my', 'we', 'you',
  'to', 'of', 'in', 'on', 'for', 'with', 'and', 'or', 'it', 'that', 'this',
  'should', 'could', 'would', 'can', 'please', 'right', 'now', 'from', 'by',
  'ما', 'ماذا', 'هل', 'في', 'من', 'على', 'الى', 'إلى', 'ان', 'أن', 'هو', 'هي',
  'هذا', 'هذه', 'لي', 'لك', 'ثم', 'او', 'أو', 'و', 'ال', 'عن', 'كيف', 'ازاي',
  'إزاي', 'متي', 'متى', 'لماذا', 'من فضلك', 'بس', 'لو', 'يا',
]);

const ARABIC_RE = /[\u0600-\u06FF]/;
const LATIN_RE = /[a-z]/i;

export interface ProbeFeatures {
  /** جذوع كلمات المحتوى بعد حذف الوظيفي وتوحيد الترتيب. */
  tokensA: string[];
  tokensB: string[];
  sharedTokensRatio: number;
  differingTokenCount: number;
  similarity: number;
  distanceFromThreshold: number;
  served: boolean;
  language: 'ar' | 'en' | 'mixed';
}

/** كلمات المحتوى: تطبيع التضمين (يوحّد التشكيل/الألف/التاء) ثم حذف الوظيفي ثم الجذع. */
export function contentTokens(text: string): string[] {
  return normalizeForEmbedding(text)
    .split(' ')
    .filter((w) => w.length > 0 && !STOPWORDS.has(w))
    .map(lightStemWord);
}

/**
 * يقارن سؤالين كما يفعل الحارس البنيوي المقترح: مجموعتان (لا قوائم) لأن
 * إعادة الترتيب ليست اختلافاً في المعنى.
 */
export function extractProbeFeatures(
  promptA: string,
  promptB: string,
  similarity: number,
  served: boolean
): ProbeFeatures {
  const tokensA = contentTokens(promptA);
  const tokensB = contentTokens(promptB);
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const shared = [...setA].filter((t) => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  const differing = [...setA].filter((t) => !setB.has(t)).length +
    [...setB].filter((t) => !setA.has(t)).length;

  return {
    tokensA,
    tokensB,
    sharedTokensRatio: union === 0 ? 1 : shared / union,
    differingTokenCount: differing,
    similarity,
    distanceFromThreshold: Number((similarity - 0.92).toFixed(5)),
    served,
    language: detectLanguage(promptA + ' ' + promptB),
  };
}

export function detectLanguage(text: string): 'ar' | 'en' | 'mixed' {
  const hasArabic = ARABIC_RE.test(text);
  const hasLatin = LATIN_RE.test(text);
  if (hasArabic && hasLatin) return 'mixed';
  return hasArabic ? 'ar' : 'en';
}

/** بصمة 32 بايتاً للزوج: sha256(a ‖ 0x00 ‖ b). لا تُعكس ولا تخرج منها نصوص. */
export async function pairFingerprint(a: string, b: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const left = encoder.encode(normalizeForEmbedding(a));
  const right = encoder.encode(normalizeForEmbedding(b));
  const joined = new Uint8Array(left.length + 1 + right.length);
  joined.set(left, 0);
  joined[left.length] = 0; // فاصل 0x00: "ab"+"c" ≠ "a"+"bc"
  joined.set(right, left.length + 1);
  const digest = await crypto.subtle.digest('SHA-256', joined);
  return new Uint8Array(digest);
}

/** ترميز bytea لـ PostgREST: `\x` + ست عشري. */
export function toPostgresBytea(bytes: Uint8Array): string {
  return '\\x' + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// البوابة: هل يُسجَّل هذا الطلب؟
// ---------------------------------------------------------------------------

export interface ProbeGateEnv {
  /** ENABLE_SEMANTIC_PROBE === '1' فقط تُفعّل — أي قيمة أخرى تعني معطّلاً. */
  enabled: boolean;
}

export interface ProbeGateInput {
  /** الطلب مؤهل للكاش أصلاً (بلا PII، بلا سياق، بلا بثّ). */
  cacheEligible: boolean;
  similarity: number;
  /** عدد الصفوف المسجّلة اليوم (من `semantic_probe_rows_today`). */
  rowsToday: number;
  /** عشوائي [0,1) — يُحقن في الاختبارات. */
  random: number;
}

/**
 * قرار التسجيل. كل شرط لازم:
 * - مفتاح التفعيل صريحاً `'1'` (معطّل افتراضياً في كل البيئات).
 * - طلب مؤهل للكاش، وتشابه في نطاق الاهتمام.
 * - سقف يومي، وعينة عشوائية.
 */
export function shouldRecordProbe(
  env: ProbeGateEnv,
  input: ProbeGateInput
): { record: boolean; reason: string } {
  if (!env.enabled) return { record: false, reason: 'disabled' };
  if (!input.cacheEligible) return { record: false, reason: 'not-cache-eligible' };
  if (!Number.isFinite(input.similarity) || input.similarity < MIN_PROBE_SIMILARITY) {
    return { record: false, reason: 'below-interest' };
  }
  if (input.rowsToday >= MAX_PROBE_ROWS_DAILY) return { record: false, reason: 'daily-cap' };
  if (input.random >= PROBE_SAMPLE_RATE) return { record: false, reason: 'sampled-out' };
  return { record: true, reason: 'sampled-in' };
}

/** يقرأ مفتاح التفعيل: القيمة `'1'` فقط. أي شيء آخر (بما فيه "true") معطّل. */
export function resolveProbeEnv(
  env: Record<string, string | undefined> = process.env
): ProbeGateEnv {
  return { enabled: (env.ENABLE_SEMANTIC_PROBE || '').trim() === '1' };
}

// ---------------------------------------------------------------------------
// الكتابة (best-effort: فشلها لا يُفشل الطلب)
// ---------------------------------------------------------------------------

export interface ProbeStoreEnv {
  url: string;
  serviceKey: string;
}

export interface ProbeRow {
  pairFingerprint: Uint8Array;
  similarity: number;
  distanceFromThreshold: number;
  served: boolean;
  sharedTokensRatio: number;
  differingTokenCount: number;
  tokensA: number;
  tokensB: number;
  language: 'ar' | 'en' | 'mixed';
}

/**
 * يكتب صفاً واحداً. يعيد `true` عند النجاح فقط؛ أي فشل (شبكة، مهلة، قيد
 * القاعدة، سقف يومي) يعيد `false` بلا رمي — القياس لا يجوز أن يُسقط الكاش.
 */
export async function storeProbeSample(
  env: ProbeStoreEnv | null,
  row: ProbeRow
): Promise<boolean> {
  if (!env) return false;
  try {
    const res = await fetch(`${env.url}/rest/v1/semantic_probe_samples`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(PROBE_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        pair_fingerprint: toPostgresBytea(row.pairFingerprint),
        similarity: Number(row.similarity.toFixed(5)),
        distance_from_threshold: row.distanceFromThreshold,
        served: row.served,
        shared_tokens_ratio: Number(row.sharedTokensRatio.toFixed(5)),
        differing_token_count: row.differingTokenCount,
        tokens_a: row.tokensA,
        tokens_b: row.tokensB,
        language: row.language,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
