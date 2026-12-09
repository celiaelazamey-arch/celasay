import {
  validateIntentContract,
  type IntentContract,
} from '@/lib/intentContract';
import type { PlanStep } from '@/lib/planVerifier';

/**
 * Intent–Plan Alignment v1.
 *
 * Pure advisory evaluator: it consumes an already-built contract and the
 * existing planner's declared annotations. It never invokes a tool, mutates a
 * plan, grants permission, or blocks execution. Missing declarations remain
 * explicit findings; v1 does not guess semantic links from tool arguments.
 */

export const INTENT_ALIGNMENT_SCHEMA_VERSION = 1 as const;
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const MAX_LINKS = 50;
const JUSTIFICATION_MIN_CHARS = 8;

export type DeclaredScopeStatus = 'in' | 'out' | 'unknown';

export interface PlanIntentLink {
  /** Must equal the sealed contract hash copied into the planner context. */
  contractHash?: string;
  /** Explicit declaration that this step serves the contract goal. */
  goal: boolean;
  /** Alternative to a goal link; it must be non-trivial and explicit. */
  justification?: string;
  /** Planner declaration only; the evaluator does not infer scope. */
  scope: DeclaredScopeStatus;
  scopeRefs: string[];
  criterionRefs: string[];
  outputRefs: string[];
}

export interface IntentLinkedPlanStep extends PlanStep {
  intent?: PlanIntentLink;
}

export type IntentAlignmentIssueCode =
  | 'INVALID_CONTRACT'
  | 'AMBIGUOUS_GOAL'
  | 'CONFLICTING_REQUIREMENTS'
  | 'CONTRACT_HASH_MISSING'
  | 'CONTRACT_HASH_MISMATCH'
  | 'STEP_UNLINKED'
  | 'STEP_SCOPE_UNDECLARED'
  | 'OUT_OF_SCOPE_STEP'
  | 'UNKNOWN_SCOPE_REFERENCE'
  | 'UNKNOWN_CRITERION_REFERENCE'
  | 'CRITERION_UNLINKED'
  | 'CRITERION_VERIFICATION_MISSING'
  | 'UNKNOWN_OUTPUT_REFERENCE'
  | 'EXPECTED_OUTPUT_UNLINKED';

export interface IntentAlignmentIssue {
  code: IntentAlignmentIssueCode;
  /** Generated integration step id only; no goal, arguments, or free text. */
  stepId?: string;
}

export interface IntentPlanAlignmentReport {
  schemaVersion: typeof INTENT_ALIGNMENT_SCHEMA_VERSION;
  shadow: true;
  advisory: true;
  wouldBlock: false;
  verdict: 'ALIGNED' | 'REVIEW';
  contractHash: string;
  contractHashStable: boolean;
  issues: IntentAlignmentIssue[];
  coverage: {
    steps: { total: number; goalLinkedOrJustified: number; outOfScope: number };
    acceptanceCriteria: { total: number; linked: number; withVerification: number };
    expectedOutputs: { total: number; linked: number };
  };
}

function cleanText(value: unknown, max = 240): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cleanRefs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const refs: string[] = [];
  for (const item of value.slice(0, MAX_LINKS)) {
    const ref = cleanText(item, 100);
    if (ref && !refs.includes(ref)) refs.push(ref);
  }
  return refs;
}

/** Bounds planner-provided metadata before it reaches the pure evaluator. */
export function parsePlanIntentLink(value: unknown): PlanIntentLink | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const rawScope = source.scope;
  const scope: DeclaredScopeStatus =
    rawScope === 'in' || rawScope === 'out' ? rawScope : 'unknown';
  const contractHash = cleanText(source.contractHash, 64).toLowerCase();
  const justification = cleanText(source.justification);
  return {
    ...(contractHash ? { contractHash } : {}),
    goal: source.goal === true,
    ...(justification ? { justification } : {}),
    scope,
    scopeRefs: cleanRefs(source.scopeRefs),
    criterionRefs: cleanRefs(source.criterionRefs),
    outputRefs: cleanRefs(source.outputRefs),
  };
}

function addIssue(
  issues: IntentAlignmentIssue[],
  code: IntentAlignmentIssueCode,
  stepId?: string
): void {
  if (!issues.some((issue) => issue.code === code && issue.stepId === stepId)) {
    issues.push({ code, ...(stepId ? { stepId } : {}) });
  }
}

function mapContractIssues(contractIssues: string[], issues: IntentAlignmentIssue[]): void {
  if (contractIssues.includes('goal-ambiguous')) addIssue(issues, 'AMBIGUOUS_GOAL');
  if (contractIssues.includes('requirements-conflict')) {
    addIssue(issues, 'CONFLICTING_REQUIREMENTS');
  }
  if (
    contractIssues.some(
      (issue) => issue !== 'goal-ambiguous' && issue !== 'requirements-conflict'
    )
  ) {
    addIssue(issues, 'INVALID_CONTRACT');
  }
}

