/**
 * Execution Proof — حزمة إثبات تنفيذي ملزمة لكل مهمة مكتملة (الميزة 46،
 * «Proof-Carrying Execution» — طبقة خاملة صرفة).
 *
 * المشكلة التي يسدّها: «الوكيل قال إنه نجح» ليس دليلًا. حزمة الإثبات تلزم كل
 * مهمة بالإفصاح عن: الهدف الأصلي، خطة التنفيذ، الأدوات المستخدمة ونتائجها،
 * ولكل شرط قبول أدلته المرتبطة — فيراجعها مستخدم آخر دون أن يثق بكلمة الوكيل.
 *
 * ما يفعله هذا الملف:
 * 1. `ExecutionProof`: سجل المهمة — الهدف + خطوات الخطة + مراجع نتائج الأدوات
 *    + ربط كل شرط قبول بأدلته + المخاطر المتبقية + علم «نتيجة غير معلومة».
 * 2. `validateExecutionProof`: حكم **PASS / REVIEW / FAIL**:
 *    - `unknownOutcome: true` ⇒ FAIL أبدي — «لا أعرف» لا تُعتبر نجاحًا أبدًا.
 *    - شرط قبول بلا أي دليل ⇒ FAIL (غياب الخريطة يرفض المهمة، لا يؤجلها).
 *    - أي دليل يحوي سرًا محتملًا ⇒ FAIL (لا تنقية بل رفض).
 *    - كل الشروط مثبتة بالأدلة ولا مخاطر متبقية ⇒ PASS.
 *    - غير ذلك ⇒ REVIEW — يُعرض للمالك، لا يُمنع ولا يُمرَّر صامتًا.
 * 3. `explainProofVerdict`: نص حكم حتمي للسجل — بلا نموذج لغوي.
 *
 * الحدود: لا ينفّذ شيئًا، لا يقرأ العالم الخارجي، لا يخزّن، لا يرسل. صحة الحزمة
 * **تركيبي**: يربط الشروط بالأدلة المعلنة، لكنه لا يتأكد أن الأدلة المعلنة
 * صادقة — هذا اختصاص `verify_real` وCI وبوابة المالك. الطبقة خاملة: لا يستدعيها
 * أي مسار اليوم.
 */

import { SECRET_PATTERNS } from '@/lib/intentContract';

export type ProofCriterionStatus = 'pass' | 'fail' | 'not-verified';

export interface ProofAcceptanceLink {
  criterionId: string;
  /** مراجع ≤ 50 — ملف/أمر/نتيجة أداة/اختبار. */
  evidenceRefs: string[];
  status: ProofCriterionStatus;
}

export interface ExecutionProof {
  taskId: string;
  goal: string;
  planSteps: number;
  toolResultsRefs: string[];
  acceptanceLinks: ProofAcceptanceLink[];
  residualRisks: string[];
  /** «لا أعرف النتيجة» — علم الحياد الصريح. يُفشل المهمة أبديًا إن رُفع. */
  unknownOutcome: boolean;
}

export type ProofVerdict = 'PASS' | 'REVIEW' | 'FAIL';

export interface ExecutionProofValidation {
  ok: boolean;
  verdict: ProofVerdict;
  issues: string[];
}

const MAX_REFS = 50;
const TASK_ID_PATTERN = /^[A-Za-z0-9_.:-]{3,128}$/;

function hasSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text));
}

function scanRefs(refs: unknown, where: string): string[] {
  const issues: string[] = [];
  if (refs === undefined || refs === null) return issues;
  if (!Array.isArray(refs)) {
    issues.push(`${where}-refs-not-array`);
    return issues;
  }
  refs.forEach((ref, index) => {
    if (typeof ref !== 'string' || !ref.trim()) {
      issues.push(`${where}-ref-${index + 1}-empty`);
    } else if (hasSecret(ref)) {
      issues.push(`${where}-ref-${index + 1}-contains-secret`);
    }
  });
  return issues;
}

