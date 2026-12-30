import { createPiiVault, redactPii } from '@/lib/piiGuard';

/**
 * تقطيع النصوص إلى مقاطع قابلة للاسترجاع والاستناد (الموجة 2 — طبقة RAG).
 *
 * الفجوة التي يسدّها: فهرس Drive يخزّن مقتطفًا واحدًا مقتطعًا لكل ملف؛ ملف
 * طويل تُدفن معلوماته خلف أول 800 حرف. هذا المقطّع يقسّم المحتوى كاملًا
 * إلى مقاطع بحدود معلنة:
 *
 * - **التمويه أولًا دائمًا:** `redactPii` يسبق التقطيع (نفس ترتيب
 *   `buildSafeExcerpt` في `driveIndex.ts` — بهذا الترتيب حصرًا)، فلا يصل أي
 *   مقطع إلى تضمين أو تخزين أو نموذج قبل التمويه. الإحداثيات (`start`/`end`)
 *   إذن نسبية إلى النص **المموّه** لا الأصلي.
 * - **الحدود طبيعية قبل القصّ الحاد:** عند تجاوز `maxChars` يُبحث عن آخر
 *   فاصل جملة/فقرة (بما فيه علامات عربية: `؟` `؛`) في النصف الثاني من
 *   النافذة؛ غيابه = قصّ حاد عند الحد. لا مقطع يتجاوز `maxChars` أبدًا.
 * - **حتمي ونقي:** نفس النص ونفس الخيارات يعطيان نفس المقاطع — شرط
 *   إعادة الإنتاج وترتيب كسر التعادل في الطبقات فوقه.
 */

export const CHUNK_DEFAULT_MAX_CHARS = 800;
const CHUNK_MIN_MAX_CHARS = 80;
const CHUNK_MAX_MAX_CHARS = 8_000;

export interface TextChunk {
  /** ترتيب المقطع داخل مستنده (0-based) — جزء من هوية الاستناد. */
  index: number;
  /** نص المقطع المموّه والمقصوص (بلا فراغات طرفية). */
  text: string;
  /** إحداثيات البداية في النص المموّه الكامل. */
  start: number;
  /** إحداثيات النهاية (حصري) في النص المموّه الكامل. */
  end: number;
}

export interface ChunkTextOptions {
  /** سقف أحرف المقطع الواحد (الافتراضي 800 — حجم مقتطف Drive القائم). */
  maxChars?: number;
  /** تمويه PII قبل التقطيع (الافتراضي `true` — حاجز صلب بلا مفتاح إطفاء). */
  redact?: boolean;
}

const BOUNDARY_CHARS = new Set(['\n', '.', '!', '?', '؟', '؛', ';', '。', '…']);

/** آخر موضع فاصل داخل `[from, to]` (يُحسب الموضع بعد حرف الفاصل)، أو `-1`. */
function lastBoundary(text: string, from: number, to: number): number {
  for (let i = to; i >= from; i -= 1) {
    if (BOUNDARY_CHARS.has(text[i])) return i + 1;
  }
  return -1;
}

export function resolveChunkMaxChars(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return CHUNK_DEFAULT_MAX_CHARS;
  const floored = Math.floor(value);
  if (floored < CHUNK_MIN_MAX_CHARS) return CHUNK_DEFAULT_MAX_CHARS;
  return Math.min(floored, CHUNK_MAX_MAX_CHARS);
}

/**
 * يقطّع `content` إلى مقاطع مموّهة بحدود معلنة. النص الفارغ (أو المموّه
 * الفارغ) يعطي `[]` صراحةً — لا مقطع فارغ يُفهرس أو يُضمَّن.
 */
export function chunkText(content: string, options: ChunkTextOptions = {}): TextChunk[] {
  const maxChars = resolveChunkMaxChars(options.maxChars);
  const source = options.redact === false ? content : redactPii(content, createPiiVault());
  if (!source.trim()) return [];

  const chunks: TextChunk[] = [];
  let start = 0;
  while (start < source.length) {
    // تخطّي الفراغات البادئة بين المقاطع حتى لا تُستهلك ميزانية مقطع في مسافات.
    while (start < source.length && /\s/.test(source[start])) start += 1;
    if (start >= source.length) break;

    let end = Math.min(start + maxChars, source.length);
    if (end < source.length) {
      const preferred = lastBoundary(source, start + Math.floor(maxChars / 2), end - 1);
      if (preferred > start) end = preferred;
    }
    const raw = source.slice(start, end);
    const text = raw.trim();
    if (text) {
      chunks.push({ index: chunks.length, text, start, end });
    }
    start = end;
  }
  return chunks;
}
