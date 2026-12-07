import type { ApiSettings } from '@/types/arena';
import type { ResolvedRequestTarget } from '@/lib/models';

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

/** Reads a Response body as UTF-8 while enforcing a strict streaming byte cap. */
async function readResponseTextWithLimit(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error('upstream-response-too-large');
    }
    return text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('upstream-response-too-large');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

/**
 * طلب إكمال بصيغة JSON من المزوّد. العنوان مُتحقَّق منه مسبقاً في `resolveTarget`
 * (`assertPublicHttpsBaseUrl` للمزوّد المخصص، وعناوين ثابتة للمزوّدين المعروفين).
 */
export async function postJsonCompletion(
  target: ResolvedRequestTarget,
  messages: ChatMessagePayload[],
  apiSettings: Pick<ApiSettings, 'temperature' | 'topP' | 'seed'>,
  signal: AbortSignal
): Promise<string> {
  const endpoint = `${target.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const sendCompletion = (useJsonMode: boolean) =>
    fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify({
        model: target.upstreamModel,
        ...samplingFields(apiSettings, 0.4),
        max_tokens: MAX_OUTPUT_TOKENS,
        ...(useJsonMode ? { response_format: { type: 'json_object' } } : {}),
        messages,
      }),
      signal,
    });

  const preferJsonMode = !target.isCustomBaseUrl && target.vendor !== 'anthropic';
  let res = await sendCompletion(preferJsonMode);
  if (res.status === 400 && preferJsonMode) {
    res = await sendCompletion(false);
  }

  if (!res.ok) {
    throw new Error(`LLM API (${target.provider}/${target.upstreamModel}) returned HTTP ${res.status}`);
  }

  const bodyText = await readResponseTextWithLimit(res, MAX_UPSTREAM_JSON_BYTES);
  const data = JSON.parse(bodyText) as {
    choices?: { message?: { content?: unknown } }[];
  };
  const rawContent = data?.choices?.[0]?.message?.content;
  const raw = typeof rawContent === 'string' ? rawContent : '';
  if (!raw) throw new Error('LLM API returned an empty completion');
  return raw;
}
