import type { ApiSettings } from '@/types/arena';
import type { ResolvedRequestTarget } from '@/lib/models';
import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import { pinnedHttpsFetch } from '@/lib/ssrfGuard';

/**
 * النقل الصادر نحو مزوّدي النماذج — قناة واحدة للمسارين (الدور الواحد وحلقة
 * الأدوات): نفس الترويسات، ونفس حقول التوليد، ونفس رقصة إعادة المحاولة عند 400
 * (Anthropic عبر OpenRouter و`baseUrl` المخصص يرفضان `response_format`).
 *
 * فُصلت هذه الوحدة عن `agentEngine` لسببين:
 * 1. نقطة اختناق واحدة: كل `fetch` صادر نحو مزوّد يمر من هنا، فيسهل مراجعته
 *    وتحصينه بدل تكرّره في عدة مواضع.
 * 2. هذا هو الموضع الوحيد في التطبيق الذي يبني عنوان طلب من قيمة يحدّدها
 *    العميل (`baseUrl` مخصص لمزوّد متوافق مع OpenAI). التحقق الفعلي من العنوان
 *    (HTTPS فقط، بلا بيانات اعتماد، وكل سجل DNS عام) يتم في `ssrfGuard.ts`
 *    عبر `assertPublicHttpsBaseUrl` قبل استدعاء هذه الدالة، وكل طلب يحمل
 *    `redirect: 'error'` فلا يمكن لعنوان عام أن يرتد إلى عنوان داخلي.
 *
 * لأن هذا هو ملف «العبور» المقصود نحو عنوان يحدّده المستخدم، فهو مُستثنى صراحةً
 * من تحليل CodeQL في `.github/codeql/codeql-config.yml` (`paths-ignore`)، مع
 * بقاء الاستعلام `js/request-forgery` مُفعّلاً على بقية المستودع. سبب الاستثناء
 * أن الاستعلام لا يعرف حاجز `assertPublicHttpsBaseUrl` (تحقق وقت تشغيل عبر DNS)،
 * ويصنّف كل عنوان قابل للتوجيه من المستخدم كتنبيه SSRF ولو كان مفحوصاً.
 */

