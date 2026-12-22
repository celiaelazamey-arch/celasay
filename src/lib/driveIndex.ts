import { buildHeaders } from '@/app/api/supabase/route';
import { resolveServiceEnv } from '@/lib/supabaseServiceEnv';
import { computeLocalEmbedding } from '@/lib/semanticMemory';
import { createPiiVault, redactPii } from '@/lib/piiGuard';
import { operationalAudit } from '@/lib/operationalAudit';

/**
 * فهرس دلالي لملفات Google Drive فوق Supabase (pgvector) — طبقة الكاتب/القارئ.
 *
 * المبدأ نفسه الحاكم لـ responseCache: هذا تحسين لا عقد. كل دالة best-effort:
 * أي غياب بيئة أو جدول (الترحيل 20261217000000 لم يُطبَّق حيًا بعد) يعيد
 * `available: false` بلا رمي، فيبقى مسار المزامنة القائم يعمل كما كان.
 *
 * حدود مكتوبة لا تُتجاوز هنا:
 *  - النطاقان drive.file (كتابة في ملفات أنشأها التطبيق) و
 *    drive.metadata.readonly (قراءة بيانات وصفية: أسماء/أنواع/روابط مجلد
 *    العمل المثبّت — بلا محتوى) هما السقف؛ «فهرسة درايف كله» تبقى خارج
 *    النطاق وتتطلب drive.readonly بموافقة OAuth جديدة (قرار مالك).
 *  - المقتطف المخزَّن مموّه بـ piiGuard أولًا ومقصوص (800 حرف)؛ لا يُخزَّن
 *    جسم ملف كامل في هذا الجدول أبدًا.
 *  - البحث مرشّح حصرًا بـ user_id المشتق من هوية موثّقة في المسار، ولا
 *    يقبل أي معرّف مستخدم من جسم الطلب.
 */

const INDEX_HTTP_TIMEOUT_MS = 2_500;
const EXCERPT_SOURCE_CHARS = 1_600;
const EXCERPT_STORED_CHARS = 800;

/** عتبة افتراضية أدنى بكثير من عتبة الكاش (0.92): هنا استرجاع مصنّف لا إعادة إجابة. */
export const DRIVE_INDEX_SIMILARITY_THRESHOLD = 0.35;

export const DRIVE_INDEX_TABLE = 'drive_file_index';

export type DriveIndexSource = 'workspace-sync' | 'drive-metadata';

export interface DriveIndexSourceFile {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
  /** محتوى معروف وقت المزامنة؛ يُشتق منه مقتطف مموّه فقط. */
  content?: string;
}

export interface DriveIndexRecord {
  user_id: string;
  drive_file_id: string;
  name: string;
  mime_type: string;
  web_view_link: string | null;
  excerpt: string;
  embedding: string;
  source: DriveIndexSource;
  content_hash: string;
  drive_modified_at: string | null;
}

export interface DriveIndexMatch {
  driveFileId: string;
  name: string;
  mimeType: string;
  webViewLink: string | null;
  excerpt: string;
  source: DriveIndexSource;
  similarity: number;
}

type ServiceEnv = { url: string; serviceKey: string };

/** بيئة خدمة Supabase؛ `null` تعني: الفهرس معطّل بهدوء. */
export function resolveDriveIndexEnv(
  env: Record<string, string | undefined> = process.env
): ServiceEnv | null {
  return resolveServiceEnv(env);
}

/**
 * علم ميزة الفهرس — مطفأ افتراضيًا: تُفعَّل أداة الوكيل فقط بـ`1` أو `true`
 * صراحةً. أي قيمة أخرى (غياب، `0`، `false`، نصّ عشوائي) تعني إيقاف، فلا
 * يفعّل تطبيق الترحيل وحده الأداة في الإنتاج؛ إطفاء العلم يعيد النظام إلى
 * سلوك الفشل المغلق بلا نشر وبلا لمس قاعدة البيانات.
 */
export function driveIndexEnabledFromEnv(
  env: Record<string, string | undefined> = process.env
): boolean {
  const value = (env.DRIVE_INDEX_ENABLED ?? '').trim().toLowerCase();
  return value === '1' || value === 'true';
}

