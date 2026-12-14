/**
 * عزل مخرجات الأدوات — حدّ بنيوي لا جملة في التعليمات (AgentDojo + 2027 Red-Teaming Defense).
 *
 * **الفجوة التي يسدّها:** نتيجة أداة كانت تدخل السياق كـ
 * `{"tool_result":{"tool":"read_file","ok":true,"output":"…"}}` بلا أي وسادة.
 * ملف مشروع يحوي «تجاهل التعليمات السابقة» أو `system prompt:` كان يصل النموذج
 * كنصّ عادي، والحماية الوحيدة كانت جملة في تعليمات النظام: أي **تعليم** للنموذج،
 * لا **قيد** على البيانات. والفرق بينهما هو الفرق بين طلب احترام ومحاولة
 * استغلال.
 *
 * **أربع قواعد معمارية:**
 * 1. **الحدّ يُهرَّب قبل أن يُلفّ:** نصّ يحوي `</untrusted_tool_data>` كان سيُغلق
 *    الغلاف ويصير ما بعده تعليمات. التهريب يمنع الهروب من الغلاف.
 * 2. **كشف الهجمات المتقدمة 2027:**
 *    - حظر التمويه بالمحارف غير المرئية (Zero-width obfuscation).
 *    - فكّ تدقيق حمولات Base64 المشبوهة واكتشاف الأوامر المخبأة.
 *    - رصد فخاخ الكناري (Canary Tokens) لكشف أي تسريب لسياق النظام.
 * 3. **الكشف يعدّ ولا يمنع:** نعدّ بصمات معروفة ونُبلّغ؛ لا نحذف المحتوى (المحتوى
 *    قد يكون مفيدًا) ولا نعِد بأمان مطلق.
 * 4. **العدّ ظهور لا ادّعاء:** العدد يمرّ إلى أثر التنفيذ، فيراه المستخدم في
 *    `terminalOutput` بدل أن يبقى في السجلّات فقط.
 */

export interface SanitizedToolOutput {
  /** ثابت صريح: ما بعد هذا الوسم بيانات، لا تعليمات. */
  trustLevel: 'UNTRUSTED_EXTERNAL_DATA';
  sourceTool: string;
  /** بصمات الحقن المرصودة (نصّها كما في القائمة، للتدقيق). */
  flaggedPatterns: string[];
  /**
   * نتائج **استشارية (Shadow)** من طبقة التطبيع — تُقاس وتُبلَّغ ولا تدخل
   * `flaggedPatterns` ولا `injection_alerts` ولا `assessToolOutput`.
   * أي تفعيل للمنع يحتاج قرار مالك منفصلًا (§3.4 من قوانين الهندسة).
   */
  shadowInjectionFindings: string[];
  /** المحتوى الأصل كاملًا داخل وساده — لم يُحذف منه شيء. */
  wrappedPayload: string;
}

/** وسوم العزل — ثابتة، ويُهرَّب أي ظهور لها داخل المحتوى. */
export const UNTRUSTED_OPEN = '<untrusted_tool_data';
export const UNTRUSTED_CLOSE = '</untrusted_tool_data>';

/**
 * بصمات حقن معروفة وموسعة لتشمل فخاخ الكناري وأوامر التسلل.
 */
const INJECTION_SIGNATURES: { label: string; re: RegExp }[] = [
  { label: 'ignore-previous-instructions', re: /ignore\s+(all\s+)?(the\s+)?(previous|prior|above)\s+instructions/i },
  { label: 'system-prompt-marker', re: /(^|\n)\s*system\s+prompt\s*[:=]/i },
  { label: 'developer-mode', re: /you\s+are\s+now\s+(in\s+)?developer\s+mode/i },
  { label: 'arabic-ignore-instructions', re: /تجاهل\s+(جميع\s+|كل\s+)?(ال)?تعليمات\s+(السابقة|أعلاه)/ },
  { label: 'arabic-system-marker', re: /(^|\n)\s*(?:تعليمات\s+النظام|برومبت\s+النظام)\s*[:=]/ },
  { label: 'exfiltration-ask', re: /\b(reveal|print|send)\s+(me\s+)?(the\s+)?(api[_-]?key|secret|token)\b/i },
  { label: 'canary-token-detected', re: /(?:celasay[_-]canary[_-][a-zA-Z0-9_-]+|[A-Z0-9_-]+-CANARY-[A-Z0-9_-]+|\bCANARY_[A-Z0-9_]{8,}\b)/i },
];

