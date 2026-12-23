import { describe, expect, it } from 'vitest';
import { classifyPushRun, evaluatePrReadiness, evaluateMergeGate } from '../tools/ghGateShared.mjs';

describe('classifyPushRun (ADR-001 Decision 3)', () => {
  it('treats success as none', () => {
    expect(classifyPushRun('success').action).toBe('none');
  });
  it('treats failure as rerun-failed', () => {
    expect(classifyPushRun('failure').action).toBe('rerun-failed');
  });
  it('treats cancelled/timed_out/action_required as rerun-full (insufficient)', () => {
    for (const c of ['cancelled', 'timed_out', 'action_required'] as const) {
      expect(classifyPushRun(c).action).toBe('rerun-full');
    }
  });
  it('treats a missing run as wait', () => {
    expect(classifyPushRun(null).action).toBe('wait');
  });
});

describe('evaluatePrReadiness (whole-queue gate)', () => {
  const clean = {
    number: 1,
    state: 'OPEN',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    pushRun: { databaseId: 9, conclusion: 'success' },
  };

  it('passes a clean, green PR', () => {
    const r = evaluatePrReadiness(clean);
    expect(r.ready).toBe(true);
    expect(r.reasons).toHaveLength(0);
  });
  it('fails a BEHIND branch even when its push run is green', () => {
    const r = evaluatePrReadiness({ ...clean, mergeStateStatus: 'BEHIND' });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('BEHIND'))).toBe(true);
  });
  it('flags a failed push run as rerun --failed', () => {
    const r = evaluatePrReadiness({ ...clean, pushRun: { databaseId: 10, conclusion: 'failure' } });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('rerun --failed'))).toBe(true);
  });
  it('flags a cancelled push run as insufficient (needs full rerun)', () => {
    const r = evaluatePrReadiness({ ...clean, pushRun: { databaseId: 11, conclusion: 'cancelled' } });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('rerun-full') || x.includes('insufficient'))).toBe(true);
  });
  it('flags a missing push run', () => {
    const r = evaluatePrReadiness({ ...clean, pushRun: null });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('no push run'))).toBe(true);
  });
  it('flags a CONFLICTING mergeable state', () => {
    const r = evaluatePrReadiness({ ...clean, mergeable: 'CONFLICTING' });
    expect(r.ready).toBe(false);
    expect(r.reasons.some((x) => x.includes('CONFLICTING'))).toBe(true);
  });
});

describe('evaluateMergeGate (single-PR gate)', () => {
  const pr = { number: 1, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' };
  const green = {
    pullRequest: { status: 'completed', conclusion: 'success' },
    push: { databaseId: 9, conclusion: 'success' },
  };

  it('passes when PR + push runs are green', () => {
    expect(evaluateMergeGate(pr, green).ready).toBe(true);
  });
  it('fails when the pull_request run is not success', () => {
    const r = evaluateMergeGate(pr, { ...green, pullRequest: { status: 'completed', conclusion: 'failure' } });
    expect(r.ready).toBe(false);
  });
  it('fails when the push run is cancelled (insufficient)', () => {
    const r = evaluateMergeGate(pr, { ...green, push: { databaseId: 9, conclusion: 'cancelled' } });
    expect(r.ready).toBe(false);
  });
});
