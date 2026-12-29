import { createHash } from 'node:crypto';
import { getRedis, isValidUpstashRestUrl, resolveUpstashCredentials } from '@/lib/redis';

/**
 * «عمليات المحو المحكومة» — Controlled Purge Operations (issue #111).
 *
 * طبقة التحكم لمسار المحو الفعلي خلف علم `PURGE_OPS_ENABLED=true` (الافتراضي:
 * معطّل). يقرأ المسار والواجهة العلم نفسه، ثم يستخدمان هذا العقد لربط المعاينة
 * بالموافقة، واستهلاكها مرة واحدة، ومنع إعلان النجاح قبل التحقق اللاحق:
 *
 * 1. دورة الحياة كما وردت في مقترح #111:
 *    REQUESTED → INSPECTING → PREVIEW_READY → AWAITING_APPROVAL → APPROVED
 *    → EXECUTING → VERIFYING → COMPLETED | PARTIAL | FAILED (→ RECOVERY_REVIEW)
 * 2. ربط الموافقة بـ«بصمة المعاينة»: أي تغيّر في مجموعة الأهداف يبطل الموافقة.
 *    `purgeToken.ts` يحمل البصمة و`jti`، والمسار يستهلك الربط هنا.
 * 3. استهلاك ذرّي أحادي الاستخدام عبر نفس نمط `deployConsent.ts`
 *    (Upstash `SET <key> NX PX <ttl>`)، fail-closed حين يغيب المخزن المشترك.
 *    الذاكرة لكل نسخة للاختبارات وبيئة التطوير فقط — وليست وضع إنتاج.
 * 4. تقييم خطوة التحقق بعد التنفيذ: صفر صفوف متبقية = `verified`، غير ذلك =
 *    `partial` — لا يُعلَن نجاح بلا دليل.
 *
 * لا تنفّذ هذه المكتبة حذفًا بنفسها. التنفيذ محصور في route وRPC المقيّدين
 * بالعلم؛ ملف migration موجود في الشجرة لكنه لا يطبّق أو يفعّل نفسه.
 */

export const PURGE_OPS_FLAG_ENV = 'PURGE_OPS_ENABLED';
export const PURGE_OPS_STORE_ENV = 'PURGE_OPS_STORE';
/** بادئة مفاتيح الاستهلاك المشترك — تُقرأ مباشرة من Redis دون تخمين. */
export const PURGE_OPS_CONSUMED_KEY_PREFIX = 'celasay:purge-ops:consumed:';

/** لا يفتح الطبقة إلا بالقيمة الحرفية `true` — لا `1` ولا `yes` ولا `TRUE`. */
export function isPurgeOpsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env[PURGE_OPS_FLAG_ENV] || '').trim() === 'true';
}

// ---------------------------------------------------------------------------
// دورة الحياة
// ---------------------------------------------------------------------------