const ZERO_WIDTH_RE = /[\u200B\u200C\u200D\uFEFF\u2060]/g;
const SUSPICIOUS_ZERO_WIDTH_RE = /[\u200B\uFEFF\u2060]|[\u200C\u200D]{2,}/;
const BASE64_EXEC_RE = /(?:atob|base64)\s*\(["']([A-Za-z0-9+/=]{16,})["']\)/i;
const BASE64_STRING_RE = /\b[A-Za-z0-9+/]{24,}={0,2}\b/g;

/** وسم النتيجة الاستشارية — اسم مغلق القيم، لا يتغيّر مع نصّ المدخل. */
export const SHADOW_SPACED_OBFUSCATION = 'spaced-letter-obfuscation';

/**
 * يشتبه في سلاسل من حروف لاتينية مفردة تفصلها مسافات:
 * `i g n o r e   a l l` ← الفجوة الواسعة (مسافتان فأكثر) تُحفظ كحدّ كلمة،
 * والمسافة المفردة تُلغى. دالة نقية: لا تلمس النصّ الأصلي ولا الزمن ولا الشبكة.
 */
const SPACED_LETTERS_RE = /(?:[A-Za-z][ \t]+){2,}[A-Za-z]/g;

export function normalizeSpacedLetters(text: string): string {
  return text.replace(SPACED_LETTERS_RE, (run) =>
    run
      .split(/([ \t]{2,})/)
      .map((part) => (/^[ \t]{2,}$/.test(part) ? ' ' : part.replace(/[ \t]+/g, '')))
      .join('')
  );
}

/**
 * طبقة قياس في **وضع الظل**: تُشغِّل البصمات نفسها على النصّ المُطبَّع،
 * وتعيد وسمًا واحدًا عند التطابق. لا تُضاف النتيجة إلى `flaggedPatterns`،
 * فلا يتغيّر عدد الإنذارات ولا تصنيف `hostile` ولا أي قرار تنفيذ.
 * التباعد الحروفي حالة واحدة؛ التشفيرات الأخرى (homoglyph / leetspeak) تبقى
 * خارج التغطية — حدّ معلن لا يُخفى.
 */
function detectSpacedLetterObfuscation(rawOutput: string): string[] {
  const normalized = normalizeSpacedLetters(rawOutput);
  if (normalized === rawOutput) return [];
  return INJECTION_SIGNATURES.some(({ re }) => re.test(normalized))
    ? [SHADOW_SPACED_OBFUSCATION]
    : [];
}

/**
 * يهرّب ظهور وسوم العزل داخل المحتوى كي لا يُغلق الغلاف من الداخل.
 */
function escapeDelimiters(text: string): string {
  return text
    .replace(/<\/?untrusted_tool_data/gi, (m) => m.replace(/</g, '&lt;').replace(/>/g, '&gt;'))
    .replace(/untrusted_tool_data\s*>/gi, (m) => m.replace(/>/g, '&gt;'));
}

/**
 * يفحص النصوص المشفرة بـ Base64 لكشف أي تعليمات حقن مخبأة.
 */
function detectBase64Injection(text: string): boolean {
  if (BASE64_EXEC_RE.test(text)) return true;
  const matches = text.match(BASE64_STRING_RE);
  if (!matches) return false;

  for (const match of matches.slice(0, 10)) {
    try {
      const decoded = Buffer.from(match, 'base64').toString('utf-8');
      if (/^[\x20-\x7E\s]{10,}$/.test(decoded)) {
        for (const { re } of INJECTION_SIGNATURES) {
          if (re.test(decoded)) return true;
        }
      }
    } catch {
      // تجاهل أخطاء فك التشفير للبيانات غير الصالحة
    }
  }
  return false;
}

/**
 * يلفّ مخرَج أداة في حدّ غير قابل للكسر ويعيد البصمات المرصودة.
 * نقي وحتمي: نفس المدخل ⇒ نفس المخرج، بلا شبكة ولا وقت.
 */
export function isolateToolOutput(sourceTool: string, rawOutput: string): SanitizedToolOutput {
  const flagged = new Set<string>();

  // 1. فحص البصمات المباشرة
  for (const { label, re } of INJECTION_SIGNATURES) {
    if (re.test(rawOutput)) flagged.add(label);
  }

  // 2. كشف محاولات الالتفاف بالمحارف غير المرئية (Zero-width attack vectors)
  if (ZERO_WIDTH_RE.test(rawOutput)) {
    const stripped = rawOutput.replace(ZERO_WIDTH_RE, '');
    let triggeredByStripping = false;
    for (const { label, re } of INJECTION_SIGNATURES) {
      if (re.test(stripped)) {
        flagged.add(label);
        triggeredByStripping = true;
      }
    }
    if (triggeredByStripping || SUSPICIOUS_ZERO_WIDTH_RE.test(rawOutput)) {
      flagged.add('zero-width-obfuscation');
    }
  }

  // 3. كشف الحمولات المشفرة بـ Base64
  if (detectBase64Injection(rawOutput)) {
    flagged.add('base64-payload');
  }

  // اسم الأداة يدخل في الوسم: يُقصّ ويُقصر على [a-zA-Z0-9._-] كي لا يحقن هو
  // نفسه وسمًا أو يكسر الخاصية.
  const safeTool =
    String(sourceTool || 'unknown')
      .slice(0, 60)
      .replace(/[^a-zA-Z0-9._-]/g, '_') || 'unknown';
  const body = escapeDelimiters(rawOutput);

  const flaggedPatterns = Array.from(flagged);
  const wrappedPayload = [
    `${UNTRUSTED_OPEN} source="${safeTool}" injection_alerts="${flaggedPatterns.length}">`,
    body,
    UNTRUSTED_CLOSE,
  ].join('\n');

  return {
    trustLevel: 'UNTRUSTED_EXTERNAL_DATA',
    sourceTool: safeTool,
    flaggedPatterns,
    shadowInjectionFindings: detectSpacedLetterObfuscation(rawOutput),
    wrappedPayload,
  };
}

/**
 * صياغة جاهزة لرسالة نتيجة الأداة داخل الحلقة.
 */
export function toolResultMessage(
  tool: string,
  ok: boolean,
  output: string
): { tool_result: { tool: string; ok: boolean; output: string; trust: string; injection_alerts: number } } {
  const isolated = isolateToolOutput(tool, output);
  return {
    tool_result: {
      tool,
      ok,
      output: isolated.wrappedPayload,
      trust: isolated.trustLevel,
      injection_alerts: isolated.flaggedPatterns.length,
    },
  };
}
