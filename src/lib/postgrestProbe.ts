import { buildHeaders } from '@/app/api/supabase/route';
import type { SupabaseServiceEnv } from '@/lib/supabaseServiceEnv';

/**
 * مجسّات PostgREST للقراءة فقط — الطبقة الدنيا لمراقبة الأنظمة الفرعية.
 *
 * المبدأ: المراقبة لا تُسقط الخدمة. أي فشل شبكة أو مهلة أو جدول غائب يعود
 * كحالة صريحة (`pending-migration` / `error`) بلا رمي، فتظل `/api/health`
 * حيّة حتى لو تعطّل القياس نفسه.
 *
 * الصدق قبل الجمال: لا نُخمّن — «الجدول غير موجود» تُستنتج من رمز PostgREST
 * نفسه (42P01 / PGRST205)، وليست استنتاجاً من فشل عابر.
 *
 * الأمان: لا تُعاد أي قيمة بيئة ولا مفتاح، والجداول المُقاسة محصورة بنمط اسم
 * صارم. الحمولة الناتجة أعداد وحالات فقط.
 */

/** سقف زمني قصير: المراقبة لا تُبطئ فحص الصحة. */
export const PROBE_TIMEOUT_MS = 1_500;

/** حالة جدول في القاعدة الحيّة. */
export type TableState = 'active' | 'pending-migration' | 'unconfigured' | 'error';

/** اسم جدول آمن فقط (مُعرّف SQL قياسي بأحرف صغيرة). */
const TABLE_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * هل استجابة PostgREST تعني «الجدول غير موجود» (أي الترحيل لم يُطبَّق بعد)؟
 *
 * رمزان معتبران: `42P01` من PostgreSQL نفسه، و`PGRST205` من ذاكرة مخطّط
 * Supabase. الفحص النصي محصور في رسائل محددة لتفادي تصنيف فشل عابر كترحيلٍ
 * ناقص (الخطأ العابر يجب أن يبقى `error`).
 */
export function isMissingRelationResponse(status: number, body: string): boolean {
  if (status !== 404 && status !== 400) return false;
  return /"\s*code\s*"\s*:\s*"(?:42P01|PGRST20\d)"|\b42P01\b|does not exist|Could not find the table|schema cache/i.test(
    body
  );
}

function tableUrl(env: SupabaseServiceEnv, table: string): string {
  if (!TABLE_NAME_RE.test(table)) throw new Error('invalid-table-name');
  return `${env.url}/rest/v1/${table}`;
}

/**
 * يقرأ حالة الجدول: `active` (موجود ومقروء)، `pending-migration` (غير منشأ)،
 * `unconfigured` (لا بيئة خدمة)، `error` (تعذّر القياس).
 */
export async function probeTableState(
  env: SupabaseServiceEnv | null,
  table: string
): Promise<TableState> {
  if (!env) return 'unconfigured';
  try {
    const res = await fetch(`${tableUrl(env, table)}?select=id&limit=1`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      headers: { ...buildHeaders(env.serviceKey), Prefer: 'count=exact' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.ok) return 'active';
    const body = await res.text().catch(() => '');
    return isMissingRelationResponse(res.status, body) ? 'pending-migration' : 'error';
  } catch {
    return 'error';
  }
}

/**
 * عدد الصفوف المطابقة من ترويسة `Content-Range` (`0-1/37` ⟵ 37).
 * `null` تعني «تعذّر القياس» — لا صفر كاذب.
 */
export function parseContentRangeCount(header: string | null): number | null {
  if (!header) return null;
  const m = /\/(\d+)\s*$/.exec(header.trim());
  if (!m) return null; // `*` = مجهول
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** فلاتر PostgREST جاهزة (المفتاح مُتحقَّق من نمط آمن). */
export type RowFilters = Record<string, string>;

const FILTER_KEY_RE = /^[a-z_][a-z0-9_]{0,62}$/;

function buildQuery(filters: RowFilters, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ select: 'id', ...extra });
  for (const [key, value] of Object.entries(filters)) {
    if (!FILTER_KEY_RE.test(key)) throw new Error('invalid-filter-key');
    query.set(key, value);
  }
  return query.toString();
}

/** عدد الصفوف المطابقة — طلب واحد بـ `limit=1` و`count=exact` (رخيص ودقيق). */
export async function countRows(
  env: SupabaseServiceEnv | null,
  table: string,
  filters: RowFilters = {}
): Promise<number | null> {
  if (!env) return null;
  try {
    const res = await fetch(`${tableUrl(env, table)}?${buildQuery(filters, { limit: '1' })}`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      headers: { ...buildHeaders(env.serviceKey), Prefer: 'count=exact' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return parseContentRangeCount(res.headers.get('content-range'));
  } catch {
    return null;
  }
}

/** صفوف مختارة (حد أعلى صارم) — تُستخدم لتصنيف أسباب الفشل بلا كشف نصوصها. */
export async function selectRows<T>(
  env: SupabaseServiceEnv | null,
  table: string,
  options: { columns: string; filters?: RowFilters; limit: number; order?: string }
): Promise<T[]> {
  if (!env) return [];
  try {
    const query = new URLSearchParams({ select: options.columns, limit: String(options.limit) });
    if (options.order) query.set('order', options.order);
    for (const [key, value] of Object.entries(options.filters ?? {})) {
      if (!FILTER_KEY_RE.test(key)) throw new Error('invalid-filter-key');
      query.set(key, value);
    }
    const res = await fetch(`${tableUrl(env, table)}?${query.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as unknown;
    return Array.isArray(rows) ? (rows as T[]) : [];
  } catch {
    return [];
  }
}
