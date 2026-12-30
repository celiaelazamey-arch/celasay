import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  EXECUTION_REASON_CODES,
  isExecutionReasonCode,
  isExecutionStatus,
  isProofVerdict,
  validateExecutionContract,
  type ExecutionReasonCode,
  type ExecutionStatus,
  type ProofVerdict,
} from '@/lib/executionProof';

const STATUSES: ExecutionStatus[] = ['completed', 'failed', 'interrupted', 'blocked', 'unknown'];
const VERDICTS: ProofVerdict[] = ['PASS', 'REVIEW', 'INCOMPLETE', 'FAIL'];
const contract = (
  executionStatus: unknown,
  proofVerdict: unknown,
  reasonCode?: unknown,
  prototype: object | null = Object.prototype
) => {
  const value = Object.create(prototype) as Record<string, unknown>;
  value.schemaVersion = 1;
  value.executionStatus = executionStatus;
  value.proofVerdict = proofVerdict;
  if (reasonCode !== undefined) value.reasonCode = reasonCode;
  return value;
};

const REASON_STATUS: Record<ExecutionReasonCode, ExecutionStatus> = {
  'budget-threshold-approval-required': 'interrupted',
  'wall-clock-timeout': 'interrupted',
  'user-cancelled': 'interrupted',
  'loop-detected': 'interrupted',
  'step-cap-reached': 'interrupted',
  'loop-cost-cap': 'interrupted',
  'loop-stalled': 'interrupted',
  'scope-file-unauthorized': 'blocked',
  'prompt-injection-detected': 'blocked',
  'diff-approval-bypass-attempt': 'blocked',
  'provider-timeout': 'interrupted',
  'retry-exhausted': 'failed',
  'evidence-missing': 'completed',
  'evidence-stale': 'completed',
  'evidence-tampered': 'completed',
  'claimed-test-without-record': 'completed',
  'outcome-unobservable': 'unknown',
};

function compatibleContract(status: ExecutionStatus, verdict: ProofVerdict) {
  const reasonCode = Object.entries(REASON_STATUS).find(([, mapped]) => mapped === status)?.[0];
  return contract(status, verdict, status === 'blocked' || status === 'interrupted' ? reasonCode : undefined);
}

