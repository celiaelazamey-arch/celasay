/**
 * المصدر الموثوق الوحيد للبصمة القانونية JSON (ترتيب مفاتيح ثابت متكرر).
 *
 * وحّد G7 (2026-12-24) نسختين كانتا مكررتين: نسخة `evidenceProvenance`
 * (حاملة للتوقيع — دلالتها محفوظة هنا حرفيًا حتى لا يتغير أي digest أو
 * توقيع قائم) ونسخة `agentEngine` (بصمة كشف الحلقات). أثبت اختبار التكافؤ
 * (`tests/canonicalJsonParity.test.ts`) تطابقهما على كل قيم JSON-safe —
 * وهي المجال الوحيد الذي تصل إليه مواقع الاستدعاء فعليًا (معاملات أدوات
 * من `JSON.parse`، وكائنات إثبات مبنية داخليًا). الاختلافان الوحيدان خارج
 * ذلك المجال موثقان ومثبتان في الاختبار: الخاصية بقيمة `undefined`/دالة
 * تُسقَط هنا (لا تُصفَّر)، و`undefined` العلوي يعطي `undefined` لا `'null'`.
 * لا واردات — دالة نقية.
 */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, nested]) => nested !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }
  return value;
}

/** بصمة قانونية: `JSON.stringify` بعد `canonicalize` (مفاتيح مرتبة، undefined مُسقَطة). */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}
