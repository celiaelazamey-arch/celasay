import { buildHeaders } from '@/app/api/supabase/route';
import { resolveServiceEnv, type SupabaseServiceEnv } from '@/lib/supabaseServiceEnv';
import { projectStatus } from '@/lib/tenantPolicy';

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

/** Admin diagnostic only. Check the gateway's explicit origin, not its default.
 * HEAD with limit zero tests read access, not RPC availability or write access. */
export async function probeWorkspaceRead() {
  if (projectStatus() !== 'approved') return 'not-approved';
  const env = resolveServiceEnv();
  // لا شرطَ على NEXT_PUBLIC تحديدًا: resolveServiceEnv يقبل SUPABASE_URL أيضًا،
  // وحين يكون المشروع approved فالعنوان الصريح في env لا بد أن يساوي عنوانَ
  // التثبيت (projectStatus يقارن auth وservice به) — فالمسبار يقرأ البوابة
  // المعتمدة أيًّا كان أيُّ المتغيرين حملها. بلا أي عنوان صريح تبقى
  // resolveServiceEnv فارغةً والحالة unconfigured كما كانت.
  if (!env || env.serviceKey.startsWith('sb_publishable_')) {
    return 'unconfigured';
  }
  try {
    const res = await fetch(`${env.url}/rest/v1/agent_sessions?select=id,user_id&limit=0`, {
      method: 'HEAD', headers: buildHeaders(env.serviceKey), cache: 'no-store',
      redirect: 'error', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) return 'denied';
    return res.ok && res.headers.has('content-range') ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

/** حالة جدول في القاعدة الحيّة. */
export type TableState = 'active' | 'pending-migration' | 'unconfigured' | 'error';

/** اسم جدول آمن فقط (مُعرّف SQL قياسي بأحرف صغيرة). */
const TABLE_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * تشخيص فشل المسبار — **بلا أسرار وبلا مقاطع من ردود المزوّد**.
 *
 * لماذا `kind` مصنَّف لا `body`: تعليق الجدول أعلاه يمنع إعادة أي مقتطف من رد
 * مزوّد، والمسار العام `/api/health/subsystems` مفتوح بلا مصادقة عند وجود
 * `CRON_SECRET`. فالمعلومة التي تنقذ التشخيص هي: هل الحالة من مخطّط PostgREST
 * نفسه، أم من مضيف لم يُبلَّغ بالجدول، أم من مفتاح/صلاحية، أم من توجيه؟
 * وهذا التصنيف يكفي لحسم كل فرضية بلا تسريب حرف واحد من الاستجابة.
 */
export type ProbeFailureKind =
  | 'schema-cache' // PGRST20x — PostgREST لا يعرف الجدول
  | 'pg-undefined-table' // 42P01 — القاعدة لا تعرف الجدول
  | 'auth' // 401/403 — مفتاح أو صلاحية
  | 'redirect' // 3xx — رابط المشروع أو إعادة توجيه
  | 'server' // 5xx
  | 'timeout'
  | 'network'
  | 'other';

/** التشخيص: تصنيف + رمز HTTP + بصمة مضيف/مشروع آمنة (بلا مفتاح ولا مسار). */
export interface ProbeDiagnostic {
  /** اسم الجدول كما استُدعي — آمن لأنه يمرّ بنمط الاسم الصارم. */
  table: string;
  status: number;
  kind: ProbeFailureKind;
  /** وسيط PostgREST نفسه من جسم الاستجابة (`PGRST205` / `42P01`)، أو `null`. */
  code: string | null;
  /** `xxxxxxxx` من مضيف `db.<ref>.supabase.co` أو `<ref>.supabase.co`؛ `null` لغيره. */
  hostRef: string | null;
  /** `true` إن كان مضيف الطلب على نطاق Supabase. */
  supabaseHost: boolean;
}

const SUPABASE_HOST_RE = /^([a-z0-9]{6,})\.supabase\.(co|in)$/i;

/**
 * بصمة المشروع من `env.url` — **أول 6 أحرف فقط**.
 *
 * الرابط العام ليس سراً، لكن بصمة قصيرة تكفي لحسم «هل Vercel يتكلّم مع
 * `yqzhgogmtscoqejuxplv` أم مع مشروع آخر؟» بلا نشر رابط كامل ولا مفتاح في
 * استجابة عامة. وأي مضيف غير `*.supabase.*` يعود `null` بدل تخمينه.
 */
export function projectRefFingerprint(rawUrl: string): { ref6: string | null; supabaseHost: boolean } {
  let host = '';
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return { ref6: null, supabaseHost: false };
  }
  const m = SUPABASE_HOST_RE.exec(host);
  if (m) return { ref6: m[1].slice(0, 6), supabaseHost: true };
  // `db.<ref>.supabase.co` نطاق Supabase أيضاً (مضيف القاعدة المباشر). تصنيفه
  // «غريباً» يخفي حقيقة مفيدة: أن الرابط يشير إلى المشروع الصحيح لكن المسار
  // خاطئ — وهذا فشل قابل للتشخيص، لا رابط مجهول.
  const parts = host.split('.');
  if (parts.length >= 3 && parts[0] === 'db' && /^[a-z0-9]{6,}$/i.test(parts[1])) {
    const isSupabaseDomain = /\.supabase\.(co|in)$/i.test(host);
    return { ref6: parts[1].slice(0, 6), supabaseHost: isSupabaseDomain };
  }
  return { ref6: null, supabaseHost: false };
}

/** تصنيف استجابة فاشلة — **الحقول المسموحة فقط** تُقرأ، لا يُعاد أي نص. */
export function classifyProbeFailure(status: number, body: string): ProbeFailureKind {
  if (status === 401 || status === 403) return 'auth';
  if (status >= 300 && status < 400) return 'redirect';
  if (status >= 500) return 'server';
  if (/PGRST20\d/.test(body) || /schema cache/i.test(body)) return 'schema-cache';
  if (/\b42P01\b/.test(body) || /does not exist/i.test(body)) return 'pg-undefined-table';
  return 'other';
}

/**
 * استعلام تجريبي لكل جدول — **يُفعَّل صراحةً، ولا يعمل في المسار العام**.
 *
 * الافتراضي `off`: `probeTableState` هي الطريق غير التشخيصي، فلا يُنقر إضافي على
 * القاعدة في كل نبضة مراقبة. المسار المحمي هو وحده من يطلب التشخيص.
 */
export interface ProbeOptions {
  /** اجمع تشخيصاً مفصّلاً للفشل. افتراضي `false`. */
  diagnostic?: boolean;
}

export function readProbeDiagnostic(
  env: SupabaseServiceEnv,
  table: string,
  status: number,
  body: string
): ProbeDiagnostic {
  const { ref6, supabaseHost } = projectRefFingerprint(env.url);
  const codeMatch = /"\s*code\s*"\s*:\s*"([A-Za-z0-9]{4,10})"/.exec(body);
  return {
    table,
    status,
    kind: classifyProbeFailure(status, body),
    code: codeMatch ? codeMatch[1] : null,
    hostRef: ref6,
    supabaseHost,
  };
}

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
export interface TableProbeResult {
  state: TableState;
  /** التشخيص عند طلبه صراحةً؛ `null` في المسار العادي. */
  diagnostic: ProbeDiagnostic | null;
}

/** المنفّذ الوحيد: يحسب الحالة، ويجمع التشخيص فقط إن طُلب. */
export async function probeTableWithDiagnostic(
  env: SupabaseServiceEnv | null,
  table: string,
  options: ProbeOptions = {}
): Promise<TableProbeResult> {
  if (!env) return { state: 'unconfigured', diagnostic: null };
  const wantDiag = options.diagnostic === true;
  const fingerprint = wantDiag ? projectRefFingerprint(env.url) : null;
  try {
    const res = await fetch(`${tableUrl(env, table)}?select=id&limit=1`, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      headers: { ...buildHeaders(env.serviceKey), Prefer: 'count=exact' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.ok) return { state: 'active', diagnostic: null };
    const body = await res.text().catch(() => '');
    const state: TableState = isMissingRelationResponse(res.status, body)
      ? 'pending-migration'
      : 'error';
    const diagnostic: ProbeDiagnostic | null = wantDiag
      ? {
          table,
          status: res.status,
          kind: classifyProbeFailure(res.status, body),
          code: (/"\s*code\s*"\s*:\s*"([A-Za-z0-9]{4,10})"/.exec(body) || [])[1] ?? null,
          hostRef: fingerprint!.ref6,
          supabaseHost: fingerprint!.supabaseHost,
        }
      : null;
    return { state, diagnostic };
  } catch (err) {
    const timeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const diagnostic: ProbeDiagnostic | null = wantDiag
      ? {
          table,
          status: 0,
          kind: timeout ? 'timeout' : 'network',
          code: null,
          hostRef: fingerprint!.ref6,
          supabaseHost: fingerprint!.supabaseHost,
        }
      : null;
    return { state: 'error', diagnostic };
  }
}

export async function probeTableState(
  env: SupabaseServiceEnv | null,
  table: string,
  options: ProbeOptions = {}
): Promise<TableState> {
  const { state } = await probeTableWithDiagnostic(env, table, options);
  return state;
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