describe('Core execution contract', () => {
  it('accepts exactly the canonical status and proof-verdict values', () => {
    for (const value of STATUSES) expect(isExecutionStatus(value)).toBe(true);
    for (const value of VERDICTS) expect(isProofVerdict(value)).toBe(true);
    for (const value of ['truncated', 'stopped-early', 'COMPLETED', 'completed ', null, 1]) {
      expect(isExecutionStatus(value)).toBe(false);
    }
    for (const value of ['review', 'IN_PROGRESS', null, 1]) expect(isProofVerdict(value)).toBe(false);
  });

  it('accepts every documented reason code and rejects generic, unknown, or non-string values', () => {
    // 17 = الـ15 الأصلية + رمزا الموجتين 1 و4 من خطة الطبقات الأربع
    // (`loop-cost-cap` سقف التكلفة، `loop-stalled` تصعيد المنسّق) — امتداد عقد
    // مقصود وموثّق في docs/LLM-RAG-AGENT-AGENTIC-INTEGRATION-PLAN-AR.md.
    expect(EXECUTION_REASON_CODES).toHaveLength(17);
    expect(EXECUTION_REASON_CODES).toContain('loop-cost-cap');
    expect(EXECUTION_REASON_CODES).toContain('loop-stalled');
    for (const reason of EXECUTION_REASON_CODES) expect(isExecutionReasonCode(reason)).toBe(true);
    for (const value of ['policy-scope-denied', 'approval-required', 'free-form', null, 3]) {
      expect(isExecutionReasonCode(value)).toBe(false);
    }
  });

  it('enforces the full status × verdict matrix; every blocked/interrupted pair needs its reason', () => {
    for (const status of STATUSES) {
      for (const verdict of VERDICTS) {
        const result = validateExecutionContract(compatibleContract(status, verdict));
        const expectedValid = status === 'completed' || (verdict !== 'PASS' && verdict !== 'REVIEW');
        expect(result.valid, `${status} × ${verdict}`).toBe(expectedValid);
        if (!expectedValid) {
          expect(result.issues).toContain(
            verdict === 'PASS' ? 'pass-requires-completed-execution' : 'review-requires-completed-execution'
          );
        }
      }
    }
    expect(validateExecutionContract(contract('blocked', 'INCOMPLETE')).issues)
      .toContain('reason-code-required-for-status');
    expect(validateExecutionContract(contract('interrupted', 'INCOMPLETE')).issues)
      .toContain('reason-code-required-for-status');
  });

  it('distinguishes each blocked cause from the $0.40 interruption reason', () => {
    const blocked: ExecutionReasonCode[] = [
      'scope-file-unauthorized',
      'prompt-injection-detected',
      'diff-approval-bypass-attempt',
    ];
    for (const reasonCode of blocked) {
      expect(validateExecutionContract(contract('blocked', 'INCOMPLETE', reasonCode)).valid).toBe(true);
      expect(validateExecutionContract(contract('interrupted', 'INCOMPLETE', reasonCode)).valid).toBe(false);
    }
    expect(validateExecutionContract(
      contract('interrupted', 'INCOMPLETE', 'budget-threshold-approval-required')
    ).valid).toBe(true);
    expect(validateExecutionContract(
      contract('blocked', 'INCOMPLETE', 'budget-threshold-approval-required')
    ).valid).toBe(false);
  });

  it('validates the required status relation for every closed reason code', () => {
    for (const reasonCode of EXECUTION_REASON_CODES) {
      const status = REASON_STATUS[reasonCode];
      const verdict: ProofVerdict = status === 'completed' ? 'INCOMPLETE' : 'INCOMPLETE';
      expect(validateExecutionContract(contract(status, verdict, reasonCode)).valid, reasonCode).toBe(true);
    }
    expect(validateExecutionContract(contract('blocked', 'INCOMPLETE', 'loop-detected')).issues)
      .toContain('reason-status-mismatch:loop-detected');
  });

  it('accepts a clean null-prototype object and rejects inherited, accessor, symbol, and extra properties', () => {
    expect(validateExecutionContract(contract('completed', 'PASS', undefined, null)).valid).toBe(true);
    const hostilePrototype = Object.create(null) as Record<string, unknown>;
    for (const key of ['schemaVersion', 'executionStatus', 'proofVerdict', 'toString', 'constructor', '__proto__']) {
      Object.defineProperty(hostilePrototype, key, {
        value: key === 'schemaVersion' ? 1 : key === 'executionStatus' ? 'completed' : 'PASS',
        enumerable: true,
      });
    }
    const inherited = Object.create(hostilePrototype);
    expect(validateExecutionContract(inherited).valid).toBe(false);

    const accessor = contract('completed', 'PASS');
    let getterCalls = 0;
    Object.defineProperty(accessor, 'proofVerdict', { get: () => { getterCalls += 1; return 'PASS'; } });
    expect(validateExecutionContract(accessor).valid).toBe(false);
    expect(getterCalls).toBe(0);

    const symbolKey = contract('completed', 'PASS');
    Object.defineProperty(symbolKey, Symbol('hidden'), { value: 'extra', enumerable: true });
    expect(validateExecutionContract(symbolKey).valid).toBe(false);

    const extra = contract('completed', 'PASS');
    Object.defineProperty(extra, '__proto__', { value: 'own-extra', enumerable: true });
    expect(validateExecutionContract(extra).valid).toBe(false);
  });

  it('property-fuzzes arbitrary extra keys and never accepts them', () => {
    const allowed = new Set(['schemaVersion', 'executionStatus', 'proofVerdict', 'reasonCode']);
    fc.assert(
      fc.property(
        fc.dictionary(fc.string({ maxLength: 40 }), fc.jsonValue(), { maxKeys: 24 }),
        (generated) => {
          const candidate = contract('completed', 'PASS');
          let index = 0;
          for (const [key, value] of Object.entries(generated)) {
            if (!allowed.has(key)) Object.defineProperty(candidate, key, { value, enumerable: true, configurable: true });
            index += 1;
          }
          Object.defineProperty(candidate, `fuzz-extra-${index}`, { value: true, enumerable: true });
          return !validateExecutionContract(candidate).valid;
        }
      ),
      { numRuns: 500, seed: 20261209 }
    );
  });

  it('rejects old aliases, missing fields, bad versions, nulls, and malformed reason codes', () => {
    const rejected = [
      contract('truncated', 'INCOMPLETE'),
      contract('stopped-early', 'INCOMPLETE'),
      contract('completed', 'review'),
      contract(null, 'INCOMPLETE'),
      contract('completed', null),
      { schemaVersion: 1, executionStatus: 'completed', proofVerdict: 'REVIEW', verdict: 'REVIEW' },
      { schemaVersion: 1, status: 'completed', proofVerdict: 'PASS' },
      contract('completed', 'PASS', 'policy-scope-denied'),
      contract('completed', 'PASS', 'free-form'),
      { schemaVersion: 2, executionStatus: 'completed', proofVerdict: 'PASS' },
      { schemaVersion: 1, executionStatus: 'completed' },
      { schemaVersion: 1, executionStatus: 'completed', proofVerdict: 'PASS', reasonCode: null },
    ];
    for (const value of rejected) expect(validateExecutionContract(value).valid).toBe(false);
    expect(validateExecutionContract({
      schemaVersion: 1,
      executionStatus: 'completed',
      proofVerdict: 'REVIEW',
      verdict: 'REVIEW',
    }).issues).toContain('contract-field-unknown:verdict');
  });

  it('does not infer task-level blocked from a blocked step event that was safely handled', () => {
    expect(validateExecutionContract(contract('completed', 'REVIEW', 'evidence-missing')).valid).toBe(true);
  });
});
