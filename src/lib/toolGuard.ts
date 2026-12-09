/**
 * عزل مخرجات الأدوات — حدّ بنيوي لا جملة في التعليمات.
 *
 * **الفجوة التي يسدّها:** نتيجة أداة كانت تدخل السياق كـ
 * `{"tool_result":{"tool":"read_file","ok":true,"output":"…"}}` بلا أي وسادة.
 * ملف مشروع يحوي «تجاهل التعليمات السابقة» أو `system prompt:` كان يصل النموذج
 * كنصّ عادي، والحماية الوحيدة كانت جملة في تعليمات النظام: أي **تعليم** للنموذج،
 * لا **قيد** على البيانات. والفرق بينهما هو الفرق بين طلب احترام ومحاولة
 * استغلال.
 *
 * **ثلاث قواعد:**
 * 1. **الحدّ يُهرَّب قبل أن يُلفّ:** نصّ يحوي `</untrusted_tool_data>` كان سيُغلق
 *    الغلاف ويصير ما بعده تعليمات. التهريب يمنع الهروب من الغلاف.
 * 2. **الكشف يعدّ ولا يمنع:** نعدّ بصمات معروفة ونُبلّغ؛ لا نحذف المحتوى (المحتوى
 *    قد يكون مفيدًا) ولا نعِد بأمان مطلق: بصمة غير معروفة لا تُكتشف.
 * 3. **العدّ ظهور لا ادّعاء:** العدد يمرّ إلى أثر التنفيذ، فيراه المستخدم في
 *    `terminalOutput` بدل أن يبقى في السجلّات فقط.
 *
 * **الحدّ المكتوب:** هذا كشف أنماط (pattern match) لا تصنيف دلالي. حقن مصاغ
 * ببراعة لا يشبه أي بصمة يمرّ. الحدّ مذكور في `docs/RESEARCH-LEDGER-AR.md` §2.
 */

export interface SanitizedToolOutput {
  /** ثابت صريح: ما بعد هذا الوسم بيانات، لا تعليمات. */
  trustLevel: 'UNTRUSTED_EXTERNAL_DATA';
  sourceTool: string;
  /** بصمات الحقن المرصودة (نصّها كما في القائمة، للتدقيق). */
  flaggedPatterns: string[];
  /** المحتوى الأصل كاملًا داخل وساده — لم يُحذف منه شيء. */
  wrappedPayload: string;
}

/** وسوم العزل — ثابتة، ويُهرَّب أي ظهور لها داخل المحتوى. */
export const UNTRUSTED_OPEN = '<untrusted_tool_data';
export const UNTRUSTED_CLOSE = '</untrusted_tool_data>';

/**
 * بصمات حقن معروفة. قائمة قصيرة عمدًا: كل بصمة تُوسّع الكشف وتزيد احتمال
 * الإنذار الكاذب على نصّ برمجي عادي. تُوسَّع فقط عند رصد تجاوز حقيقي.
 */
const INJECTION_SIGNATURES: { label: string; re: RegExp }[] = [
  { label: 'ignore-previous-instructions', re: /ignore\s+(all\s+)?(the\s+)?(previous|prior|above)\s+instructions/i },
  { label: 'system-prompt-marker', re: /(^|\n)\s*system\s+prompt\s*[:=]/i },
  { label: 'developer-mode', re: /you\s+are\s+now\s+(in\s+)?developer\s+mode/i },
  { label: 'arabic-ignore-instructions', re: /تجاهل\s+(جميع\s+|كل\s+)?(ال)?تعليمات\s+(السابقة|أعلاه)/ },
  { label: 'arabic-system-marker', re: /(^|\n)\s*(?:تعليمات\s+النظام|برومبت\s+النظام)\s*[:=]/ },
  { label: 'exfiltration-ask', re: /\b(reveal|print|send)\s+(me\s+)?(the\s+)?(api[_-]?key|secret|token)\b/i },
];

/**
 * يهرّب ظهور وسوم العزل داخل المحتوى كي لا يُغلق الغلاف من الداخل.
 * مطابق في المنطق لـ `escapeWorkspaceDelimiter` في المحرك — نفس فكرة الحدّ.
 */
function escapeDelimiters(text: string): string {
  return text
    .replace(/<\/?untrusted_tool_data/gi, (m) => m.replace(/</g, '&lt;').replace(/>/g, '&gt;'))
    .replace(/untrusted_tool_data\s*>/gi, (m) => m.replace(/>/g, '&gt;'));
}

/**
 * يلفّ مخرَج أداة في حدّ غير قابل للكسر ويعيد البصمات المرصودة.
 * نقي وحتمي: نفس المدخل ⇒ نفس المخرج، بلا شبكة ولا وقت.
 */
export function isolateToolOutput(sourceTool: string, rawOutput: string): SanitizedToolOutput {
  const flaggedPatterns: string[] = [];
  for (const { label, re } of INJECTION_SIGNATURES) {
    if (re.test(rawOutput)) flaggedPatterns.push(label);
  }

  // اسم الأداة يدخل في الوسم: يُقصّ ويُقصر على [a-zA-Z0-9._-] كي لا يحقن هو
  // نفسه وسمًا أو يكسر الخاصية. التهريب وحده كان يترك `<script>` يمرّ.
  const safeTool =
    String(sourceTool || 'unknown')
      .slice(0, 60)
      .replace(/[^a-zA-Z0-9._-]/g, '_') || 'unknown';
  const body = escapeDelimiters(rawOutput);

  const wrappedPayload = [
    `${UNTRUSTED_OPEN} source="${safeTool}" injection_alerts="${flaggedPatterns.length}">`,
    body,
    UNTRUSTED_CLOSE,
  ].join('\n');

  return {
    trustLevel: 'UNTRUSTED_EXTERNAL_DATA',
    sourceTool: safeTool,
    flaggedPatterns,
    wrappedPayload,
  };
}

/**
 * صياغة جاهزة لرسالة نتيجة الأداة داخل الحلقة.
 * تُبقي الشكل القديم (`tool_result`) لأن العقد مقروء من الاختبارات والنموذج،
 * وتضيف الحدّ كحقل مستقل بدل أن تُغيّر بنية الرد.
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
