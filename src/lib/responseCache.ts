import { needsFreshAnswer } from '@/lib/quranCharter';
import { buildHeaders } from '@/app/api/supabase/route';
import { probeTableState, type TableState } from '@/lib/postgrestProbe';
import { resolveServiceEnv } from '@/lib/supabaseServiceEnv';
import {
  CACHE_SIMILARITY_THRESHOLD,
  computeLocalEmbedding,
} from '@/lib/semanticMemory';
import type { AgentMode } from '@/types/arena';

/**
 * طبقة الذاكرة الدلالية للاستجابات فوق Supabase (pgvector).
 *
 * المبدأ: الكاش تحسين لا عقد — كل دالة هنا best-effort: أي فشل شبكة أو إعداد
 * ناقص أو جدول غائب يعيد `null`/`false` بلا رمي، فلا يتعطّل مسار الوكيل أبداً.
 *
 * الأمان أولاً: لا نُخزّن شيئاً حين يكون الطلب غير مؤهّل (بيانات شخصية محجوبة،
 * سياق معقّد، أدوات متغيّرة الحالة) — والتفضيل هنا للتخلّي عن الكاش لا للمخاطرة
 * بإجابة قديمة لا تناسب سؤال المستخدم.
 */

const CACHE_HTTP_TIMEOUT_MS = 1_500;
const MAX_CACHE_PROMPT_CHARS = 2_000;
const MIN_CACHE_PROMPT_CHARS = 12;

export interface ResponseCacheEnv {
  url: string;
  serviceKey: string;
}

/** يقرأ بيئة Supabase للخدمة؛ `null` يعني: الكاش معطّل بهدوء. */
export function resolveResponseCacheEnv(
  env: Record<string, string | undefined> = process.env
): ResponseCacheEnv | null {
  return resolveServiceEnv(env);
}

/**
 * مفتاح التطابق الدقيق: sha256 على (النص بعد التنقية + النموذج + اللغة). لا
 * يُخزَّن النص نفسه في المفتاح، فيبقى الفهرس قابلاً للفحص بلا كشف الموجّه.
 */
