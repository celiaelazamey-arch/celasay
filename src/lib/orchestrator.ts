import { COUNCIL_SEATS, type CouncilSeatId } from '@/lib/council';

/**
 * منسّق الوكلاء (الموجة 4 — طبقة Agentic AI): تحويل «المجلس الاستشاري» إلى
 * عقود تفويض تشغيلية، و«دورة الحياة الظلية» إلى ربط مُثبت بملف المهمة الفعلي
 * لهذا التشغيل، وتقييم تقدّم حتمي داخل الحلقة مع إعادة تخطيط واحدة كحدٍّ
 * أقصى ثم تصعيد صريح للإنسان.
 *
 * - **الأدوار التشغيلية من مقاعد قائمة** لا شخصيات جديدة: المعماري مخطّط
 *   (بنية/خطة)، المصمم منفّذ (ما يراه المستخدم ويضغطه)، المدقق محقّق — يستطيع
 *   الحظر وحده في المجلس، وهنا يبقى صاحب الاعتراض الحاسم في العقد.
 * - **التفويض عقد بيانات:** هدف + «متى يُنجَز» لكل دور. لا تنفيذ هنا —
 *   التنفيذ يبقى في حلقة الوكيل الواحدة بأدواتها وبواباتها القائمة.
 * - **التقدّم حتمي من آثار الخطوات:** فشلان متتاليان = جمود. إعادة التخطيط
 *   مرة واحدة ضمن سقفي الحلقة نفسيهما؛ الجمود بعدها = `loop-stalled`
 *   وإجابة بما جُمع (تصعيد للإنسان) — لا إعادة محاولة بلا نهاية.
 *
 * العلم `FF_ORCHESTRATOR=on` يفعّل كل ذلك في الحلقة؛ غيابه = المجلس الاستشاري
 * ودورة الحياة الظلية كما هما اليوم حرفيًا.
 *
 * **حدٌّ معلن:** آلة حالة دورة الحياة بلا حالة `RUNNING` بتصميم موثّق في
 * `taskLifecycle.ts` («no RUNNING state… grants no execution permission»).
 * هذه الموجة لا تخترعها؛ «الخروج من الظل» هنا هو ربط مُثبت البصمة بين ملف
 * المهمة ودورة الحياة — سلامة ربط داخل التشغيل، لا سلطة تنفيذ ولا إثبات
 * مصدر خارجي.
 */

export const ORCHESTRATOR_FLAG_ENV = 'FF_ORCHESTRATOR';
/** مفعّل فقط بالقيمة الحرفية `on` — مطفأ افتراضيًا (نفس نمط أعلام FF_). */
export function isOrchestratorEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.FF_ORCHESTRATOR || '').trim().toLowerCase() === 'on';
}

export type OperationalRole = 'planner' | 'executor' | 'verifier';

/** خريطة المقعد التشغيلي — حتمية ومعلنة، مشتقة من طبيعة كل مقعد القائمة. */
export const SEAT_OPERATIONAL_ROLES: Readonly<Record<CouncilSeatId, OperationalRole>> = {
  architect: 'planner',
  auditor: 'verifier',
  designer: 'executor',
};

const DONE_WHEN: Readonly<Record<OperationalRole, string>> = {
  planner:
    'a step plan over the loop READ_ONLY tools within LOOP_MAX_STEPS and LOOP_BUDGET_MS',
  executor:
    'workspace-visible output produced through the final files envelope, or an explicit no-change report',
  verifier:
    'objections classified blocking/condition/note, or an explicit pass with zero blocking objections',
};

export interface DelegatedTask {
  taskId: string;
  seatId: CouncilSeatId;
  role: OperationalRole;
  objective: string;
  doneWhen: string;
  canBlock: boolean;
}

/**
 * يفوّض هدفًا واحدًا على المقاعد الثلاثة بأدوار تشغيلية. حتمي: نفس الهدف
 * يعطي نفس العقود بالترتيب نفسه (ترتيب عرض المقاعد القائم).
 */
export function delegateCouncilTasks(objective: string): DelegatedTask[] {
  const text = (objective ?? '').trim().slice(0, 240) || 'unspecified objective';
  return [...COUNCIL_SEATS]
    .sort((a, b) => a.order - b.order)
    .map((seat) => {
      const role = SEAT_OPERATIONAL_ROLES[seat.id];
      return {
        taskId: `delegate-${seat.id}`,
        seatId: seat.id,
        role,
        objective: text,
        doneWhen: DONE_WHEN[role],
        canBlock: seat.canBlock,
      };
    });
}

export interface LoopAttemptOutcome {
  ok: boolean;
}

export type ProgressStatus = 'progressing' | 'stalled' | 'exhausted';

export interface LoopProgressReport {
  status: ProgressStatus;
  successfulAttempts: number;
  failedAttempts: number;
  /** عدد المحاولات الفاشلة المتتالية في الذيل — مقياس الجمود الوحيد. */
  consecutiveFailures: number;
  executedSteps: number;
  maxSteps: number;
}

/** فشلان متتاليان = جمود (أقل من ذلك يعنيه مسار التصحيح القائم أصلًا). */
export const ORCHESTRATOR_STALL_FAILURES = 2;

export function evaluateLoopProgress(input: {
  attempts: readonly LoopAttemptOutcome[];
  executedSteps: number;
  maxSteps: number;
}): LoopProgressReport {
  let consecutiveFailures = 0;
  for (let i = input.attempts.length - 1; i >= 0; i -= 1) {
    if (input.attempts[i].ok) break;
    consecutiveFailures += 1;
  }
  const successfulAttempts = input.attempts.filter((a) => a.ok).length;
  const exhausted = input.executedSteps >= input.maxSteps;
  const stalled = consecutiveFailures >= ORCHESTRATOR_STALL_FAILURES;
  return {
    status: exhausted ? 'exhausted' : stalled ? 'stalled' : 'progressing',
    successfulAttempts,
    failedAttempts: input.attempts.length - successfulAttempts,
    consecutiveFailures,
    executedSteps: input.executedSteps,
    maxSteps: input.maxSteps,
  };
}

export type OrchestrationAction = 'continue' | 'replan-once' | 'escalate-human';

/**
 * قرار المنسّق الوحيد: جمودٌ لم يُعاد تخطيطه بعد ⟵ إعادة تخطيط واحدة؛
 * جمودٌ بعدها ⟵ تصعيد للإنسان (`loop-stalled`). غير الجمود ⟵ متابعة عادية.
 */
export function decideOrchestrationAction(
  progress: LoopProgressReport,
  replansUsed: number
): OrchestrationAction {
  if (progress.status !== 'stalled') return 'continue';
  return replansUsed >= 1 ? 'escalate-human' : 'replan-once';
}
