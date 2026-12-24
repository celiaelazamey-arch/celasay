/**
 * تحقق الخطة و**الصلاحيات** قبل التنفيذ — لا بعده.
 *
 * **الفجوة التي يسدّها:** `validateToolArgs` يفحص أداة واحدة لحظة استدعائها.
 * لا شيء يفحص **الخطة ككل**: خطوة تعتمد على خطوة لم تُعتمد بعد، أداة غير موجودة،
 * أو عملية كتابة تُنفَّذ بلا موافقة. كلها أخطاء تُكتشف اليوم **بعد** الاستدعاء:
 * أي بعد أن تُصرف الحصة أو يُكتب الصفّ.
 *
 * **قراران معماريان:**
 * 1. **الفحص ساكن:** لا يُنفّذ شيئًا، لا شبكة ولا وقت. لذلك يمكن تشغيله في كل
 *    خطوة حلقة بلا كلفة، ويمكن اختباره بلا نموذج.
 * 2. **وضع الظل افتراضيًا:** `shouldBlock` يعيد `false` ما لم يُفعّل الحظر صراحة.
 *    الفرق بين «مبني» و«مفعّل» يجب أن يكون مرئيًا لا مستترًا؛ التحقق الذي يحظر
 *    بلا قرار مالك يغيّر عقد المنتج في صمت.
 *
 * **الحدّ:** هذا تحقق **تركيبي** (وجود + ترتيب + صلاحية). لا يثبت أن الأداة ستعمل
 * (الشبكة قد تفشل) ولا أن الخطة **صحيحة منطقيًا** لهدف المستخدم — تحقق الشكل لا
 * تحقق المعنى.
 */

export type PermissionLevel = 'READ_ONLY' | 'WRITE_SAFE' | 'MUTATION_CRITICAL';

/**
 * أثر الأداة الفعلي (المرحلة 1 من خطة §10، 2026-12-23): ماذا يلمس الاستدعاء؟
 * `read` محلي بلا مؤثرات، `write-workspace` تعديل داخل مساحة العمل،
 * `external` يصل إلى خدمة/نظام خارجي. تصنيف وصفي للعقد والخطة والواجهة —
 * لا يغيّر الصلاحية القائمة (`permission`) ولا سلوك أي أداة حالية.
 */
export type ToolEffect = 'read' | 'write-workspace' | 'external';

export interface ToolContract {
  name: string;
  permission: PermissionLevel;
  requiredParams: string[];
  /**
   * تصنيف الأثر — **اختياري للتوافق الخلفي**: عقد قديم بلا هذا الحقل يُقرأ
   * كسابق عهده (لا موافقة إضافية). أدوات الحلقة الحالية تحمل قيمته مشتقة
   * من مواصفاتها في `LOOP_TOOLS` لا مكتوبة هنا بيد.
   */
  effect?: ToolEffect;
  /**
   * هل يحتاج استدعاء هذه الأداة موافقة مسجلة قبل التنفيذ؟ اختياري:
   * غيابه (أو `false`) = لا موافقة إضافية فوق قاعدة `MUTATION_CRITICAL`.
   * لا أداة حالية تضبطه `true` — تفعيله لأداة مستقبلية قرار عقد صريح.
   */
  requiresApproval?: boolean;
  /** هل يمكن التراجع عن أثر الاستدعاء؟ `true` افتراضيًا للأدوات الحالية. */
  reversible?: boolean;
}

/**
 * هل يحتاج عقدٌ موافقةَ مسجلة قبل تنفيذ خطوته؟ قاعدة واحدة مرئية:
 * تحوّل حرج (`MUTATION_CRITICAL`) **أو** علم موافقة صريح في العقد.
 * العقود القديمة بلا `requiresApproval` تُقرأ `false` — السلوك السابق محفوظ.
 */
export function contractRequiresApproval(contract: ToolContract): boolean {
  return contract.permission === 'MUTATION_CRITICAL' || contract.requiresApproval === true;
}

// ---------------------------------------------------------------------------
// المرحلة 2 (§10): ربط الاعتماد بنسخة محددة من الخطة.
//
// بطاقة الخطة (واجهة) تعرض خطوات قبل التنفيذ؛ والاعتماد الذي يمنحه المستخدم
// يرتبط ببصمة تلك النسخة بالحرف. أي تعديل — أداة أو معاملات أو تبعيات —
// يغيّر البصمة فيلغي الاعتماد ويفرض موافقة جديدة. البصمة حتمية (cyrb53 على
// JSON قانوني بترتيب مفاتيح ثابت): نفس الخطة ⟵ نفس البصمة، بلا وقت ولا عشوائية.
// ---------------------------------------------------------------------------

function stableJsonValue(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableJsonValue).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJsonValue(rec[k])}`)
    .join(',')}}`;
}

