/**
 * semanticProbeHook.ts — نقطة الوصل بين مسار الكاش وتسجيل العينات.
 *
 * فصلٌ مقصود عن `semanticProbe.ts`: ذاك الملف يحسب ويكتب، وهذا يقرأ سقف
 * اليومية ويقرّر. السبب أن القراءة (`semantic_probe_rows_today`) شبكةٌ أيضاً،
 * ولا يجوز أن يدفع مسار الكاش نداءً زائداً وهو معطّل.
 *
 * **التكلفة عند التعطيل = صفر نداءات.** المفتاح يُفحص أولاً، وقبل أي قراءة.
 */

import { buildHeaders } from '@/app/api/supabase/route';
import {
  extractProbeFeatures,
  pairFingerprint,
  resolveProbeEnv,
  shouldRecordProbe,
  storeProbeSample,
  type ProbeStoreEnv,
} from '@/lib/semanticProbe';

const ROWS_TODAY_TIMEOUT_MS = 800;
/** سقف البحث عن الموجّه المطابق: لا نُقارن إلا عند العينة العشوائية. */
const MATCH_FETCH_TIMEOUT_MS = 1_200;
const MAX_MATCH_FETCH = 5;

/**
 * عدد الصفوف المسجّلة اليوم. عند أي فشل يعيد سقفاً كاملاً (أي «لا تسجيل»):
 * التخمين هنا يعني كسر السقف عند تعطّل القراءة.
 */
export async function readProbeRowsToday(env: ProbeStoreEnv): Promise<number> {
  try {
    const res = await fetch(`${env.url}/rest/v1/rpc/semantic_probe_rows_today`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(ROWS_TODAY_TIMEOUT_MS),
      body: '{}',
    });
    if (!res.ok) return Number.MAX_SAFE_INTEGER;
    const value: unknown = await res.json();
    return typeof value === 'number' && Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

/**
 * يقرأ الموجّه المطابق من الكاش (بلا كتابة). يعيد `null` عند أي فشل:
 * غياب الموجّه يعني «لم نستطع القياس»، لا «لا يوجد فخ».
 */
export async function fetchMatchedPrompt(
  env: ProbeStoreEnv,
  userId: string,
  limit: number
): Promise<string | null> {
  try {
    // لا فلترة هنا: النطاق محسوم في الاستدعاء (المستخدم نفسه، الصفوف الاخيرة).
    const query = new URLSearchParams({
      select: 'prompt_text',
      user_id: `eq.${userId}`,
      order: 'created_at.desc',
      limit: String(Math.min(limit, MAX_MATCH_FETCH)),
    });
    const res = await fetch(`${env.url}/rest/v1/response_cache?${query.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(MATCH_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { prompt_text?: string }[];
    const text = Array.isArray(rows) ? rows[0]?.prompt_text : undefined;
    return typeof text === 'string' && text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// مصرف المهام المعلّقة
// ---------------------------------------------------------------------------
// مسار الكاش لا ينتظر القياس (وإلا دفع ثمن ثلاث نداءات شبكة على كل إصابة).
// لكن «fire-and-forget» بلا مقبض غير قابل للاختبار: الاختبار يؤكد قبل انتهاء
// العمل فيرى صفراً كاذباً. هذا المقبض يعطي انتظاراً حتمياً بلا أي كلفة على
// مسار الإنتاج، ويمنع أيضاً وعداً معلقاً عند إغلاق العملية.
let inFlight: Promise<unknown> | null = null;

/** يسجّل مهمة قياس جارية. تُستدعى من المسار بدل `void`. */
export function trackProbeTask<T>(task: Promise<T>): Promise<T> {
  inFlight = task.catch(() => undefined);
  return task;
}

/** ينتظر آخر مهمة مسجّلة (تُستخدم في الاختبارات وعند الإغلاق). */
export async function drainProbeTasks(): Promise<void> {
  const pending = inFlight;
  inFlight = null;
  if (pending) await pending;
}

export interface MaybeRecordInput {
  cacheEligible: boolean;
  similarity: number;
  prompt: string;
  matchedPrompt: string | null;
  /** عشوائي [0,1) — يُحقن في الاختبارات. */
  random?: number;
}

export type ProbeOutcome =
  | { recorded: false; reason: string }
  | { recorded: true; differingTokenCount: number };

/**
 * يسجّل عينة إن استحقّت. لا يرمي أبداً: كل فشل يعود بسبب صريح.
 * لا يُستدعى إلا بعد رد ناجح من الكاش — فلا يؤخّر أي استجابة.
 */
export async function maybeRecordProbe(
  env: ProbeStoreEnv | null,
  userId: string,
  input: MaybeRecordInput
): Promise<ProbeOutcome> {
  const gate = resolveProbeEnv();
  if (!gate.enabled) return { recorded: false, reason: 'disabled' };
  if (!env) return { recorded: false, reason: 'no-env' };

  const rowsToday = await readProbeRowsToday(env);
  const decision = shouldRecordProbe(
    gate,
    {
      cacheEligible: input.cacheEligible,
      similarity: input.similarity,
      rowsToday,
      random: input.random ?? Math.random(),
    }
  );
  if (!decision.record) return { recorded: false, reason: decision.reason };

  const matched = input.matchedPrompt ?? (await fetchMatchedPrompt(env, userId, 1));
  if (!matched) return { recorded: false, reason: 'no-match-text' };

  const features = extractProbeFeatures(input.prompt, matched, input.similarity, true);
  const stored = await storeProbeSample(env, {
    pairFingerprint: await pairFingerprint(input.prompt, matched),
    similarity: input.similarity,
    distanceFromThreshold: features.distanceFromThreshold,
    served: true,
    sharedTokensRatio: features.sharedTokensRatio,
    differingTokenCount: features.differingTokenCount,
    tokensA: features.tokensA.length,
    tokensB: features.tokensB.length,
    language: features.language,
  });
  return stored
    ? { recorded: true, differingTokenCount: features.differingTokenCount }
    : { recorded: false, reason: 'store-failed' };
}
