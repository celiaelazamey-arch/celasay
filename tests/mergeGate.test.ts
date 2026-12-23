import { describe, expect, it } from 'vitest';
import { evaluateMergeGate } from '../tools/ghGateShared.mjs';

const pr = { number: 1, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' };
const green = {
  pullRequest: { status: 'completed', conclusion: 'success' },
  push: { databaseId: 9, conclusion: 'success' },
};

describe('evaluateMergeGate (single-PR ADR-001 gate)', () => {
  it('passes when both PR and push runs are green', () => {
    expect(evaluateMergeGate(pr, green).ready).toBe(true);
  });
  it('fails when mergeStateStatus is not CLEAN', () => {
    const r = evaluateMergeGate({ ...pr, mergeStateStatus: 'BEHIND' }, green);
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('BEHIND'))).toBe(true);
  });
  it('fails when mergeable is not MERGEABLE', () => {
    const r = evaluateMergeGate({ ...pr, mergeable: 'CONFLICTING' }, green);
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('CONFLICTING'))).toBe(true);
  });
  it('fails when the pull_request run is missing', () => {
    const r = evaluateMergeGate(pr, { ...green, pullRequest: null });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('pull_request'))).toBe(true);
  });
  it('fails when the push run failed (rerun --failed)', () => {
    const r = evaluateMergeGate(pr, { ...green, push: { databaseId: 9, conclusion: 'failure' } });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('rerun --failed'))).toBe(true);
  });
  it('fails when the push run is cancelled (insufficient)', () => {
    const r = evaluateMergeGate(pr, { ...green, push: { databaseId: 9, conclusion: 'cancelled' } });
    expect(r.ready).toBe(false);
  });
});