function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** اعتماد مستخدم مرتبط بنسخة خطة محددة ببصمتها — لا اعتماد عام مفتوح. */
export interface PlanApproval {
  fingerprint: string;
}

/**
 * بصمة نسخة خطة: تشمل معرف الخطوة والأداة والمعاملات والتبعيات (مرتبة —
 * ترتيب سرد التبعيات لا يغيّر المعنى فلا يغيّر البصمة)، وترتيب الخطوات كما هو.
 */
export function planFingerprint(steps: PlanStep[]): string {
  const canonical = steps.map((step) => ({
    stepId: step.stepId,
    toolName: step.toolName,
    params: step.params ?? {},
    dependsOn: [...(step.dependsOn ?? [])].sort(),
  }));
  return cyrb53(stableJsonValue(canonical)).toString(16).padStart(14, '0');
}

/** يمنح اعتمادًا مرتبطًا ببصمة نسخة الخطة الحالية كما عُرضت على المستخدم. */
export function approvePlan(steps: PlanStep[]): PlanApproval {
  return { fingerprint: planFingerprint(steps) };
}

/** هل ما يزال الاعتماد مطابقًا لهذه النسخة؟ أي تعديل ⟵ `false` فورًا. */
export function approvalMatchesPlan(
  approval: PlanApproval | undefined,
  steps: PlanStep[]
): boolean {
  return approval !== undefined && approval.fingerprint === planFingerprint(steps);
}

export interface PlanStep {
  stepId: string;
  toolName: string;
  params: Record<string, unknown>;
  /** خطوات يجب أن تسبقه. المرجع إلى خطوة لاحقة = خطأ ترتيب. */
  dependsOn: string[];
}

/**
 * G3 — حارس شكل وقت-تشغيل لخطوة خطة قادمة من الشبكة. صارم بالمعنى نفسه الذي
 * يطبقه `readApprovedSteps` في `api/agent/route.ts` على الاتجاه المعاكس:
 * أي عنصر مشوّه يُسقط الخطة كلها (لا ترميم جزئي لخطة غير موثقة).
 * عضوية الأداة (`toolName` ∈ LOOP_TOOLS) تبقى مسؤولية الخادم وحده؛ هذا
 * الحارس شكلي: معرف غير فارغ (≤64 حرفًا كحدّ الخادم)، أداة غير فارغة،
 * معاملات كائن (أو غائبة ⟵ `{}`)، وتبعيات مصفوفة (أو غائبة ⟵ `[]`).
 */
export function isPlanStep(value: unknown): value is PlanStep {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  const paramsOk =
    rec.params === undefined ||
    (typeof rec.params === 'object' && rec.params !== null && !Array.isArray(rec.params));
  const dependsOk = rec.dependsOn === undefined || Array.isArray(rec.dependsOn);
  return (
    typeof rec.stepId === 'string' &&
    rec.stepId.length > 0 &&
    rec.stepId.length <= 64 &&
    typeof rec.toolName === 'string' &&
    rec.toolName.length > 0 &&
    paramsOk &&
    dependsOk
  );
}

/**
 * يُعقّم مصفوفة خطوات خام قادمة من شبكة (رد اقتراح الخطة) إلى `PlanStep[]`
 * موثوقة الشكل، أو `null` إن فسد أي عنصر أو لم تكن مصفوفة أصلًا.
 * مصفوفة فارغة صالحة ⟵ `[]` (المتصل يميّز «لا خطة» بنفسه). مدخلات
 * `dependsOn` غير النصية تُصفَّى وتُقصّ كما في الخادم (≤8، ≤64 حرفًا).
 */
export function sanitizePlanSteps(raw: unknown): PlanStep[] | null {
  if (!Array.isArray(raw)) return null;
  const steps: PlanStep[] = [];
  for (const item of raw) {
    if (!isPlanStep(item)) return null;
    steps.push({
      stepId: item.stepId,
      toolName: item.toolName,
      params: item.params ?? {},
      dependsOn: Array.isArray(item.dependsOn)
        ? item.dependsOn
            .filter((d): d is string => typeof d === 'string')
            .map((d) => d.slice(0, 64))
            .slice(0, 8)
        : [],
    });
  }
  return steps;
}

export type PlanProblemCode =
  | 'DAG_ORDER_ERROR'
  | 'UNKNOWN_TOOL'
  | 'SCHEMA_MISMATCH'
  | 'APPROVAL_REQUIRED'
  | 'DUPLICATE_STEP_ID';

export interface PlanProblem {
  code: PlanProblemCode;
  stepId: string;
  detail: string;
}

export interface VerificationResult {
  valid: boolean;
  /** يحتاج المستخدم موافقة قبل التنفيذ؟ (وجود تحوّل حرج غير مُعتمد) */
  requiresUserApproval: boolean;
  problems: PlanProblem[];
  /** أسباب مقروءة — نفس رموز `problems` بصياغة سطر لكل سبب. */
  blockedReasons: string[];
  /** الخطوات التي مرّت كل الفحوص (فارغة إن كان أي مشكلة). */
  verifiedSteps: PlanStep[];
}

