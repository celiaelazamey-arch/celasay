import { describe, expect, it } from 'vitest';
import {
  TASK_STATES,
  allowedTaskTransitions,
  auditTaskLifecycle,
  buildShadowTaskLifecycle,
  canTaskTransition,
  createTaskApproval,
  createTaskLifecycle,
  pauseTaskLifecycle,
  recordTaskApproval,
  recoverTaskLifecycle,
  resumeTaskLifecycle,
  serializeTaskLifecycle,
  transitionTaskLifecycle,
  validateTaskApproval,
  type LifecycleMutationResult,
  type TaskLifecycleSnapshot,
} from '@/lib/taskLifecycle';

const AT = Date.UTC(2026, 11, 9, 12, 0, 0);
const HASH = {
  contract: 'a'.repeat(64),
  plan: 'b'.repeat(64),
  alignment: 'c'.repeat(64),
  evidence: 'd'.repeat(64),
  scope: 'e'.repeat(64),
  subject: 'f'.repeat(64),
};

function snapshotOf(result: LifecycleMutationResult): TaskLifecycleSnapshot {
  if (!result.ok) throw new Error(`${result.reason}:${result.issues?.join(',') ?? ''}`);
  return result.snapshot;
}

async function received(taskId = 'task-lifecycle-1'): Promise<TaskLifecycleSnapshot> {
  return snapshotOf(
    await createTaskLifecycle({
      taskId,
      idempotencyKey: 'receive-task-0001',
      occurredAtMs: AT,
    })
  );
}

async function contracted(): Promise<TaskLifecycleSnapshot> {
  return snapshotOf(
    await transitionTaskLifecycle(await received(), {
      toState: 'CONTRACTED',
      idempotencyKey: 'contract-task-0001',
      occurredAtMs: AT + 1,
      context: { contractHash: HASH.contract },
    })
  );
}

async function evidenceReviewed(
  verdict: 'PROVEN' | 'UNPROVEN'
): Promise<TaskLifecycleSnapshot> {
  let snapshot = await contracted();
  snapshot = snapshotOf(
    await transitionTaskLifecycle(snapshot, {
      toState: 'PLANNED',
      idempotencyKey: 'plan-task-000001',
      occurredAtMs: AT + 2,
      context: { planHash: HASH.plan },
    })
  );
  snapshot = snapshotOf(
    await transitionTaskLifecycle(snapshot, {
      toState: 'SHADOW_REVIEWED',
      idempotencyKey: 'review-task-0001',
      occurredAtMs: AT + 3,
      context: { intentAlignmentHash: HASH.alignment },
    })
  );
  return snapshotOf(
    await transitionTaskLifecycle(snapshot, {
      toState: 'EVIDENCE_REVIEW',
      idempotencyKey: 'evidence-task-001',
      occurredAtMs: AT + 4,
      context: {
        evidenceDecisionHash: HASH.evidence,
        evidenceVerdict: verdict,
      },
    })
  );
}

