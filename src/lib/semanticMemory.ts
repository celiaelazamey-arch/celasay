/**
 * الذاكرة الدلالية — التضمين المحلي الحتمي (0ms، $0، بلا شبكة).
 *
 * لماذا Feature Hashing: نحتاج متجهاً ثابتاً بلا نموذج مدرَّب ولا حصة API. كل
 * ميزة (كلمة، ثلاثية محارف، ثنائية كلمات) تُسقَط ببصمة FNV-1a في أحد 128 بُعداً
 * بإشارة تأتي من البت الأعلى للبصمة (signed hashing) — ما يقلّل أثر التصادمات
 * ويجعل التشابه الجيبي حساساً للمفردات العربية والإنجليزية معاً.
 *
 * القاعدة: نفس النص ⟵ نفس المتجه دائماً (بلا عشوائية، بلا وقت تشغيل مشترك).
 */

/** أبعاد المتجه — مطابقة لعقد العمود `embedding vector(128)`. */
export const EMBEDDING_DIMENSIONS = 128;

/** عتبة التشابه الجيبي لاعتبار سؤالين «نفس السؤال» — صارمة عمداً. */
export const CACHE_SIMILARITY_THRESHOLD = 0.92;

/**
 * تطبيع نص موحّد للتضمين: تشكيل/تطويل عربي، صور الألف والهمزة، الأرقام
 * العربية-الهندية، علامات الترقيم، ومسافات متعددة.
 */
export function normalizeForEmbedding(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // tashkeel + tatweel
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // أ إ آ ٱ → ا
    .replace(/\u0649/g, '\u064A') // ى → ي
    .replace(/\u0629/g, '\u0647') // ة → ه
    .replace(/\u0624/g, '\u0648') // ؤ → و
    .replace(/\u0626/g, '\u064A') // ئ → ي
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // ٠-٩
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)) // ۰-۹
    .replace(/[^\p{L}\p{N}\s]/gu, ' ') // ترقيم ورموز
    .replace(/\s+/g, ' ')
    .trim();
}

/** FNV-1a 32-bit — سريع وحتمي بلا تبعيات. */
function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * تجذيع عربي خفيف وحتمي (لا معجم ولا نموذج): يوحّد «ال» التعريف وواو/فاء العطف
 * واللواحق الشائعة (ا/ه/ة/ون/ين/ات/ها)، فيصمد التضمين أمام صيغ السؤال نفسها
 * («موقع» و«موقعاً» و«الموقع»). محصور في المحارف العربية — اللاتينية تُترك
 * كما هي حتى لا تتلف كلمات إنجليزية قصيرة.
 */
export function lightStemWord(word: string): string {
  if (word.length < 4 || !/[\u0600-\u06FF]/.test(word)) return word;
  let w = word;
  if (w.startsWith('\u0627\u0644') && w.length > 4) w = w.slice(2); // ال
  else if (/^[\u0648\u0641]/.test(w) && w.length > 4) w = w.slice(1); // و/ف
  if (w.startsWith('\u0627\u0644') && w.length > 4) w = w.slice(2);
  for (const suffix of ['\u0648\u0646', '\u064A\u0646', '\u0627\u062A', '\u0647\u0627']) {
    if (w.length - suffix.length >= 3 && w.endsWith(suffix)) return w.slice(0, -suffix.length);
  }
  for (const last of ['\u0627', '\u0647', '\u0629']) {
    if (w.length - 1 >= 3 && w.endsWith(last)) return w.slice(0, -1);
  }
  return w;
}

/**
 * كلمات وظيفية ثنائية اللغة تُخفَّض زنتها (0.2) بدل حذفها: وجودها لا يحمل
 * موضوعاً، لكن اختلافها بين سؤالين متطابقين المعنى (do/can، ما/هل) كان يخفض
 * التشابه تحت العتبة. الحذف الكامل يفقد أثر بنية السؤال، فالتخفيض أعدل.
 */
const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'i', 'me', 'my', 'we', 'you', 'your', 'do', 'does', 'did',
  'can', 'could', 'would', 'should', 'is', 'are', 'was', 'were', 'be', 'to',
  'of', 'in', 'on', 'for', 'and', 'or', 'it', 'that', 'this',
  'ما', 'ماذا', 'هل', 'في', 'من', 'على', 'الى', 'إلى', 'ان', 'أن', 'هو', 'هي',
  'هذا', 'هذه', 'لي', 'لك', 'ثم', 'او', 'أو', 'و', 'ال', 'عن',
]);

interface WeightedFeature {
  key: string;
  weight: number;
}

/**
 * الميزات الموزونة: الكلمات (1.0) تُمثّل المعنى، وثنائيات الكلمات (0.6) تُثبّت
 * السياق قصير المدى، وثلاثيات المحارف (0.35) تصمد أمام التصريف واللصقات —
 * وهو مهم للعربية (السوابق و/ب/ل واللواحق) وللإنجليزية (الجذور والجموع).
 */
function extractFeatures(normalized: string): WeightedFeature[] {
  const words = normalized.split(' ').filter((w) => w.length > 0);
  const features: WeightedFeature[] = [];

  for (const word of words) {
    // الكلمة نفسها (بوزن أقل) + جذعها المطبَّع (الوزن الكامل) — يغطي الصيغ
    // المختلفة للكلمة الواحدة بلا فقدان التطابق الحرفي.
    const wordWeight = FUNCTION_WORDS.has(word) ? 0.2 : 1;
    features.push({ key: `w:${word}`, weight: 0.6 * wordWeight });
    features.push({ key: `s:${lightStemWord(word)}`, weight: wordWeight });
    const padded = `^${word}$`;
    for (let i = 0; i + 3 <= padded.length; i++) {
      features.push({ key: `g:${padded.slice(i, i + 3)}`, weight: 0.35 });
    }
  }
  for (let i = 0; i + 1 < words.length; i++) {
    features.push({ key: `b:${words[i]} ${words[i + 1]}`, weight: 0.6 });
  }
  return features;
}

/**
 * التضمين المحلي: متجه 128 بُعداً مُطبَّع L2 (طول = 1)، أو أصفار لنص فارغ.
 * المتجه صالح مباشرة لـ `<=>` في pgvector بعد `JSON.stringify`.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  const normalized = normalizeForEmbedding(text);
  if (!normalized) return vector;

  for (const feature of extractFeatures(normalized)) {
    const hash = fnv1a(feature.key);
    const bucket = hash % EMBEDDING_DIMENSIONS;
    // البت الأعلى يحدّد الإشارة: تصادمات عشوائية تتلاشى بدل أن تتراكم.
    const sign = (hash & 0x80000000) === 0 ? 1 : -1;
    vector[bucket] += sign * feature.weight;
  }

  // تطبيع L2 — يجعل المعامل الجيبي مقارنةً نقية للاتجاه.
  let sumSquares = 0;
  for (const value of vector) sumSquares += value * value;
  if (sumSquares === 0) return vector;
  const norm = Math.sqrt(sumSquares);
  for (let i = 0; i < vector.length; i++) vector[i] = vector[i] / norm;
  return vector;
}

/** التشابه الجيبي مع حراسة الأبعاد والمتجهات الصفرية (يعيد 0 لا NaN). */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** هل السؤالان متطابقان دلالياً وفق العتبة الصارمة؟ */
export function isSemanticMatch(a: readonly number[], b: readonly number[], threshold = CACHE_SIMILARITY_THRESHOLD): boolean {
  return cosineSimilarity(a, b) >= threshold;
}
