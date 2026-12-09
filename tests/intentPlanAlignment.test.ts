import { describe, expect, it } from 'vitest';
import {
  compileShadowIntentContract,
  computeIntentContractHash,
  createIntentContract,
  type IntentContract,
  type IntentContractBody,
  type IntentContractDraft,
} from '@/lib/intentContract';
import {
  evaluateIntentPlanAlignment,
  parsePlanIntentLink,
  type IntentLinkedPlanStep,
} from '@/lib/intentPlanAlignment';

const DRAFT: IntentContractDraft = {
  goal: 'Build a bilingual status report without changing production data',
  scope: {
    inScope: [
      { id: 'scope-report', statement: 'Read inputs and prepare the bilingual report' },
    ],
    outOfScope: [
      { id: 'scope-production', statement: 'Mutate production data or permissions' },
    ],
  },
  acceptanceCriteria: [
    {
      id: 'criterion-ar',
      statement: 'The report includes a complete Arabic section',
      verify: 'Review the Arabic section against the source inputs',
    },
    {
      id: 'criterion-en',
      statement: 'The report includes a complete English section',
      verify: 'Review the English section against the source inputs',
    },
  ],
  constraints: ['Use the existing read-only planner tools'],
  forbidden: ['Mutate production data or permissions'],
  expectedOutputs: [
    { id: 'output-report', statement: 'One bilingual status report' },
  ],
  createdBy: 'owner-test',
};

const created = createIntentContract(DRAFT);
if (!created.normalized) throw new Error(created.issues.join(','));
const CONTRACT = created.normalized;

function planStep(
  id: string,
  contract: IntentContract = CONTRACT,
  over: Record<string, unknown> = {}
): IntentLinkedPlanStep {
  return {
    stepId: id,
    toolName: 'read_file',
    params: { path: 'status.md' },
    dependsOn: [],
    intent: parsePlanIntentLink({
      contractHash: contract.contractHash,
      goal: true,
      scope: 'in',
      scopeRefs: ['scope-report'],
      criterionRefs: ['criterion-ar', 'criterion-en'],
      outputRefs: ['output-report'],
      ...over,
    }),
  };
}

function reseal(body: IntentContractBody): IntentContract {
  return { ...body, contractHash: computeIntentContractHash(body) };
}

describe('evaluateIntentPlanAlignment — تقرير Intent–Plan في الظل', () => {
  it('خطة كاملة الروابط تمر ويثبت hash خلال التخطيط', () => {
    const report = evaluateIntentPlanAlignment(CONTRACT, [planStep('step-1')], {
      plannerContractHashes: [CONTRACT.contractHash, CONTRACT.contractHash],
    });
    expect(report.verdict).toBe('ALIGNED');
    expect(report.contractHashStable).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.coverage).toEqual({
      steps: { total: 1, goalLinkedOrJustified: 1, outOfScope: 0 },
      acceptanceCriteria: { total: 2, linked: 2, withVerification: 2 },
      expectedOutputs: { total: 1, linked: 1 },
    });
    expect(report.shadow).toBe(true);
    expect(report.advisory).toBe(true);
    expect(report.wouldBlock).toBe(false);
  });

  it('كل خطوة بلا رابط هدف أو تبرير صريح تُرصد', () => {
    const report = evaluateIntentPlanAlignment(
      CONTRACT,
      [planStep('step-1', CONTRACT, { goal: false, justification: '' })],
      { plannerContractHashes: [CONTRACT.contractHash] }
    );
    expect(report.issues).toContainEqual({ code: 'STEP_UNLINKED', stepId: 'step-1' });
    expect(report.wouldBlock).toBe(false);
  });

  it('تبرير صريح مقبول كبديل لرابط الهدف', () => {
    const report = evaluateIntentPlanAlignment(
      CONTRACT,
      [
        planStep('step-1', CONTRACT, {
          goal: false,
          justification: 'Required to read the only source document',
        }),
      ],
      { plannerContractHashes: [CONTRACT.contractHash] }
    );
    expect(report.issues.some((issue) => issue.code === 'STEP_UNLINKED')).toBe(false);
  });

  it('يرصد خطوة خارج النطاق ومرجع نطاق مجهول', () => {
    const report = evaluateIntentPlanAlignment(
      CONTRACT,
      [
        planStep('step-1', CONTRACT, {
          scope: 'out',
          scopeRefs: ['scope-production', 'scope-not-declared'],
        }),
      ],
      { plannerContractHashes: [CONTRACT.contractHash] }
    );
    expect(report.issues).toContainEqual({ code: 'OUT_OF_SCOPE_STEP', stepId: 'step-1' });
    expect(report.issues).toContainEqual({
      code: 'UNKNOWN_SCOPE_REFERENCE',
      stepId: 'step-1',
    });
    expect(report.coverage.steps.outOfScope).toBe(1);
  });

  it('يرصد شروط القبول والمخرجات غير المرتبطة أو المعرّفات المختلقة', () => {
    const report = evaluateIntentPlanAlignment(
      CONTRACT,
      [
        planStep('step-1', CONTRACT, {
          criterionRefs: ['criterion-missing'],
          outputRefs: ['output-missing'],
        }),
      ],
      { plannerContractHashes: [CONTRACT.contractHash] }
    );
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'UNKNOWN_CRITERION_REFERENCE',
        'CRITERION_UNLINKED',
        'UNKNOWN_OUTPUT_REFERENCE',
        'EXPECTED_OUTPUT_UNLINKED',
      ])
    );
  });

  it('تغيير hash أو حذفه أثناء التخطيط يُرصد ولا يحظر', () => {
    const wrong = 'f'.repeat(64) === CONTRACT.contractHash ? 'e'.repeat(64) : 'f'.repeat(64);
    const report = evaluateIntentPlanAlignment(CONTRACT, [planStep('step-1')], {
      plannerContractHashes: [CONTRACT.contractHash, wrong, null],
    });
    expect(report.contractHashStable).toBe(false);
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['CONTRACT_HASH_MISMATCH', 'CONTRACT_HASH_MISSING'])
    );
    expect(report.wouldBlock).toBe(false);
  });

  it.each([
    compileShadowIntentContract('Improve it somehow and return the result'),
    compileShadowIntentContract('حسّنه فقط بأي طريقة ثم أعد النتيجة'),
  ])('يرفع الغموض في العربية والإنجليزية إلى التقرير', (contract) => {
    const report = evaluateIntentPlanAlignment(contract, [
      {
        ...planStep('step-1', contract),
        intent: parsePlanIntentLink({
          contractHash: contract.contractHash,
          goal: true,
          scope: 'in',
          scopeRefs: ['scope-in-1'],
          criterionRefs: ['criterion-1'],
          outputRefs: ['output-1'],
        }),
      },
    ]);
    expect(report.issues.map((issue) => issue.code)).toContain('AMBIGUOUS_GOAL');
  });

  it.each([
    { constraints: ['Must use network access'], forbidden: ['Do not use network access'] },
    { constraints: ['يجب الوصول إلى الشبكة'], forbidden: ['عدم الوصول إلى الشبكة'] },
  ])('يرفع التعارض في العربية والإنجليزية إلى التقرير', ({ constraints, forbidden }) => {
    const body: Partial<IntentContract> = { ...CONTRACT };
    delete body.contractHash;
    const contract = reseal({ ...(body as IntentContractBody), constraints, forbidden });
    const report = evaluateIntentPlanAlignment(contract, [planStep('step-1', contract)], {
      plannerContractHashes: [contract.contractHash],
    });
    expect(report.issues.map((issue) => issue.code)).toContain('CONFLICTING_REQUIREMENTS');
  });
});