export const PURGE_OPS_STATES = [
  'REQUESTED',
  'INSPECTING',
  'PREVIEW_READY',
  'AWAITING_APPROVAL',
  'APPROVED',
  'EXECUTING',
  'VERIFYING',
  'COMPLETED',
  'PARTIAL',
  'FAILED',
  'RECOVERY_REVIEW',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type PurgeOpState = (typeof PURGE_OPS_STATES)[number];

const TERMINAL: ReadonlySet<PurgeOpState> = new Set([
  'COMPLETED',
  'RECOVERY_REVIEW',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]);

const TRANSITIONS: Readonly<Record<PurgeOpState, readonly PurgeOpState[]>> = {
  REQUESTED: ['INSPECTING', 'CANCELLED'],
  INSPECTING: ['PREVIEW_READY', 'REJECTED', 'CANCELLED'],
  PREVIEW_READY: ['AWAITING_APPROVAL', 'CANCELLED'],
  AWAITING_APPROVAL: ['APPROVED', 'CANCELLED', 'EXPIRED'],
  APPROVED: ['EXECUTING', 'EXPIRED', 'CANCELLED'],
  EXECUTING: ['VERIFYING', 'FAILED'],
  VERIFYING: ['COMPLETED', 'PARTIAL', 'FAILED'],
  COMPLETED: [],
  PARTIAL: ['RECOVERY_REVIEW'],
  FAILED: ['RECOVERY_REVIEW'],
  RECOVERY_REVIEW: [],
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export class PurgeOpTransitionError extends Error {
  constructor(
    public readonly from: PurgeOpState,
    public readonly to: PurgeOpState,
  ) {
    super(`invalid-transition:${from}->${to}`);
    this.name = 'PurgeOpTransitionError';
  }
}

export function isPurgeOpState(value: unknown): value is PurgeOpState {
  return typeof value === 'string' && (PURGE_OPS_STATES as readonly string[]).includes(value);
}

export function isTerminalState(state: PurgeOpState): boolean {
  return TERMINAL.has(state);
}

export function allowedTransitions(from: PurgeOpState): readonly PurgeOpState[] {
  return TRANSITIONS[from];
}

export function canTransition(from: PurgeOpState, to: PurgeOpState): boolean {
  return TRANSITIONS[from].includes(to);
}

/** يرمي عند الانتقال غير المشروع — لا تُبتلع الأخطاء في مسارات الحذف. */
export function assertTransition(from: PurgeOpState, to: PurgeOpState): void {
  if (!canTransition(from, to)) throw new PurgeOpTransitionError(from, to);
}

// ---------------------------------------------------------------------------
// بصمة المعاينة — ربط الموافقة بمجموعة الأهداف المعروضة بالضبط
// ---------------------------------------------------------------------------

/**
 * بصمة حتمية لمجموعة الأهداف: تُرتّب وتُزيل التكرار قبل التجزئة، فتتساوى
 * البصمة لكل ترتيب إدخال. أي تغيّر في العضوية يغيّر البصمة — فإما أن تنطبق
 * الموافقة على المعاينة نفسها أو تُرفض، لا «نفس الحذف لولا بعض السجلات».
 *
 * مجموعة فارغة تُرفض: موافقة بلا أهداف هي موافقة على المجهول.
 */
export function hashPreviewTargets(targetIds: readonly string[]): string {
  const canonical = Array.from(
    new Set(targetIds.map((t) => t.trim()).filter((t) => t.length > 0)),
  ).sort();
  if (canonical.length === 0) {
    throw new Error('preview-targets-empty');
  }
  // JSON يفصل حدود العناصر بلا التباس؛ الربط بسطر جديد وحده يجعل
  // ['a', 'b'] و['a\nb'] ينتجان البايتات نفسها إذا احتوى المعرّف سطرًا جديدًا.
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

/**
 * مفتاح الربط الأحادي: يجمع (المستخدم، معرّف الموافقة jti، بصمة المعاينة).
 * يُستخدم كمفتاح استهلاك في المخزن المشترك وكمرجع أدلة في التقرير —
 * ولا يكشف أي محتوى عن الأهداف نفسها.
 */
export function computeApprovalBinding(userId: string, jti: string, previewHash: string): string {
  return createHash('sha256')
    .update(`${userId}.${jti}.${previewHash}`, 'utf8')
    .digest('hex');
}

/** هل ما زال طلب التنفيذ يطابق المعاينة المعتمدة؟ (لا حذف «شبه نفسه») */
export function isTargetSetImmutable(approvedPreviewHash: string, currentTargets: readonly string[]): boolean {
  try {
    return hashPreviewTargets(currentTargets) === approvedPreviewHash;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// المخزن الذرّي للاستهلاك (نفس نمط deployConsent — Redis الموجود فقط)
// ---------------------------------------------------------------------------

/**
 * `shared`        — Upstash Redis مهيّأ: استهلاك ذري عبر النسخ.
 * `memory`        — بلا اعتماديات: ذاكرة النسخة (تطوير/اختبار فقط).
 * `off`           — مُعطَّل صراحةً = **منع**.
 * `misconfigured` — طُلب المشترك أو الاعتماديات غير صالحة = **منع**.
 */
export type PurgeOpsStoreMode = 'shared' | 'memory' | 'off' | 'misconfigured';

export function resolvePurgeOpsStoreMode(
  env: Record<string, string | undefined> = process.env,
): PurgeOpsStoreMode {
  const raw = (env[PURGE_OPS_STORE_ENV] || '').trim().toLowerCase();
  if (raw === 'off' || raw === 'none' || raw === 'disabled') return 'off';

  const creds = resolveUpstashCredentials(env);
  if (!creds) {
    if (raw === 'shared' || raw === 'redis' || raw === 'upstash') return 'misconfigured';
    return 'memory';
  }
  if (!isValidUpstashRestUrl(creds.url)) return 'misconfigured';
  return 'shared';
}

/**
 * المسار الحقيقي لا يقبل ذاكرة نسخة واحدة في إنتاج متعدد النسخ: عند تفعيل
 * العلم في `NODE_ENV=production` يجب أن يكون الاستهلاك مشتركًا وذرّيًا. الذاكرة
 * مسموحة فقط للاختبارات والتطوير المحلي، حيث لا توجد دعوى ذرية عبر النسخ.
 */
export function isPurgeOpsRuntimeStoreReady(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const mode = resolvePurgeOpsStoreMode(env);
  if (mode === 'shared') return true;
  return mode === 'memory' && env.NODE_ENV !== 'production';
}

/** سجل الذاكرة — للاختبارات والتطوير المحلي فقط، ولا يُستخدم مع `shared`. */
const memoryConsumed = new Map<string, number>();
const MEMORY_MAX = 10_000;

/** للاختبارات فقط — لا يصل إليه أي مسار HTTP. */
export function resetPurgeOpsMemoryStore(): void {
  memoryConsumed.clear();
}

function consumeInMemory(binding: string, exp: number, now: number): boolean {
  for (const [k, e] of memoryConsumed) {
    if (e <= now) memoryConsumed.delete(k);
  }
  if (memoryConsumed.has(binding)) return false;
  // سقف صريح: عند الامتلاء يُرفض الاستهلاك ولا يُطرد سجل حي — الطرد يأذن بالإعادة.
  if (memoryConsumed.size >= MEMORY_MAX) return false;
  memoryConsumed.set(binding, exp);
  return true;
}

export type ConsumeResult =
  | { ok: true; store: 'shared' | 'memory' }
  | { ok: false; reason: 'already-used' | 'store-off' | 'no-shared-store' | 'store-error' };

/**
 * يستهلك مفتاح الربط مرة واحدة. الذرية عبر `SET NX PX` في الوضع المشترك —
 * ولا يوجد «اقرأ ثم اكتب» بين نسختين. أي فشل = منع، لا تنفيذ.
 *
 * `store` قابل للحقن في الاختبارات فقط (نفس شكل عميل Upstash لـ`set`).
 */
export async function consumePurgeApprovalOnce(
  binding: string,
  ttlMs: number,
  env: Record<string, string | undefined> = process.env,
  store?: { set: (key: string, value: string, opts: { nx: true; px: number }) => Promise<unknown> } | null,
): Promise<ConsumeResult> {
  const mode = resolvePurgeOpsStoreMode(env);
  const ttl = Math.max(1000, Math.ceil(ttlMs));
  const exp = Date.now() + ttl;

  if (mode === 'off') return { ok: false, reason: 'store-off' };
  if (mode === 'misconfigured') return { ok: false, reason: 'no-shared-store' };

  if (mode === 'memory') {
    return consumeInMemory(binding, exp, Date.now())
      ? { ok: true, store: 'memory' }
      : { ok: false, reason: 'already-used' };
  }

  try {
    // العميل يُبنى من نفس البيئة التي حُسم بها الوضع.
    const redis = store !== undefined ? store : getRedis(env);
    if (!redis) return { ok: false, reason: 'no-shared-store' };
    const res = await redis.set(`${PURGE_OPS_CONSUMED_KEY_PREFIX}${binding}`, String(Date.now()), {
      nx: true,
      px: ttl,
    });
    return res === 'OK' ? { ok: true, store: 'shared' } : { ok: false, reason: 'already-used' };
  } catch {
    return { ok: false, reason: 'store-error' };
  }
}

// ---------------------------------------------------------------------------
// التحقق بعد التنفيذ — لا نجاح بلا دليل
// ---------------------------------------------------------------------------

export const PURGE_CONTENT_TABLES = [
  'agent_sessions',
  'agent_messages',
  'workspace_files',
  'user_connectors',
  'session_op_idempotency',
  'response_cache',
  'offline_agent_queue',
  'drive_file_index',
] as const;

export const RETAINED_ACCOUNT_TABLES = [
  'account_entitlements',
  'workspace_quotas',
  'workspace_quota_reservations',
] as const;

export type PurgeCoverageStatus = 'covered' | 'not_present' | 'missing';

export interface PurgeCoverageEntry {
  table: string;
  status: PurgeCoverageStatus;
  rows: number;
  required: boolean;
  policy?: 'retained_account_data' | 'retained_tombstone';
}

export interface PurgeCoverage {
  version: 1;
  complete: boolean;
  content: PurgeCoverageEntry[];
  retained_account_data: PurgeCoverageEntry[];
  metadata: PurgeCoverageEntry[];
  missing: string[];
  optional_missing: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? value as string[]
    : null;
}

function sameTableSet(entries: PurgeCoverageEntry[], expected: readonly string[]): boolean {
  const actual = entries.map((entry) => entry.table).sort();
  return JSON.stringify(actual) === JSON.stringify([...expected].sort());
}

function normalizeCoverageEntries(
  value: unknown,
  expectedTables: readonly string[],
  policy?: PurgeCoverageEntry['policy'],
): PurgeCoverageEntry[] | null {
  if (!Array.isArray(value) || value.length !== expectedTables.length) return null;
  const entries: PurgeCoverageEntry[] = [];
  for (const item of value) {
    const raw = asRecord(item);
    if (!raw || typeof raw.table !== 'string' || typeof raw.required !== 'boolean') return null;
    if (typeof raw.rows !== 'number' || !Number.isInteger(raw.rows) || raw.rows < 0) return null;
    if (raw.status !== 'covered' && raw.status !== 'not_present' && raw.status !== 'missing') return null;
    if (policy !== undefined && raw.policy !== policy) return null;
    if (raw.status === 'not_present' && raw.required !== false) return null;
    if (raw.status === 'missing' && raw.required !== true) return null;
    entries.push({
      table: raw.table,
      status: raw.status,
      rows: raw.rows,
      required: raw.required,
      ...(raw.policy === undefined ? {} : { policy: raw.policy as PurgeCoverageEntry['policy'] }),
    });
  }
  return sameTableSet(entries, expectedTables) ? entries : null;
}

/**
 * Validate the complete inventory contract, not merely the presence of a
 * `complete` boolean.  A missing/old coverage object is invalid and therefore
 * fail-closed at the route.  Optional vector tables may be `not_present` only
 * when pgvector is absent; the SQL producer marks those entries required=false.
 */
export function normalizePurgeCoverage(value: unknown): PurgeCoverage | null {
  const raw = asRecord(value);
  if (!raw || raw.version !== 1 || typeof raw.complete !== 'boolean') return null;
  const content = normalizeCoverageEntries(raw.content, PURGE_CONTENT_TABLES);
  const retained = normalizeCoverageEntries(
    raw.retained_account_data,
    RETAINED_ACCOUNT_TABLES,
    'retained_account_data',
  );
  const metadata = normalizeCoverageEntries(raw.metadata, ['purge_tombstones'], 'retained_tombstone');
  const missing = stringArray(raw.missing);
  const optionalMissing = stringArray(raw.optional_missing);
  if (!content || !retained || !metadata || !missing || !optionalMissing) return null;

  if (raw.complete) {
    if (missing.length > 0) return null;
    if (content.some((entry) => entry.status === 'missing'
      || (entry.required && entry.status !== 'covered'))) return null;
    if (retained.some((entry) => entry.status !== 'covered')) return null;
    if (metadata.some((entry) => entry.status !== 'covered')) return null;
  }

  return {
    version: 1,
    complete: raw.complete,
    content,
    retained_account_data: retained,
    metadata,
    missing,
    optional_missing: optionalMissing,
  };
}

export type PostExecuteVerdict = 'verified' | 'partial' | 'coverage-incomplete';

/**
 * A zero target count is sufficient only when the inventory coverage is
 * complete.  The default keeps the original helper call source-compatible;
 * the route always passes the coverage flag explicitly.
 */
export function evaluatePostExecute(
  remainingTargets: number,
  coverageComplete = true,
): PostExecuteVerdict {
  if (!coverageComplete) return 'coverage-incomplete';
  return remainingTargets <= 0 ? 'verified' : 'partial';
}
