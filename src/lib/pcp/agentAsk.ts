/**
 * سؤال وكيل PCP (`agent.ask`) — السطح الوحيد المنفق للحصة خلف الرابط.
 *
 * عقدٌ أضيق ما يمكن عمدًا: سؤالٌ واحد عبر GET ← إكمالٌ مباشر واحد بلا
 * أدوات وبلا ملفات وبلا سجل. بلا تنفيذ أدوات لا تنطبق بوابة
 * Maker–Checker ولا بطاقة الخطة (عقودهما على تنفيذ الخطوات الحرجة —
 * لا خطوات هنا أصلًا)؛ ولو أُضيفت أدواتٌ يومًا وجب تمريرها عبر حلقة
 * الوكيل المحكومة كاملة لا عبر هذا المختصر.
 *
 * الحصة بوابةٌ قبليّة fail-closed مضاعفة: الفرض مطفأ (`quotaEnforcement`
 * غير مفعّل) ⇒ رفض بلا نداء نموذج، لأن رابطًا قابلًا للمشاركة بلا حصة
 * مفتاحٌ مفتوح؛ وحجزٌ فاشل بعد التفعيل ⇒ رفض بنفس المنطق. التسوية
 * بنمط المسار الأم (`settleAgentQuota` بالحالة) فلا خصم على فشل.
 *
 * المزوّد من بيئة الخادم (`provider:'auto'` فارغ المفتاح ← مفاتيح
 * البيئة في `models.ts`) — لا مفاتيح من حامل الرابط أبدًا. المحتوى
 * الشخصي يُموَّه قبل الإرسال ويُستعاد محليًا في الرد كمسار الوكيل.
 */
import { runExternalLLM } from '@/lib/agentEngine';
import {
  beginAgentQuota,
  quotaEnforcementEnabled,
  settleAgentQuota,
} from '@/lib/agentQuota';
import { createPiiVault, redactPii, rehydratePii } from '@/lib/piiGuard';
import type { ApiSettings, Language } from '@/types/arena';

export type PcpAgentAskResult =
  | { kind: 'answer'; answer: string; modelLabel: string }
  | { kind: 'quota-unavailable' }
  | { kind: 'quota-exhausted'; retryAfterSec?: number }
  | { kind: 'provider-unavailable' };

export interface PcpAgentAskInput {
  userId: string;
  prompt: string;
  signal?: AbortSignal;
}

const ENV_SETTINGS: ApiSettings = {
  provider: 'auto',
  apiKey: '',
  baseUrl: '',
  customModel: '',
};

const ANSWER_MAX_CHARS = 8_000;

function detectLanguage(prompt: string): Language {
  return /[\u0600-\u06FF]/.test(prompt) ? 'ar' : 'en';
}

export async function askViaPcpLink(input: PcpAgentAskInput): Promise<PcpAgentAskResult> {
  // الرابط القابل للمشاركة لا يتصل بأي نموذج قبل حجز حصةٍ مُفرَضة فعلًا.
  if (!quotaEnforcementEnabled()) return { kind: 'quota-unavailable' };

  const begun = await beginAgentQuota(input.userId);
  if (!begun.ok) {
    return begun.denial.status === 429
      ? { kind: 'quota-exhausted', retryAfterSec: begun.denial.retryAfterSec }
      : { kind: 'quota-unavailable' };
  }
  const pending = begun.pending; // null = هوية معفاة من الفرض (مالك/مشرف)

  const vault = createPiiVault();
  const prompt = redactPii(input.prompt, vault);
  const lang = detectLanguage(input.prompt);

  let result: Awaited<ReturnType<typeof runExternalLLM>>;
  try {
    result = await runExternalLLM(prompt, lang, 'direct', ENV_SETTINGS, [], {
      signal: input.signal,
    });
  } catch {
    await settleAgentQuota(pending, 502);
    return { kind: 'provider-unavailable' };
  }

  // لا إجابة مُحاكاة عبر الرابط أبدًا: الفراغ أو المحاكاة = غير متاح صادق.
  if (!result || result.simulated || !result.content.trim()) {
    await settleAgentQuota(pending, 503);
    return { kind: 'provider-unavailable' };
  }

  await settleAgentQuota(pending, 200);
  return {
    kind: 'answer',
    answer: rehydratePii(result.content, vault).slice(0, ANSWER_MAX_CHARS),
    modelLabel: result.modelLabel,
  };
}