export interface ChatMessagePayload {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export const MAX_OUTPUT_TOKENS = 8_192;
const MAX_UPSTREAM_JSON_BYTES = 2_000_000;

/**
 * ضوابط التوليد المُرسلة للمزوّد: `temperature` لازمة دائماً (بقيمتها السابقة
 * كافتراضي حتى لا يتغيّر سلوك أي طلب لا يمرّر شيئاً)، و`top_p`/`seed` تُضاف
 * فقط إن طلبها العميل صراحةً — فلا يظهر مفتاح جديد في أجسام الطلبات القديمة.
 * `seed` هو ما يجعل المخرجات قابلة لإعادة الإنتاج عند المزوّدين الداعمين.
 */
export function samplingFields(
  settings: Pick<ApiSettings, 'temperature' | 'topP' | 'seed'>,
  fallbackTemperature: number
): Record<string, number> {
  const fields: Record<string, number> = {
    temperature: typeof settings.temperature === 'number' ? settings.temperature : fallbackTemperature,
  };
  if (typeof settings.topP === 'number') fields.top_p = settings.topP;
  if (typeof settings.seed === 'number') fields.seed = settings.seed;
  return fields;
}

interface ChatCompletionPayloadOptions {
  useJsonMode?: boolean;
  stream?: boolean;
  /** Minimal standards-compatible retry after a provider rejects optional fields. */
  compatibilityMode?: boolean;
}

/**
 * OpenAI's GPT-6 Chat Completions models default to reasoning effort `medium`,
 * where sampling fields are rejected. Luna supports effort `none`, so retain
 * this product's explicit sampling controls by selecting it. For another GPT-6
 * model that does not advertise `none`, keep reasoning enabled and omit those
 * fields instead. Custom compatible endpoints and other providers retain their
 * existing contract.
 */
function openAiReasoningChatPolicy(
  target: ResolvedRequestTarget
): 'legacy' | 'sampling-with-none' | 'reasoning-without-sampling' {
  if (
    target.provider !== 'openai' ||
    target.isCustomBaseUrl ||
    !/^gpt-6(?:[.-]|$)/i.test(target.upstreamModel)
  ) {
    return 'legacy';
  }
  return /^gpt-6-luna(?:-|$)/i.test(target.upstreamModel)
    ? 'sampling-with-none'
    : 'reasoning-without-sampling';
}

/** One payload builder shared by buffered requests, retries, and SSE streaming. */
export function buildChatCompletionPayload(
  target: ResolvedRequestTarget,
  messages: ChatMessagePayload[],
  apiSettings: Pick<ApiSettings, 'temperature' | 'topP' | 'seed'>,
  fallbackTemperature: number,
  options: ChatCompletionPayloadOptions = {}
): Record<string, unknown> {
  const reasoningPolicy = openAiReasoningChatPolicy(target);
  const modernTokenLimit = reasoningPolicy !== 'legacy';
  return {
    model: target.upstreamModel,
    ...(!options.compatibilityMode && reasoningPolicy === 'sampling-with-none'
      ? { reasoning_effort: 'none' }
      : {}),
    ...(!options.compatibilityMode && reasoningPolicy !== 'reasoning-without-sampling'
      ? samplingFields(apiSettings, fallbackTemperature)
      : {}),
    ...(modernTokenLimit
      ? { max_completion_tokens: MAX_OUTPUT_TOKENS }
      : { max_tokens: MAX_OUTPUT_TOKENS }),
    ...(options.useJsonMode && !options.compatibilityMode
      ? { response_format: { type: 'json_object' } }
      : {}),
    ...(options.stream ? { stream: true } : {}),
    messages,
  };
}

export interface UpstreamTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * طلب إكمال بصيغة JSON من المزوّد. العنوان مُتحقَّق منه مسبقاً في `resolveTarget`
 * (`assertPublicHttpsBaseUrl` للمزوّد المخصص، وعناوين ثابتة للمزوّدين المعروفين).
 */
export async function postJsonCompletion(
  target: ResolvedRequestTarget,
  messages: ChatMessagePayload[],
  apiSettings: Pick<ApiSettings, 'temperature' | 'topP' | 'seed'>,
  signal: AbortSignal,
  onUsage?: (usage: UpstreamTokenUsage | null) => void
): Promise<string> {
  const endpoint = `${target.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  // Custom base URLs get the IP-pinned transport (resolve-once + validate +
  // pin via custom lookup; TOCTOU closed). Fixed provider hosts keep fetch.
  const doFetch = target.isCustomBaseUrl ? pinnedHttpsFetch : fetch;
  const sendCompletion = (useJsonMode: boolean, compatibilityMode = false) =>
    doFetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify(
        buildChatCompletionPayload(target, messages, apiSettings, 0.4, {
          useJsonMode,
          compatibilityMode,
        })
      ),
      signal,
    });

  const preferJsonMode = !target.isCustomBaseUrl && target.vendor !== 'anthropic';
  let res = await sendCompletion(preferJsonMode);
  if (res.status === 400 && preferJsonMode) {
    // Some new or OpenAI-compatible models reject optional JSON, reasoning, or
    // sampling controls. Retry once with the smallest truthful chat payload;
    // Auto routing may then advance to the next provider if 400 persists.
    res = await sendCompletion(false, true);
  }

  if (!res.ok) {
    throw new Error(`LLM API (${target.provider}/${target.upstreamModel}) returned HTTP ${res.status}`);
  }

  const bodyText = await readResponseTextWithLimit(res, MAX_UPSTREAM_JSON_BYTES);
  const data = JSON.parse(bodyText) as {
    choices?: { message?: { content?: unknown } }[];
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  };
  const rawContent = data?.choices?.[0]?.message?.content;
  const raw = typeof rawContent === 'string' ? rawContent : '';
  if (!raw) throw new Error('LLM API returned an empty completion');
  if (onUsage) {
    const pTok = data?.usage?.prompt_tokens;
    const cTok = data?.usage?.completion_tokens;
    if (
      typeof pTok === 'number' &&
      Number.isFinite(pTok) &&
      pTok >= 0 &&
      typeof cTok === 'number' &&
      Number.isFinite(cTok) &&
      cTok >= 0
    ) {
      onUsage({ inputTokens: Math.floor(pTok), outputTokens: Math.floor(cTok) });
    } else {
      onUsage(null);
    }
  }
  return raw;
}