export async function buildPromptHash(
  prompt: string,
  model: string,
  lang: string
): Promise<string> {
  const data = new TextEncoder().encode(
    `${normalizePromptForHash(prompt)}\u0000${model}\u0000${lang}`
  );
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** تطبيع خفيف للبصمة: يوحّد المسافات وحالة الأحرف بلا تغيير المعنى. */
export function normalizePromptForHash(prompt: string): string {
  return prompt.replace(/\s+/g, ' ').trim().toLowerCase();
}

export interface CacheEligibilityInput {
  mode: AgentMode;
  /** عدد ما حجبه piiGuard في هذا الطلب (0 = لا بيانات شخصية). */
  piiRedactions: number;
  historyTurns: number;
  fileCount: number;
  connectorCount: number;
  prompt: string;
  provider: string;
  streaming: boolean;
  /** هل يعتمد الطلب على أدوات متغيّرة الحالة (حلقة agent بأدوات)؟ */
  usesStatefulTools: boolean;
}

/**
 * هل يجوز استخدام الكاش لهذا الطلب؟
 *
 * الشروط كلها «لا» لازمة: أي سياق معقّد أو بيانات شخصية أو أدوات متغيّرة الحالة
 * أو بثّ (SSE) يستبعد الطلب — الكاش للإجابات المستقلة القابلة للتكرار فقط.
 */
export function isCacheEligible(input: CacheEligibilityInput): boolean {
  if (input.mode === 'battle') return false;
  if (input.provider === 'builtin' || input.provider === 'auto') return false;
  if (input.streaming) return false;
  if (input.piiRedactions > 0) return false;
  if (input.usesStatefulTools) return false;
  if (input.historyTurns > 0 || input.fileCount > 0 || input.connectorCount > 0) return false;
  const text = input.prompt.trim();
  return text.length >= MIN_CACHE_PROMPT_CHARS && text.length <= MAX_CACHE_PROMPT_CHARS
    && !needsFreshAnswer(text);
}

export interface CachedResponse {
  responseText: string;
  model: string;
  similarity: number;
  /** الموجّه المطابق، للقياس فقط (عدد الكلمات الفارقة). لا يُعرض ولا يُخزَّن. */
  matchedPrompt?: string;
}

/**
 * بحث في الذاكرة: تطابق دقيق أولاً (رخص وفوري)، ثم بحث متجهي فوق العتبة.
 * يعيد `null` عند غياب البيئة أو أي خطأ أو عدم وجود مطابقة.
 */
export async function lookupCachedResponse(
  env: ResponseCacheEnv | null,
  params: { userId: string; promptHash: string; prompt: string; includeRunnerUp?: boolean }
): Promise<CachedResponse | null> {
  if (!env) return null;
  try {
    const exact = await fetchExactHit(env, params.userId, params.promptHash);
    if (exact) return exact;

    const embedding = computeLocalEmbedding(params.prompt);
    if (embedding.every((v) => v === 0)) return null;

    const res = await fetch(`${env.url}/rest/v1/rpc/match_response_cache`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(CACHE_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        p_user_id: params.userId,
        p_query_embedding: JSON.stringify(embedding),
        p_threshold: CACHE_SIMILARITY_THRESHOLD,
        // صف واحد فقط للخدمة، وصف ثانٍ للمقارنة عند طلب القياس. الاستعلام
        // محصور بحد أعلى 5 في دالة القاعدة، فلا يتغيّر أي عقد.
        p_match_count: params.includeRunnerUp ? 2 : 1,
      }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as {
      response_text?: string;
      model?: string;
      similarity?: number;
    }[];
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row || typeof row.response_text !== 'string' || !row.response_text) return null;
    const similarity = typeof row.similarity === 'number' ? row.similarity : 0;
    // بوابة العتبة مكرّرة هنا دفاعاً في العمق: لا نثق بالخادم وحده.
    if (similarity < CACHE_SIMILARITY_THRESHOLD) return null;
    return {
      responseText: row.response_text.slice(0, 200_000),
      model: typeof row.model === 'string' ? row.model : 'unknown',
      similarity,
      // الصف الثاني هو الموجّه المطابق نفسه؛ يُرجع للقياس فقط.
    };
  } catch {
    return null;
  }
}

async function fetchExactHit(
  env: ResponseCacheEnv,
  userId: string,
  promptHash: string
): Promise<CachedResponse | null> {
  const query = new URLSearchParams({
    select: 'response_text,model,prompt_text',
    user_id: `eq.${userId}`,
    prompt_hash: `eq.${promptHash}`,
    limit: '1',
  });
  const res = await fetch(`${env.url}/rest/v1/response_cache?${query.toString()}`, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'error',
    headers: buildHeaders(env.serviceKey),
    signal: AbortSignal.timeout(CACHE_HTTP_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as { response_text?: string; model?: string }[];
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (!row || typeof row.response_text !== 'string' || !row.response_text) return null;
  return {
    responseText: row.response_text.slice(0, 200_000),
    model: typeof row.model === 'string' ? row.model : 'unknown',
    similarity: 1,
  };
}

/** حفظ استجابة ناجحة (upsert على (user_id, prompt_hash)) — best-effort. */
export async function storeCachedResponse(
  env: ResponseCacheEnv | null,
  params: { userId: string; promptHash: string; prompt: string; responseText: string; model: string }
): Promise<boolean> {
  if (!env) return false;
  const promptText = params.prompt.trim().slice(0, MAX_CACHE_PROMPT_CHARS);
  const responseText = params.responseText.trim().slice(0, 200_000);
  if (!promptText || !responseText) return false;
  const embedding = computeLocalEmbedding(promptText);
  if (embedding.every((v) => v === 0)) return false;
  try {
    const res = await fetch(`${env.url}/rest/v1/response_cache?on_conflict=user_id,prompt_hash`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        ...buildHeaders(env.serviceKey),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      signal: AbortSignal.timeout(CACHE_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        user_id: params.userId,
        prompt_hash: params.promptHash,
        embedding: JSON.stringify(embedding),
        prompt_text: promptText,
        response_text: responseText,
        model: params.model.slice(0, 200),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** اسم جدول الذاكرة الدلالية (مطابق للترحيل 20261210000000_response_cache.sql). */
export const RESPONSE_CACHE_TABLE = 'response_cache';

/**
 * حالة جدول الكاش وحده — للفحص العام في `/api/health`.
 * `pending-migration` تعني بصدق: الترحيل 11 لم يُطبَّق على القاعدة الحيّة بعد.
 */
export async function probeResponseCacheTable(
  env: ResponseCacheEnv | null = resolveResponseCacheEnv()
): Promise<TableState> {
  return probeTableState(env, RESPONSE_CACHE_TABLE);
}