export function evaluateIntentPlanAlignment(
  contract: IntentContract,
  steps: IntentLinkedPlanStep[],
  options: { plannerContractHashes?: (string | null)[] } = {}
): IntentPlanAlignmentReport {
  const issues: IntentAlignmentIssue[] = [];
  const validation = validateIntentContract(contract);
  mapContractIssues(validation.issues, issues);

  // Runtime callers can bypass TypeScript. Keep malformed contracts advisory
  // rather than letting the evaluator throw and affect the surrounding loop.
  const source =
    contract && typeof contract === 'object'
      ? (contract as unknown as Record<string, unknown>)
      : {};
  const rawScope =
    source.scope && typeof source.scope === 'object'
      ? (source.scope as Record<string, unknown>)
      : {};
  const inScope = (Array.isArray(rawScope.inScope) ? rawScope.inScope : []) as IntentContract['scope']['inScope'];
  const outScope = (Array.isArray(rawScope.outOfScope) ? rawScope.outOfScope : []) as IntentContract['scope']['outOfScope'];
  const criteria = (Array.isArray(source.acceptanceCriteria)
    ? source.acceptanceCriteria
    : []) as IntentContract['acceptanceCriteria'];
  const outputs = (Array.isArray(source.expectedOutputs)
    ? source.expectedOutputs
    : []) as IntentContract['expectedOutputs'];
  const contractHash = typeof source.contractHash === 'string' ? source.contractHash : '';

  const idsOf = (items: unknown[]): Set<string> =>
    new Set(
      items
        .map((item) =>
          item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
            ? (item as { id: string }).id
            : ''
        )
        .filter(Boolean)
    );
  const inScopeIds = idsOf(inScope);
  const outScopeIds = idsOf(outScope);
  const criterionIds = idsOf(criteria);
  const outputIds = idsOf(outputs);
  const linkedCriteria = new Set<string>();
  const linkedOutputs = new Set<string>();
  const safeSteps = Array.isArray(steps) ? steps : [];

  let goalLinkedOrJustified = 0;
  let outOfScope = 0;

  safeSteps.forEach((step, index) => {
    // Integration-generated IDs are preferred. The fallback is bounded and
    // deterministic, and no planner free text enters issue details.
    const rawStepId = step && typeof step.stepId === 'string' ? step.stepId : '';
    const stepId = /^step-\d+$/.test(rawStepId) ? rawStepId : `step-${index + 1}`;
    const link = parsePlanIntentLink(step?.intent);
    if (!link) {
      addIssue(issues, 'STEP_UNLINKED', stepId);
      addIssue(issues, 'STEP_SCOPE_UNDECLARED', stepId);
      return;
    }

    const justified = Boolean(
      link.justification && link.justification.trim().length >= JUSTIFICATION_MIN_CHARS
    );
    if (link.goal || justified) goalLinkedOrJustified += 1;
    else addIssue(issues, 'STEP_UNLINKED', stepId);

    if (link.scope === 'unknown') addIssue(issues, 'STEP_SCOPE_UNDECLARED', stepId);
    const linksOut = link.scopeRefs.some((ref) => outScopeIds.has(ref));
    if (link.scope === 'out' || linksOut) {
      outOfScope += 1;
      addIssue(issues, 'OUT_OF_SCOPE_STEP', stepId);
    }
    link.scopeRefs.forEach((ref) => {
      if (!inScopeIds.has(ref) && !outScopeIds.has(ref)) {
        addIssue(issues, 'UNKNOWN_SCOPE_REFERENCE', stepId);
      }
    });

    link.criterionRefs.forEach((ref) => {
      if (criterionIds.has(ref)) linkedCriteria.add(ref);
      else addIssue(issues, 'UNKNOWN_CRITERION_REFERENCE', stepId);
    });
    link.outputRefs.forEach((ref) => {
      if (outputIds.has(ref)) linkedOutputs.add(ref);
      else addIssue(issues, 'UNKNOWN_OUTPUT_REFERENCE', stepId);
    });
  });

  criteria.forEach((criterion) => {
    const id = criterion && typeof criterion.id === 'string' ? criterion.id : '';
    const verify = criterion && typeof criterion.verify === 'string' ? criterion.verify : '';
    if (verify.trim().length < 4) addIssue(issues, 'CRITERION_VERIFICATION_MISSING');
    if (!id || !linkedCriteria.has(id)) addIssue(issues, 'CRITERION_UNLINKED');
  });
  outputs.forEach((output) => {
    const id = output && typeof output.id === 'string' ? output.id : '';
    if (!id || !linkedOutputs.has(id)) addIssue(issues, 'EXPECTED_OUTPUT_UNLINKED');
  });

  const observed =
    options.plannerContractHashes ?? safeSteps.map((step) => step.intent?.contractHash ?? null);
  const contractHashStable =
    observed.length > 0 &&
    observed.every(
      (hash) => typeof hash === 'string' && HASH_PATTERN.test(hash) && hash === contractHash
    );
  if (observed.length === 0 || observed.some((hash) => !hash)) {
    addIssue(issues, 'CONTRACT_HASH_MISSING');
  }
  if (observed.some((hash) => typeof hash === 'string' && hash !== contractHash)) {
    addIssue(issues, 'CONTRACT_HASH_MISMATCH');
  }

  return {
    schemaVersion: INTENT_ALIGNMENT_SCHEMA_VERSION,
    shadow: true,
    advisory: true,
    wouldBlock: false,
    verdict: issues.length === 0 ? 'ALIGNED' : 'REVIEW',
    contractHash,
    contractHashStable,
    issues,
    coverage: {
      steps: { total: safeSteps.length, goalLinkedOrJustified, outOfScope },
      acceptanceCriteria: {
        total: criteria.length,
        linked: linkedCriteria.size,
        withVerification: criteria.filter(
          (criterion) =>
            Boolean(criterion && typeof criterion.verify === 'string' && criterion.verify.trim().length >= 4)
        ).length,
      },
      expectedOutputs: {
        total: outputs.length,
        linked: linkedOutputs.size,
      },
    },
  };
}
