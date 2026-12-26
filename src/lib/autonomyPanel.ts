/**
 * لوحة الاستقلال — قراءة واعية لملفٍ مقيس، لا أرقام مكتوبة بيد.
 *
 * المصدر الوحيد: `docs/evidence/autonomy-panel.json`، ويولّده
 * `tools/autonomyPanel.mjs --write` من الشجرة (لا شبكة، لا وقت، لا git). وأي
 * انحراف بين الملف والشجرة يُسقط `precommit --check` واختبار
 * `tests/autonomyPanel.test.ts` — لأن رقمًا لا يُعاد إنتاجه ليس رقمًا.
 *
 * القاعدتان الموروثتان من صفحة /system:
 *   1. لا رقم بلا ملف — كل مؤشر يحمل أدلته.
 *   2. الغياب يُعلَن — ملف مفقود أو تالف يعني «غير مقيس»، لا صفرًا صامتًا.
 */

export const PANEL_PATH = 'docs/evidence/autonomy-panel.json';

export interface PanelIndicator {
  id: string;
  label: string;
  value: number;
  unit: string;
  detail: string;
  evidence: string[];
  verdict: string;
}

export interface AutonomyPanelData {
  _generated?: string;
  _why?: string;
  _method?: string;
  _noComposite?: string;
  indicators: PanelIndicator[];
}

function isIndicator(value: unknown): value is PanelIndicator {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === 'string' &&
    typeof item.label === 'string' &&
    typeof item.value === 'number' &&
    Number.isFinite(item.value) &&
    typeof item.unit === 'string' &&
    typeof item.detail === 'string' &&
    typeof item.verdict === 'string' &&
    Array.isArray(item.evidence) &&
    item.evidence.every((entry) => typeof entry === 'string')
  );
}

/**
 * تحقّق بلا استثناء: مدخل غير صالح يُرجع null، فلا تُعرض لوحة نصف مقروءة.
 * الشكل يُشترط كاملًا (ستة مؤشرات على الأقل) لأن ملفًا مقصوصًا أسوأ من غيابه:
 * يبدو مكتملًا.
 */
export function parsePanel(raw: unknown): AutonomyPanelData | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.indicators) || data.indicators.length < 6) return null;
  if (!data.indicators.every(isIndicator)) return null;
  return {
    _generated: typeof data._generated === 'string' ? data._generated : undefined,
    _why: typeof data._why === 'string' ? data._why : undefined,
    _method: typeof data._method === 'string' ? data._method : undefined,
    _noComposite: typeof data._noComposite === 'string' ? data._noComposite : undefined,
    indicators: data.indicators,
  };
}

/** «0.92» يبقى كسرًا، و«33» يبقى صحيحًا — بلا تقريب يوحّد المختلفين. */
export function formatValue(indicator: PanelIndicator): string {
  const value = Number.isInteger(indicator.value)
    ? String(indicator.value)
    : indicator.value.toFixed(2);
  return `${value} ${indicator.unit}`;
}

/** ملخص الأدلة: العدد أولًا، ثم أول مسارين — الباقي في التفاصيل. */
export function evidenceSummary(indicator: PanelIndicator): string {
  const count = indicator.evidence.length;
  if (count === 0) return 'بلا أدلة مسماة';
  const head = indicator.evidence.slice(0, 2).join(' · ');
  return count <= 2 ? head : `${head} · +${count - 2}`;
}

/** هل المؤشر يستحق تنبيهًا؟ القاعدة واحدة ومعلنة: صفر يعني غيابًا لا اكتمالًا. */
export function isConcerning(indicator: PanelIndicator): boolean {
  return indicator.value === 0;
}