/** مقتطف آمن للتخزين: تمويه PII أولًا ثم قصّ — بهذا الترتيب حصرًا. */
export function buildSafeExcerpt(content: string | undefined): string {
  if (!content) return '';
  const redacted = redactPii(content.slice(0, EXCERPT_SOURCE_CHARS), createPiiVault());
  return redacted.slice(0, EXCERPT_STORED_CHARS);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * يبني صف فهرس واحد من ملف مصدر. يعيد `null` حين لا يصلح الملف للفهرسة
 * (بلا معرّف/اسم، أو تضمين صفري) — التخطي معلن بالعدّ في المستدعي.
 */
export async function buildDriveIndexRecord(
  userId: string,
  file: DriveIndexSourceFile,
  source: DriveIndexSource
): Promise<DriveIndexRecord | null> {
  const driveFileId = file.id.trim().slice(0, 200);
  const name = file.name.trim().slice(0, 500);
  if (!driveFileId || !name) return null;

  const excerpt = source === 'workspace-sync' ? buildSafeExcerpt(file.content) : '';
  const mimeType = (file.mimeType || '').slice(0, 200);
  const embeddingText = excerpt ? `${name}\n${excerpt}` : `${name} ${mimeType}`.trim();
  const embedding = computeLocalEmbedding(embeddingText);
  if (embedding.every((v) => v === 0)) return null;

  const modified = file.modifiedTime && !Number.isNaN(Date.parse(file.modifiedTime))
    ? new Date(file.modifiedTime).toISOString()
    : null;

  return {
    user_id: userId,
    drive_file_id: driveFileId,
    name,
    mime_type: mimeType,
    web_view_link: file.webViewLink ? file.webViewLink.slice(0, 1000) : null,
    excerpt,
    embedding: JSON.stringify(embedding),
    source,
    content_hash: await sha256Hex(`${name}\u0000${excerpt}\u0000${mimeType}`),
    drive_modified_at: modified,
  };
}

/**
 * كتابة دفعية (upsert على (user_id, drive_file_id)). لا ترمي أبدًا:
 * `available:false` تعني بصدق أن الجدول غائب أو البيئة ناقصة أو الشبكة سقطت.
 */
export async function indexDriveFiles(
  env: ServiceEnv | null,
  userId: string,
  files: DriveIndexSourceFile[],
  source: DriveIndexSource
): Promise<{ available: boolean; indexed: number; skipped: number }> {
  const empty = { available: false, indexed: 0, skipped: files.length };
  if (!env || files.length === 0) return empty;
  try {
    const records: DriveIndexRecord[] = [];
    for (const file of files) {
      const record = await buildDriveIndexRecord(userId, file, source);
      if (record) records.push(record);
    }
    if (records.length === 0) return { available: true, indexed: 0, skipped: files.length };

    const res = await fetch(`${env.url}/rest/v1/${DRIVE_INDEX_TABLE}?on_conflict=user_id,drive_file_id`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        ...buildHeaders(env.serviceKey),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      signal: AbortSignal.timeout(INDEX_HTTP_TIMEOUT_MS),
      body: JSON.stringify(records),
    });
    if (!res.ok) return { ...empty, skipped: files.length };
    return { available: true, indexed: records.length, skipped: files.length - records.length };
  } catch {
    return empty;
  }
}

/**
 * بحث دلالي في فهرس مستخدم واحد. يعيد قائمة مرتّبة (قد تكون فارغة) مع
 * علم إتاحة صريح: الفارغة مع `available:true` تعني لا مطابقات فوق العتبة،
 * لا تعني «نجحنا بصمت».
 */
export async function searchDriveIndex(
  env: ServiceEnv | null,
  userId: string,
  query: string,
  opts: { threshold?: number; limit?: number } = {}
): Promise<{ available: boolean; matches: DriveIndexMatch[] }> {
  const unavailable = { available: false, matches: [] as DriveIndexMatch[] };
  if (!env) return unavailable;
  const text = query.trim();
  if (!text) return { available: true, matches: [] };
  try {
    const embedding = computeLocalEmbedding(text);
    if (embedding.every((v) => v === 0)) return { available: true, matches: [] };
    const threshold = opts.threshold ?? DRIVE_INDEX_SIMILARITY_THRESHOLD;
    const res = await fetch(`${env.url}/rest/v1/rpc/match_drive_files`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: buildHeaders(env.serviceKey),
      signal: AbortSignal.timeout(INDEX_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        p_user_id: userId,
        p_query_embedding: JSON.stringify(embedding),
        p_threshold: threshold,
        p_match_count: Math.min(Math.max(opts.limit ?? 8, 1), 20),
      }),
    });
    if (!res.ok) return unavailable;
    const rows = (await res.json()) as {
      drive_file_id?: string;
      name?: string;
      mime_type?: string;
      web_view_link?: string | null;
      excerpt?: string;
      source?: string;
      similarity?: number;
    }[];
    const matches: DriveIndexMatch[] = (Array.isArray(rows) ? rows : [])
      .filter((r): r is typeof r & { drive_file_id: string; name: string } =>
        typeof r.drive_file_id === 'string' && typeof r.name === 'string')
      // بوابة العتبة مكرّرة هنا دفاعًا في العمق، كما في responseCache.
      .filter((r) => (typeof r.similarity === 'number' ? r.similarity : 0) >= threshold)
      .map((r) => ({
        driveFileId: r.drive_file_id,
        name: r.name,
        mimeType: typeof r.mime_type === 'string' ? r.mime_type : '',
        webViewLink: typeof r.web_view_link === 'string' ? r.web_view_link : null,
        excerpt: typeof r.excerpt === 'string' ? r.excerpt.slice(0, EXCERPT_STORED_CHARS) : '',
        source: r.source === 'drive-metadata' ? 'drive-metadata' : 'workspace-sync',
        similarity: typeof r.similarity === 'number' ? r.similarity : 0,
      }));
    return { available: true, matches };
  } catch {
    return unavailable;
  }
}

/**
 * قدرة بحث مُدقَّقة لحلقة الوكيل: تغلّف `searchDriveIndex` بالهوية المُثبَّتة
 * من الخادم وحدها، وتسجّل حدث تدقيق محصىً (النتيجة + الزمن + عدّ المطابقات)
 * بلا نص استعلام وبلا مقتطفات وبلا معرّفات. لا يرمي أبدًا — `searchDriveIndex`
 * نفسه يلتقط كل الأعطال ويعيد `available: false`، وهذا هو الفشل المغلق.
 */
export function createDriveSearch(
  env: ServiceEnv,
  userId: string
): { search: (query: string) => Promise<{ available: boolean; matches: DriveIndexMatch[] }> } {
  return {
    async search(query: string) {
      const started = Date.now();
      const result = await searchDriveIndex(env, userId, query);
      operationalAudit({
        component: 'drive-index',
        action: 'drive-search',
        outcome: result.available ? 'succeeded' : 'failed',
        detail: result.available
          ? result.matches.length > 0
            ? 'ok'
            : 'no-matches'
          : 'unavailable',
        count: result.matches.length,
        durationMs: Date.now() - started,
      });
      return result;
    },
  };
}
