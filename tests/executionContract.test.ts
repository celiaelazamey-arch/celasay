import { describe, expect, it } from 'vitest';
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
const contract = (executionStatus: unknown, proofVerdict: unknown, extra: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  executionStatus,
  proofVerdict,
  ...extra,
});

const REASON_STATUS: Partial<Record<ExecutionReasonCode, ExecutionStatus>> = {
  'budget-approval-required': 'interrupted',
  'wall-clock-timeout': 'interrupted',
  'user-cancelled': 'interrupted',
  'loop-detected': 'interrupted',
  'step-cap-reached': 'interrupted',
  'policy-scope-denied': 'blocked',
  'approval-required': 'blocked',
  'provider-timeout': 'interrupted',
  'retry-exhausted': 'failed',
  'evidence-missing': 'completed',
  'evidence-stale': 'completed',
  'evidence-tampered': 'completed',
  'claimed-test-without-record': 'completed',
  'outcome-unobservable': 'unknown',
};

describe('Core execution contract', () => {
  it('accepts exactly the canonical status and proof-verdict values', () => {
    for (const value of STATUSES) expect(isExecutionStatus(value)).toBe(true);
    for (const value of VERDICTS) expect(isProofVerdict(value)).toBe(true);
    for (const value of ['truncated', 'stopped-early', 'COMPLETED', 'completed ', null, 1]) {
      expect(isExecutionStatus(value)).toBe(false);
    }
    for (const value of ['review', 'IN_PROGRESS', null, 1]) expect(isProofVerdict(value)).toBe(false);
  });

  it('accepts every documented reason code and rejects unknown or non-string values', () => {
    expect(EXECUTION_REASON_CODES).toHaveLength(14);
    for (const reason of EXECUTION_REASON_CODES) expect(isExecutionReasonCode(reason)).toBe(true);
    for (const value of ['stopped-early', 'arbitrary-reason', null, 3]) {
      expect(isExecutionReasonCode(value)).toBe(false);
    }
  });

  it('enforces the full status × verdict matrix: PASS and REVIEW require completed', () => {
    for (const status of STATUSES) {
      for (const verdict of VERDICTS) {
        const result = validateExecutionContract(contract(status, verdict));
        const expectedValid = status === 'completed' || (verdict !== 'PASS' && verdict !== 'REVIEW');
        expect(result.valid, `${status} × ${verdict}`).toBe(expectedValid);
        if (!expectedValid) {
          expect(result.issues).toContain(
            verdict === 'PASS' ? 'pass-requires-completed-execution' : 'review-requires-completed-execution'
          );
        }
      }
    }
  });

  it('preserves completed + REVIEW, INCOMPLETE, and FAIL as distinct valid outcomes', () => {
    for (const verdict of ['REVIEW', 'INCOMPLETE', 'FAIL'] as const) {
      expect(validateExecutionContract(contract('completed', verdict)).valid).toBe(true);
    }
  });

  it('validates the status relation for each closed reason code without coercion', () => {
    for (const reasonCode of EXECUTION_REASON_CODES) {
      const status = REASON_STATUS[reasonCode];
      expect(status, `test mapping for ${reasonCode}`).toBeDefined();
      expect(
        validateExecutionContract(contract(status, status === 'completed' ? 'INCOMPLETE' : 'INCOMPLETE', { reasonCode })).valid,
        reasonCode
      ).toBe(true);
    }
    expect(
      validateExecutionContract(contract('blocked', 'INCOMPLETE', { reasonCode: 'loop-detected' })).issues
    ).toContain('reason-status-mismatch:loop-detected');
    expect(
      validateExecutionContract(contract('interrupted', 'INCOMPLETE', { reasonCode: 'policy-scope-denied' })).issues
    ).toContain('reason-status-mismatch:policy-scope-denied');
  });

  it('rejects old values, old field names, nulls, wrong types, and unknown keys at the boundary', () => {
    const rejected = [
      contract('truncated', 'INCOMPLETE'),
      contract('stopped-early', 'INCOMPLETE'),
      contract('completed', 'review'),
      contract(null, 'INCOMPLETE'),
      contract('completed', null),
      contract('completed', 'REVIEW', { verdict: 'REVIEW' }),
      { schemaVersion: 1, status: 'completed', proofVerdict: 'PASS' },
      contract('completed', 'PASS', { reasonCode: 'free-form' }),
      contract('completed', 'PASS', { legacyAlias: 'completed' }),
      { schemaVersion: 2, executionStatus: 'completed', proofVerdict: 'PASS' },
    ];
    for (const value of rejected) expect(validateExecutionContract(value).valid).toBe(false);
    expect(validateExecutionContract(contract('completed', 'REVIEW', { verdict: 'REVIEW' })).issues)
      .toContain('contract-field-unknown:verdict');
  });

  it('does not infer task-level blocked from unrelated evidence outcomes', () => {
    expect(validateExecutionContract(contract('completed', 'INCOMPLETE', { reasonCode: 'evidence-missing' })).valid)
      .toBe(true);
    expect(validateExecutionContract(contract('blocked', 'INCOMPLETE', { reasonCode: 'policy-scope-denied' })).valid)
      .toBe(true);
    expect(validateExecutionContract(contract('interrupted', 'INCOMPLETE', { reasonCode: 'step-cap-reached' })).valid)
      .toBe(true);
  });
});