export function validateExecutionProof(proof: unknown): ExecutionProofValidation {
  const issues: string[] = [];

  if (typeof proof !== 'object' || proof === null) {
    return { ok: false, verdict: 'FAIL', issues: ['proof-not-an-object'] };
  }
  const source = proof as Partial<ExecutionProof>;

  const taskId = typeof source.taskId === 'string' ? source.taskId.trim() : '';
  if (!TASK_ID_PATTERN.test(taskId)) issues.push('task-id-malformed');

  const goal = typeof source.goal === 'string' ? source.goal.trim() : '';
  if (goal.length < 8) issues.push('goal-too-short');
  if (hasSecret(goal)) issues.push('goal-contains-secret');

  const planSteps = source.planSteps;
  if (typeof planSteps !== 'number' || !Number.isInteger(planSteps) || planSteps < 1) {
    issues.push('plan-steps-must-be-positive-integer');
  }

  // «لا أعرف» علم صريح: يرفض الحزمة مهما كانت بقية الحقول جيدة.
  if (source.unknownOutcome === true) {
    issues.push('unknown-outcome');
  }

  const toolRefIssues = scanRefs(source.toolResultsRefs, 'tool-results');
  issues.push(...toolRefIssues);
  if (Array.isArray(source.toolResultsRefs) && source.toolResultsRefs.length > MAX_REFS) {
    issues.push('tool-results-too-many');
  }

  const links = Array.isArray(source.acceptanceLinks) ? source.acceptanceLinks : null;
  if (links === null) {
    issues.push('acceptance-links-required');
  } else if (links.length === 0) {
    issues.push('acceptance-links-empty');
  } else {
    links.forEach((link, index) => {
      const criterionId =
        typeof (link as ProofAcceptanceLink)?.criterionId === 'string'
          ? (link as ProofAcceptanceLink).criterionId.trim()
          : '';
      if (!criterionId) issues.push(`criterion-${index + 1}-id-missing`);
      if (hasSecret(criterionId)) issues.push(`criterion-${index + 1}-id-contains-secret`);
      const refs = (link as ProofAcceptanceLink)?.evidenceRefs;
      if (!Array.isArray(refs) || refs.length === 0) {
        issues.push(`criterion-${index + 1}-evidence-missing`);
      } else {
        issues.push(...scanRefs(refs, `criterion-${index + 1}`));
        if (refs.length > MAX_REFS) issues.push(`criterion-${index + 1}-too-many-refs`);
      }
      const status = (link as ProofAcceptanceLink)?.status;
      if (status !== 'pass' && status !== 'fail' && status !== 'not-verified') {
        issues.push(`criterion-${index + 1}-status-invalid`);
      }
    });
  }

  const risks = source.residualRisks;
  if (risks !== undefined) {
    if (!Array.isArray(risks)) {
      issues.push('residual-risks-not-array');
    } else {
      risks.forEach((risk, index) => {
        if (typeof risk !== 'string' || !risk.trim()) {
          issues.push(`residual-risk-${index + 1}-empty`);
        } else if (hasSecret(risk)) issues.push(`residual-risk-${index + 1}-contains-secret`);
      });
    }
  }

  // الحكم: ليس aggregation متساهل — الرفض القاسي أولًا.
  if (
    issues.includes('unknown-outcome') ||
    issues.includes('task-id-malformed') ||
    issues.some((issue) => issue.includes('contains-secret') || issue.includes('evidence-missing'))
  ) {
    return { ok: false, verdict: 'FAIL', issues };
  }
  if (issues.length > 0) {
    return { ok: false, verdict: 'REVIEW', issues };
  }

  const allPass = (links ?? []).every((link) => (link as ProofAcceptanceLink).status === 'pass');
  const hasResidualRisks = (source.residualRisks?.length ?? 0) > 0;

  if (allPass && !hasResidualRisks) {
    return { ok: true, verdict: 'PASS', issues: [] };
  }
  return { ok: true, verdict: 'REVIEW', issues: [] };
}

/** نص حكم حتمي — للسجل والتدقيق، لا نموذجًا لغويًا. */
export function explainProofVerdict(validation: ExecutionProofValidation): string {
  const { verdict, issues } = validation;
  if (verdict === 'PASS') {
    return 'PASS — كل شرط قبول مرتبط بأدلة ولا مخاطر متبقية؛ تُعتمد المهمة.';
  }
  if (verdict === 'FAIL') {
    return `FAIL — شروط رفض قاسية: ${issues.join('، ')}`;
  }
  return `REVIEW — لا PASS ولا FAIL: ${issues.length ? issues.join('، ') : 'تحتاج مراجعة مالك (مخاطر متبقية أو حالة غير مثبتة)'}`;
}
