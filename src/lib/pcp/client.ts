/**
 * عميل PCP الصادر — عندما يفتح وكيل Celasay رابطًا خارجيًا أعطاه المالك.
 *
 * هو الجانب الآخر من نفس العملة: خادمٌ يعلن، وعميلٌ يقرأ الإعلان.
 * القراءة فقط في هذه المرحلة: نطلب الصفحة الأولى ونحلّل `PCP:` و`MODULES:`
 * و`STATE:` و`LIMITS:` (تتكرر MODULES عبر أسطر وتُدمج كما في المواصفة)،
 * ولا نتبع أي إجراء كتابة أبدًا — حتى لو عُرض علينا — لأن فتح رابطٍ من
 * مصدر خارجي بأمر كتابة مُضمَّن فيه تعريفُ حقنٍ مباشر.
 *
 * الحارس القائم يُستعاد كما هو: `assertPublicHttpsBaseUrl` (HTTPS فقط،
 * بلا بيانات اعتماد، بلا عناوين خاصة/محلية، وكل DNS يجب أن يكون عموميًا)
 * ثم نقلٌ مثبّت DNS عبر `pinnedHttpsFetch` — يُحسم العنوان مرة واحدة
 * ويُتصل به حرفيًا فلا يستطيع سجلٌ مُعاد ربطه (DNS rebinding) تبديل
 * الوجهة بين الفحص والاتصال، مع `redirect: 'error'` وسقف حجم جسم.
 * لا رمز يُرفق ولا كوكيز تُحمل. النقل الافتراضي هو المثبّت؛ حقن
 * `fetchImpl`/`transport` مخصصٌ للاختبارات فقط.
 */
import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import {
  assertPublicHttpsBaseUrl,
  pinnedHttpsFetch,
  type PinnedFetchInit,
} from '@/lib/ssrfGuard';

export interface ParsedPcpEntry {
  /** أول سطر `PCP:` كما ورد، مثل `0.5`. */
  version: string | null;
  /** وحدات معلنة مدموجة عبر الأسطر، بلا تكرار وبنفس الترتيب الأول. */
  modules: string[];
  /** سطر `STATE:` الكامل إن وجد. */
  stateLine: string | null;
  /** حدود معلنة `key=value` من أسطر `LIMITS:` (قيم نصية كما وردت). */
  limits: Record<string, string>;
  /** أسطر NEXT/الإجراءات كما وردت (عرضٌ فقط — لا تُنفَّذ من العميل). */
  nextLines: string[];
}

export function parsePcpEntryText(text: string): ParsedPcpEntry {
  const out: ParsedPcpEntry = { version: null, modules: [], limits: {}, stateLine: null, nextLines: [] };
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('PCP:')) {
      out.version = line.slice('PCP:'.length).trim().split(/\s+/)[0] ?? null;
    } else if (line.startsWith('MODULES:')) {
      for (const token of line.slice('MODULES:'.length).split(/\s+/).filter(Boolean)) {
        if (!seen.has(token)) {
          seen.add(token);
          out.modules.push(token);
        }
      }
    } else if (line.startsWith('STATE:')) {
      out.stateLine = line.slice('STATE:'.length).trim();
    } else if (line.startsWith('LIMITS:')) {
      for (const pair of line.slice('LIMITS:'.length).split(/\s+/).filter(Boolean)) {
        const eq = pair.indexOf('=');
        if (eq > 0) out.limits[pair.slice(0, eq)] = pair.slice(eq + 1);
      }
    } else if (line.startsWith('NEXT') || line.startsWith('HELP:')) {
      out.nextLines.push(line);
    }
  }
  return out;
}

export interface FetchPcpEntryOptions {
  /** خياطة اختبار فقط؛ عند غيابها وعند غياب `transport` يُستخدم النقل المثبّت DNS. */
  fetchImpl?: typeof fetch;
  /** خياطة اختبار للنقل المثبّت؛ الافتراضي `pinnedHttpsFetch` القائم نفسه. */
  transport?: (input: string | URL, init: PinnedFetchInit) => Promise<Response>;
  timeoutMs?: number;
  maxBytes?: number;
  /** حقنة اختبار لحارس العنوان؛ الافتراضي الحارس الحقيقي نفسه. */
  validateUrl?: (rawUrl: string) => Promise<{ url: URL }>;
}

export async function fetchPcpEntry(
  rawUrl: string,
  options: FetchPcpEntryOptions = {}
): Promise<{ url: string; entry: ParsedPcpEntry }> {
  const safe = await (options.validateUrl ?? assertPublicHttpsBaseUrl)(rawUrl);
  const init: PinnedFetchInit = {
    method: 'GET',
    headers: { accept: 'text/plain, application/json;q=0.8' },
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
  };
  const response = options.transport
    ? await options.transport(safe.url, init)
    : options.fetchImpl
      ? await options.fetchImpl(safe.url.toString(), {
          method: 'GET',
          headers: { accept: 'text/plain, application/json;q=0.8' },
          redirect: 'error',
          cache: 'no-store',
          signal: init.signal,
        })
      : await pinnedHttpsFetch(safe.url, init);
  if (!response.ok) {
    throw new Error(`pcp-client-upstream-${response.status}`);
  }
  const text = await readResponseTextWithLimit(response, options.maxBytes ?? 64_000, 'pcp-client-response-too-large');
  const entry = parsePcpEntryText(text);
  if (!entry.version) {
    throw new Error('pcp-client-not-a-pcp-entry');
  }
  return { url: safe.url.toString(), entry };
}