describe('Task Lifecycle v1', () => {
  it('enumerates the non-executing graph explicitly and contains no RUNNING state', () => {
    expect(TASK_STATES).toEqual([
      'RECEIVED',
      'CONTRACTED',
      'PLANNED',
      'SHADOW_REVIEWED',
      'EVIDENCE_REVIEW',
      'CLOSED',
      'PAUSED',
      'CANCELLED',
      'NEEDS_REVIEW',
    ]);
    expect(TASK_STATES).not.toContain('RUNNING');
    expect(allowedTaskTransitions('RECEIVED')).toEqual([
      'CONTRACTED',
      'PAUSED',
      'CANCELLED',
    ]);
    expect(canTaskTransition('SHADOW_REVIEWED', 'EVIDENCE_REVIEW')).toBe(true);
    expect(canTaskTransition('CONTRACTED', 'CLOSED')).toBe(false);
    expect(allowedTaskTransitions('CLOSED')).toEqual([]);
    expect(allowedTaskTransitions('CANCELLED')).toEqual([]);
  });

  it('closes only the complete evidence-bound PROVEN sequence', async () => {
    const report = await buildShadowTaskLifecycle({
      taskId: 'trace-proven-001',
      contractHash: HASH.contract,
      planHash: HASH.plan,
      intentAlignmentHash: HASH.alignment,
      evidenceDecisionHash: HASH.evidence,
      evidenceVerdict: 'PROVEN',
      occurredAtMs: AT,
    });

    expect(report).toMatchObject({
      shadow: true,
      advisory: true,
      executionAuthorized: false,
      runnerStatePresent: false,
      snapshot: {
        state: 'CLOSED',
        revision: 6,
        bindings: {
          contractHash: HASH.contract,
          planHash: HASH.plan,
          intentAlignmentHash: HASH.alignment,
          evidenceDecisionHash: HASH.evidence,
          evidenceVerdict: 'PROVEN',
        },
      },
      audit: {
        valid: true,
        reconstructedState: 'CLOSED',
        externalAnchorRequired: true,
        executionAuthorized: false,
      },
    });
    expect(report.snapshot.events.map((event) => event.toState)).toEqual([
      'RECEIVED',
      'CONTRACTED',
      'PLANNED',
      'SHADOW_REVIEWED',
      'EVIDENCE_REVIEW',
      'CLOSED',
    ]);
    expect(
      await auditTaskLifecycle(report.snapshot, {
        expectedHeadHash: report.snapshot.headHash,
      })
    ).toMatchObject({ valid: true, externalAnchorVerified: true });
    expect(
      await auditTaskLifecycle(report.snapshot, { expectedHeadHash: HASH.subject })
    ).toMatchObject({
      valid: false,
      externalAnchorVerified: false,
      issues: expect.arrayContaining(['external-anchor-mismatch']),
    });
  });

  it('routes UNPROVEN evidence to NEEDS_REVIEW and refuses closure', async () => {
    const report = await buildShadowTaskLifecycle({
      taskId: 'trace-unproven-001',
      contractHash: HASH.contract,
      planHash: HASH.plan,
      intentAlignmentHash: HASH.alignment,
      evidenceDecisionHash: HASH.evidence,
      evidenceVerdict: 'UNPROVEN',
      occurredAtMs: AT,
    });
    expect(report.snapshot.state).toBe('NEEDS_REVIEW');
    expect(report.snapshot.events.at(-1)?.context.reasonCode).toBe('EVIDENCE_UNPROVEN');
    expect(report.audit.valid).toBe(true);

    const close = await transitionTaskLifecycle(await evidenceReviewed('UNPROVEN'), {
      toState: 'CLOSED',
      idempotencyKey: 'close-unproven-01',
      occurredAtMs: AT + 5,
    });
    expect(close).toEqual({ ok: false, reason: 'TRANSITION_CONTEXT_MISSING' });

    const reReviewed = snapshotOf(
      await transitionTaskLifecycle(report.snapshot, {
        toState: 'EVIDENCE_REVIEW',
        idempotencyKey: 'repeat-evidence-01',
        occurredAtMs: AT + 1,
        context: {
          evidenceDecisionHash: HASH.subject,
          evidenceVerdict: 'PROVEN',
        },
      })
    );
    const eventuallyClosed = snapshotOf(
      await transitionTaskLifecycle(reReviewed, {
        toState: 'CLOSED',
        idempotencyKey: 'close-after-review',
        occurredAtMs: AT + 2,
      })
    );
    expect(eventuallyClosed).toMatchObject({
      state: 'CLOSED',
      bindings: { evidenceDecisionHash: HASH.subject, evidenceVerdict: 'PROVEN' },
    });
  });

  it('rejects skipped stages and required binding omissions', async () => {
    const initial = await received();
    expect(
      await transitionTaskLifecycle(initial, {
        toState: 'PLANNED',
        idempotencyKey: 'skip-contract-001',
        occurredAtMs: AT + 1,
        context: { planHash: HASH.plan },
      })
    ).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
    expect(
      await transitionTaskLifecycle(initial, {
        toState: 'CONTRACTED',
        idempotencyKey: 'missing-hash-0001',
        occurredAtMs: AT + 1,
      })
    ).toEqual({ ok: false, reason: 'TRANSITION_CONTEXT_MISSING' });
  });

  it('pauses and resumes the exact prior resumable state', async () => {
    const beforePause = await contracted();
    const paused = snapshotOf(
      await pauseTaskLifecycle(beforePause, 'pause-contract-01', AT + 2)
    );
    expect(paused).toMatchObject({ state: 'PAUSED', pausedFrom: 'CONTRACTED' });
    expect(
      await transitionTaskLifecycle(paused, {
        toState: 'PLANNED',
        idempotencyKey: 'bypass-resume-01',
        occurredAtMs: AT + 3,
        context: { planHash: HASH.plan },
      })
    ).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });

    const resumed = snapshotOf(
      await resumeTaskLifecycle(paused, 'resume-contract-1', AT + 3)
    );
    expect(resumed.state).toBe('CONTRACTED');
    expect(resumed.pausedFrom).toBeUndefined();
    expect(await auditTaskLifecycle(resumed)).toMatchObject({ valid: true, issues: [] });
  });

  it('deduplicates an already-applied transition and rejects key reuse for another operation', async () => {
    const initial = await received();
    const input = {
      toState: 'CONTRACTED' as const,
      idempotencyKey: 'transition-key-01',
      occurredAtMs: AT + 1,
      context: { contractHash: HASH.contract },
    };
    const first = snapshotOf(await transitionTaskLifecycle(initial, input));
    const replay = await transitionTaskLifecycle(first, input);
    expect(replay).toMatchObject({ ok: true, deduplicated: true });
    if (replay.ok) {
      expect(replay.snapshot).toBe(first);
      expect(replay.snapshot.revision).toBe(2);
    }

    const conflict = await transitionTaskLifecycle(first, {
      toState: 'CANCELLED',
      idempotencyKey: input.idempotencyKey,
      occurredAtMs: AT + 2,
    });
    expect(conflict).toEqual({ ok: false, reason: 'IDEMPOTENCY_CONFLICT' });
  });

  it('detects event edits, reordering, and broken chain links', async () => {
    const snapshot = await evidenceReviewed('PROVEN');
    const tampered = JSON.parse(serializeTaskLifecycle(snapshot)) as TaskLifecycleSnapshot;
    tampered.events[1].context.contractHash = HASH.scope;
    const tamperedAudit = await auditTaskLifecycle(tampered);
    expect(tamperedAudit.valid).toBe(false);
    expect(tamperedAudit.issues).toContain('event-2-hash-mismatch');

    const reordered = JSON.parse(serializeTaskLifecycle(snapshot)) as TaskLifecycleSnapshot;
    [reordered.events[1], reordered.events[2]] = [reordered.events[2], reordered.events[1]];
    const reorderedAudit = await auditTaskLifecycle(reordered);
    expect(reorderedAudit.valid).toBe(false);
    expect(reorderedAudit.issues).toEqual(
      expect.arrayContaining([
        'event-2-sequence-invalid',
        'event-2-previous-hash-mismatch',
        'event-2-transition-invalid',
      ])
    );
  });

  it('replays a valid journal after an interrupted projection write', async () => {
    const snapshot = await evidenceReviewed('PROVEN');
    const interrupted = JSON.parse(serializeTaskLifecycle(snapshot)) as TaskLifecycleSnapshot;
    interrupted.state = 'RECEIVED';
    interrupted.revision = 1;
    interrupted.bindings = {};
    interrupted.headHash = interrupted.events[0].eventHash;

    const recovered = await recoverTaskLifecycle(JSON.stringify(interrupted));
    expect(recovered).toMatchObject({
      ok: true,
      projectionRebuilt: true,
      snapshot: { state: 'EVIDENCE_REVIEW', revision: 5, headHash: snapshot.headHash },
      audit: { valid: true },
    });
    if (recovered.ok) expect(Object.isFrozen(recovered.snapshot.events[0].context)).toBe(true);
  });

  it('does not heal a tampered event journal during recovery', async () => {
    const snapshot = await evidenceReviewed('PROVEN');
    const tampered = JSON.parse(serializeTaskLifecycle(snapshot)) as TaskLifecycleSnapshot;
    tampered.events[3].context.intentAlignmentHash = HASH.subject;

    const recovered = await recoverTaskLifecycle(JSON.stringify(tampered));
    expect(recovered.ok).toBe(false);
    if (!recovered.ok) expect(recovered.issues).toContain('event-4-hash-mismatch');
  });

  it('binds approval to reviewer, decision, scope, subject, and contract without execution authority', async () => {
    const snapshot = await contracted();
    const approval = await createTaskApproval({
      approvalId: 'approval-lifecycle-1',
      taskId: snapshot.taskId,
      reviewerId: 'reviewer:owner-17',
      decision: 'APPROVE',
      scopeHash: HASH.scope,
      subjectHash: HASH.subject,
      contractHash: HASH.contract,
      reviewerIdentityEvidenceRef: 'signed-review-record:17',
      issuedAtMs: AT + 1,
      expiresAtMs: AT + 10_000,
    });

    expect(approval).toMatchObject({
      decision: 'APPROVE',
      scopeHash: HASH.scope,
      subjectHash: HASH.subject,
      contractHash: HASH.contract,
      identityAssurance: 'RECORDED_NOT_VERIFIED',
      grantsExecution: false,
    });
    expect(approval.reviewerFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(approval.decisionFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(
      await validateTaskApproval(
        approval,
        {
          taskId: snapshot.taskId,
          decision: 'APPROVE',
          scopeHash: HASH.scope,
          subjectHash: HASH.subject,
          contractHash: HASH.contract,
        },
        AT + 2
      )
    ).toMatchObject({
      valid: true,
      bindingValid: true,
      identityVerified: false,
      grantsExecution: false,
      issues: [],
    });
    const mismatch = await validateTaskApproval(
      approval,
      { scopeHash: HASH.plan },
      AT + 2
    );
    expect(mismatch.valid).toBe(false);
    expect(mismatch.issues).toContain('approval-binding-mismatch:scopeHash');
  });

  it('records a valid approval once, idempotently replays its event, and rejects a second use', async () => {
    const snapshot = await contracted();
    const approval = await createTaskApproval({
      approvalId: 'approval-single-use',
      taskId: snapshot.taskId,
      reviewerId: 'reviewer:owner-17',
      decision: 'REJECT',
      scopeHash: HASH.scope,
      subjectHash: HASH.subject,
      contractHash: HASH.contract,
      reviewerIdentityEvidenceRef: 'signed-review-record:18',
      issuedAtMs: AT + 1,
      expiresAtMs: AT + 10_000,
    });
    const first = snapshotOf(
      await recordTaskApproval(snapshot, approval, 'record-approval-01', AT + 2)
    );
    expect(first.approvals).toHaveLength(1);
    expect(first.state).toBe('CONTRACTED');

    const replay = await recordTaskApproval(first, approval, 'record-approval-01', AT + 2);
    expect(replay).toMatchObject({ ok: true, deduplicated: true });

    const advanced = snapshotOf(
      await transitionTaskLifecycle(first, {
        toState: 'PLANNED',
        idempotencyKey: 'advance-after-approval',
        occurredAtMs: AT + 3,
        context: { planHash: HASH.plan },
      })
    );
    const lateReplay = await recordTaskApproval(
      advanced,
      approval,
      'record-approval-01',
      AT + 4
    );
    expect(lateReplay).toMatchObject({
      ok: true,
      deduplicated: true,
      snapshot: { state: 'PLANNED', revision: 4 },
    });
    expect(
      await recordTaskApproval(advanced, approval, 'record-approval-02', AT + 4)
    ).toEqual({ ok: false, reason: 'APPROVAL_ALREADY_RECORDED' });
    expect((await auditTaskLifecycle(advanced)).valid).toBe(true);
  });

  it('rejects expired approvals and preserves terminal cancellation', async () => {
    const snapshot = await contracted();
    const approval = await createTaskApproval({
      approvalId: 'approval-expiring-1',
      taskId: snapshot.taskId,
      reviewerId: 'reviewer:owner-17',
      decision: 'APPROVE',
      scopeHash: HASH.scope,
      subjectHash: HASH.subject,
      contractHash: HASH.contract,
      reviewerIdentityEvidenceRef: 'signed-review-record:19',
      issuedAtMs: AT + 1,
      expiresAtMs: AT + 2,
    });
    const expired = await recordTaskApproval(
      snapshot,
      approval,
      'expired-approval-01',
      AT + 3
    );
    expect(expired).toMatchObject({ ok: false, reason: 'APPROVAL_EXPIRED' });

    const cancelled = snapshotOf(
      await transitionTaskLifecycle(snapshot, {
        toState: 'CANCELLED',
        idempotencyKey: 'cancel-task-0001',
        occurredAtMs: AT + 4,
      })
    );
    expect(
      await transitionTaskLifecycle(cancelled, {
        toState: 'PLANNED',
        idempotencyKey: 'revive-task-0001',
        occurredAtMs: AT + 5,
        context: { planHash: HASH.plan },
      })
    ).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
  });
});
