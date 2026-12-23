import type { PlanApproval, PlanStep } from '@/lib/planVerifier';

/**
 * المرحلة 3 (§10) — حالة مهمة موحدة قابلة للاستئناف.
 *
 * سجل اختياري صغير يعيش داخل حمولة الجلسة/الرسالة القائمة (`ChatSession`/
 * `ChatMessage`) ويُحفظ عبر معقّمات `storage.ts` حقلًا بحقل: العملاء الأقدم
 * يتجاهلونه، والجدد يقرؤونه أو يشتقونه من الأدلة عند غيابه. لا ترحيل (migration)
 * ولا مفاتيح محذوفة — التوافق الخلفي بالتصميم. طبقة `taskLifecycle` التدقيقية
 * القائمة (بلا RUNNING) تبقى سجل التدقيق؛ هذه الطبقة هي الحالة التشغيلية
 * الموحدة بخمس تسميات فقط، وتحمل خطوات الخطة المعلّقة نفسها لاستئناف بطاقة
 * الاعتماد بعد إعادة التحميل، ويربط الاعتمادُ بصمتها كما في المرحلة 2.
 * الطابور المؤجل (`offlineQueue`) يبقى محرك الاستئناف الفعلي دون أي تغيير.
 */

export const UNIFIED_TASK_STATUSES = [
  'running',
  'awaiting-approval',
  'partial',
  'failed',
  'done',
] as const;
export type UnifiedTaskStatus = (typeof UNIFIED_TASK_STATUSES)[number];

export type TaskApprovalState = 'pending' | 'approved' | 'stale' | 'cancelled';

export interface TaskStateRecord {
  status: UnifiedTaskStatus;
  /** هدف المهمة كما أرسله المستخدم (مقتطع عند `TASK_GOAL_MAX_CHARS`). */
  goal?: string;
  /** بصمة نسخة الخطة الحالية (المرحلة 2) — تتغير مع أي تعديل. */
  planFingerprint?: string;
  /** خطوات الخطة المعلّقة كما عُرضت — تُحمل لاستئناف البطاقة بعد التحميل. */
  planSteps?: PlanStep[];
  approvalState?: TaskApprovalState;
  /** بصمة الاعتماد الممنوح فعلًا (إن وُجد) — اختلافها عن الحالية ⟵ `stale`. */
  approvalFingerprint?: string;
  /** حكم التحقق الأخير إن وُجد (نصي محدود، بلا دلالة تنفيذية هنا). */
  verificationVerdict?: string;
  updatedAt: string;
}

const GOAL_MAX_CHARS = 10_000;
const FINGERPRINT_MAX_CHARS = 64;
const VERDICT_MAX_CHARS = 64;
const TIMESTAMP_MAX_CHARS = 40;
const PLAN_STEPS_MAX = 5;
const STEP_ID_MAX_CHARS = 64;
const TOOL_NAME_MAX_CHARS = 60;
const DEPENDS_ON_MAX = 8;
const PARAMS_JSON_MAX_CHARS = 2_000;

const APPROVAL_STATES: readonly TaskApprovalState[] = [
  'pending',
  'approved',
  'stale',
  'cancelled',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : undefined;
}

function sanitizePlanSteps(raw: unknown): PlanStep[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const steps: PlanStep[] = [];
  for (const item of raw.slice(0, PLAN_STEPS_MAX)) {
    if (!isRecord(item)) continue;
    const stepId = boundedString(item.stepId, STEP_ID_MAX_CHARS);
    const toolName = boundedString(item.toolName, TOOL_NAME_MAX_CHARS);
    if (!stepId || !toolName) continue;
    const params = isRecord(item.params) ? item.params : {};
    let paramsJson: string;
    try {
      paramsJson = JSON.stringify(params);
    } catch {
      continue;
    }
    if (paramsJson.length > PARAMS_JSON_MAX_CHARS) continue;
    const dependsOn = Array.isArray(item.dependsOn)
      ? item.dependsOn
          .filter((d): d is string => typeof d === 'string')
          .map((d) => d.slice(0, STEP_ID_MAX_CHARS))
          .slice(0, DEPENDS_ON_MAX)
      : [];
    steps.push({ stepId, toolName, params, dependsOn });
  }
  return steps.length > 0 ? steps : undefined;
}