/**
 * يفحص خطة DAG ساكنًا مقابل سجل عقود.
 *
 * الترتيب مهم: نمرّ على الخطوات بترتيب المصفوفة ونعتبر «المعتمد» ما سبق فقط.
 * خطوة تشير إلى خطوة تالية تُرصد، لأن التنفيذ المتسلسل الحقيقي لن يجدها بعد.
 */
export function verifyPlan(
  steps: PlanStep[],
  contracts: ToolContract[],
  grantedApprovals: Set<string> = new Set()
): VerificationResult {
  const problems: PlanProblem[] = [];
  const completed = new Set<string>();
  const seenIds = new Set<string>();
  let requiresUserApproval = false;

  const registry = new Map(contracts.map((c) => [c.name, c]));

  for (const step of steps) {
    if (!step || typeof step.stepId !== 'string' || !step.stepId) {
      problems.push({ code: 'DAG_ORDER_ERROR', stepId: '?', detail: 'step has no stepId' });
      continue;
    }
    if (seenIds.has(step.stepId)) {
      problems.push({
        code: 'DUPLICATE_STEP_ID',
        stepId: step.stepId,
        detail: `stepId "${step.stepId}" appears twice`,
      });
      continue;
    }
    seenIds.add(step.stepId);

    for (const dep of Array.isArray(step.dependsOn) ? step.dependsOn : []) {
      if (!completed.has(dep)) {
        problems.push({
          code: 'DAG_ORDER_ERROR',
          stepId: step.stepId,
          detail: `depends on "${dep}" which is later in the plan or missing`,
        });
      }
    }

    const contract = registry.get(step.toolName);
    if (!contract) {
      problems.push({
        code: 'UNKNOWN_TOOL',
        stepId: step.stepId,
        detail: `tool "${step.toolName}" is not in the registry`,
      });
      // الخطوة تُحسب معتمدة كي لا تتضاعف المشكلات على الخطوات التالية — الخطأ
      // الأصلي واحد، وتكراره سبع مرات يُغرق التقرير لا يُغني.
      completed.add(step.stepId);
      continue;
    }

    for (const param of contract.requiredParams) {
      const value = step.params?.[param];
      if (value === undefined || value === null) {
        problems.push({
          code: 'SCHEMA_MISMATCH',
          stepId: step.stepId,
          detail: `tool "${step.toolName}" is missing required param "${param}"`,
        });
      }
    }

    if (contractRequiresApproval(contract) && !grantedApprovals.has(step.stepId)) {
      requiresUserApproval = true;
      problems.push({
        code: 'APPROVAL_REQUIRED',
        stepId: step.stepId,
        detail:
          contract.permission === 'MUTATION_CRITICAL'
            ? `critical mutation "${step.toolName}" has no recorded approval`
            : `tool "${step.toolName}" requires approval before execution`,
      });
    }

    completed.add(step.stepId);
  }

  const valid = problems.length === 0;
  return {
    valid,
    requiresUserApproval,
    problems,
    blockedReasons: problems.map((p) => `[${p.code}] ${p.stepId}: ${p.detail}`),
    verifiedSteps: valid ? steps : [],
  };
}

/**
 * جسر الظل: يُستدعى من الحلقة فيسجّل ولا يمنع.
 *
 * `enforce` يُمرَّر `false` دائمًا من المحرك اليوم؛ إبقاؤه معاملًا صريحًا (لا
 * ثابتًا في الكود) يجعل تفعيله قرارًا مكتوبًا في موضعه، لا تغييرًا صامتًا.
 */
export function inspectPlanShadow(
  steps: PlanStep[],
  contracts: ToolContract[],
  options: { enforce?: boolean; approvals?: Set<string>; approval?: PlanApproval } = {}
): { result: VerificationResult; shouldBlock: boolean } {
  // اعتماد مرتبط بنسخة (المرحلة 2) يتجاوز مجموعة الموافقات الخام عند تمريره:
  // مطابق ⟵ كل الخطوات معتمدة؛ معدّل ⟵ لا شيء معتمد (الإلغاء بإعادة الاعتماد
  // على النسخة الجديدة فقط). غيابه يحفظ سلوك «الموافقات الصريحة» السابق.
  const grantedApprovals = options.approval
    ? approvalMatchesPlan(options.approval, steps)
      ? new Set(steps.map((step) => step.stepId))
      : new Set<string>()
    : (options.approvals ?? new Set());
  const result = verifyPlan(steps, contracts, grantedApprovals);
  const shouldBlock = options.enforce === true && !result.valid;
  return { result, shouldBlock };
}
