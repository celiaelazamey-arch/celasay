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

export interface ToolContract {
  name: string;
  permission: PermissionLevel;
  requiredParams: string[];
}

export interface PlanStep {
  stepId: string;
  toolName: string;
  params: Record<string, unknown>;
  /** خطوات يجب أن تسبقه. المرجع إلى خطوة لاحقة = خطأ ترتيب. */
  dependsOn: string[];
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

    if (contract.permission === 'MUTATION_CRITICAL' && !grantedApprovals.has(step.stepId)) {
      requiresUserApproval = true;
      problems.push({
        code: 'APPROVAL_REQUIRED',
        stepId: step.stepId,
        detail: `critical mutation "${step.toolName}" has no recorded approval`,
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
  options: { enforce?: boolean; approvals?: Set<string> } = {}
): { result: VerificationResult; shouldBlock: boolean } {
  const result = verifyPlan(steps, contracts, options.approvals ?? new Set());
  const shouldBlock = options.enforce === true && !result.valid;
  return { result, shouldBlock };
}