/**
 * معقّم الحمولة المخزنة: أي حقل مشوّه يُسقط وحده، وحالة غير معروفة تُسقط
 * السجل كله (لا تخمين). غياب السجل (عملاء أقدم) ⟵ `undefined` سالم.
 */
export function sanitizeTaskState(raw: unknown): TaskStateRecord | undefined {
  if (!isRecord(raw)) return undefined;
  const status = raw.status;
  if (
    typeof status !== 'string' ||
    !(UNIFIED_TASK_STATUSES as readonly string[]).includes(status)
  ) {
    return undefined;
  }
  const record: TaskStateRecord = {
    status: status as UnifiedTaskStatus,
    updatedAt: boundedString(raw.updatedAt, TIMESTAMP_MAX_CHARS) ?? new Date().toISOString(),
  };
  const goal = boundedString(raw.goal, GOAL_MAX_CHARS);
  if (goal !== undefined) record.goal = goal;
  const planFingerprint = boundedString(raw.planFingerprint, FINGERPRINT_MAX_CHARS);
  if (planFingerprint !== undefined) record.planFingerprint = planFingerprint;
  const planSteps = sanitizePlanSteps(raw.planSteps);
  if (planSteps !== undefined) record.planSteps = planSteps;
  if (
    typeof raw.approvalState === 'string' &&
    (APPROVAL_STATES as readonly string[]).includes(raw.approvalState)
  ) {
    record.approvalState = raw.approvalState as TaskApprovalState;
  }
  const approvalFingerprint = boundedString(raw.approvalFingerprint, FINGERPRINT_MAX_CHARS);
  if (approvalFingerprint !== undefined) record.approvalFingerprint = approvalFingerprint;
  const verificationVerdict = boundedString(raw.verificationVerdict, VERDICT_MAX_CHARS);
  if (verificationVerdict !== undefined) record.verificationVerdict = verificationVerdict;
  return record;
}

/**
 * اشتقاق التسمية الموحدة من أدلة التurn نفسها — لا ادعاءات:
 * انتظار اعتماد ⟵ `awaiting-approval`؛ قيد التنفيذ ⟵ `running`؛ وإلا
 * بأخطاء أدوات: بعضها نجح ⟵ `partial`، ولا شيء نجح ⟵ `failed`؛ وبلا أخطاء
 * (بما فيه إلغاء مستخدم نظيف — تبقى علّته في `approvalState: 'cancelled'`)
 * ⟵ `done` إغلاقًا لا نجاحًا مُدّعى.
 */
export function deriveTaskStatus(input: {
  running?: boolean;
  awaitingApproval?: boolean;
  cancelled?: boolean;
  toolCalls?: readonly { status: string }[] | null;
}): UnifiedTaskStatus {
  if (input.awaitingApproval) return 'awaiting-approval';
  if (input.running) return 'running';
  const calls = input.toolCalls ?? [];
  const ok = calls.filter((c) => c.status === 'completed').length;
  const bad = calls.filter((c) => c.status === 'error').length;
  if (bad > 0) return ok > 0 ? 'partial' : 'failed';
  void input.cancelled;
  return 'done';
}

/** يبني سجلًا صالحًا دائمًا: يمر عبر المعقّم، وحده `status` مضمون البقاء. */
export function buildTaskStateRecord(
  input: Partial<TaskStateRecord> & { status: UnifiedTaskStatus }
): TaskStateRecord {
  return sanitizeTaskState(input) ?? { status: input.status, updatedAt: new Date().toISOString() };
}

/**
 * خطوات بطاقة معلّقة قابلة للاستئناف من جلسة مخزنة: فقط حالة
 * `awaiting-approval` بخطوات محفوظة تُعيد البطاقة؛ الاعتماد السابق يُستعاد
 * ببصمته الأصلية فيكشف أي تعديل لاحق بوصفه `stale` كما في المرحلة 2.
 */
export function pendingPlanFromTaskState(session: {
  id: string;
  taskState?: TaskStateRecord;
}): {
  sessionId: string;
  prompt: string;
  steps: PlanStep[];
  approval?: PlanApproval;
} | null {
  const record = session.taskState;
  if (!record || record.status !== 'awaiting-approval') return null;
  if (!record.planSteps || record.planSteps.length === 0) return null;
  return {
    sessionId: session.id,
    prompt: record.goal ?? '',
    steps: record.planSteps,
    approval:
      record.approvalState === 'approved' && record.approvalFingerprint
        ? { fingerprint: record.approvalFingerprint }
        : undefined,
  };
}
