import { sha256Hex } from '@/lib/executionProof';
import type { TaskDossier } from '@/lib/taskDossier';
import type { EvidenceDecisionVerdict } from '@/lib/evidenceDecision';

/**
 * Task Lifecycle v1 — deterministic, non-executing task state and audit log.
 *
 * The module manages meaning and evidence state only. It has no RUNNING state,
 * invokes no tools, stores nothing, and grants no execution permission. Hash
 * chaining makes edits detectable relative to the supplied snapshot; a trusted
 * external anchor is still required to prove that an attacker did not replace
 * the entire chain.
 */

export const TASK_LIFECYCLE_SCHEMA_VERSION = 1 as const;
export const TASK_EVENT_GENESIS_HASH = '0'.repeat(64);
const HASH_PATTERN = /^[a-f0-9]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9_.:-]{3,128}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;
const MAX_EVENTS = 200;
export const TASK_APPROVAL_DEFAULT_TTL_MS = 15 * 60 * 1000;
export const TASK_APPROVAL_MAX_TTL_MS = 24 * 60 * 60 * 1000;

export const TASK_STATES = [
  'RECEIVED',
  'CONTRACTED',
  'PLANNED',
  'SHADOW_REVIEWED',
  'EVIDENCE_REVIEW',
  'CLOSED',
  'PAUSED',
  'CANCELLED',
  'NEEDS_REVIEW',
] as const;
export type TaskState = (typeof TASK_STATES)[number];

export type TaskEventType = 'TASK_RECEIVED' | 'STATE_TRANSITION' | 'APPROVAL_RECORDED';
export type TaskApprovalDecision = 'APPROVE' | 'REJECT';

export interface TaskLifecycleBindings {
  contractHash?: string;
  planHash?: string;
  intentAlignmentHash?: string;
  evidenceDecisionHash?: string;
  evidenceVerdict?: EvidenceDecisionVerdict;
}

export interface TaskApprovalRecord {
  schemaVersion: 1;
  approvalId: string;
  taskId: string;
  reviewerFingerprint: string;
  decision: TaskApprovalDecision;
  scopeHash: string;
  subjectHash: string;
  contractHash: string;
  /** Binds task + decision + scope + subject + contract as one exact review decision. */
  decisionFingerprint: string;
  /** Reference integrity only; authenticity still requires a trusted signed record. */
  reviewerIdentityEvidenceHash: string;
  issuedAtMs: number;
  expiresAtMs: number;
  /** Integrity only. It is not a signature and does not prove reviewer identity. */
  approvalHash: string;
  identityAssurance: 'RECORDED_NOT_VERIFIED';
  grantsExecution: false;
}

export interface TaskEventContext extends TaskLifecycleBindings {
  reasonCode?: string;
  approval?: TaskApprovalRecord;
}

export interface TaskLifecycleEvent {
  schemaVersion: 1;
  sequence: number;
  eventId: string;
  taskId: string;
  idempotencyKey: string;
  type: TaskEventType;
  fromState: TaskState | null;
  toState: TaskState;
  occurredAtMs: number;
  context: TaskEventContext;
  operationHash: string;
  previousHash: string;
  eventHash: string;
}

export interface TaskLifecycleSnapshot {
  schemaVersion: 1;
  taskId: string;
  state: TaskState;
  revision: number;
  pausedFrom?: TaskState;
  bindings: TaskLifecycleBindings;
  approvals: TaskApprovalRecord[];
  events: TaskLifecycleEvent[];
  headHash: string;
  snapshotHash: string;
}

export interface TaskAuditReport {
  /** Internal event-chain/projection consistency only; not an external anchor claim. */
  valid: boolean;
  issues: string[];
  reconstructedState: TaskState | null;
  revision: number;
  headHash: string;
  approvalCount: number;
  externalAnchorRequired: true;
  externalAnchorVerified: boolean;
  executionAuthorized: false;
}

export interface TaskLifecycleReport {
  schemaVersion: 1;
  shadow: true;
  advisory: true;
  executionAuthorized: false;
  runnerStatePresent: false;
  snapshot: TaskLifecycleSnapshot;
  audit: TaskAuditReport;
}

export type LifecycleFailureReason =
  | 'INVALID_TASK_ID'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_TRANSITION'
  | 'TRANSITION_CONTEXT_MISSING'
  | 'IDEMPOTENCY_CONFLICT'
  | 'SNAPSHOT_INVALID'
  | 'EVENT_LIMIT_REACHED'
  | 'NOT_PAUSED'
  | 'APPROVAL_INVALID'
  | 'APPROVAL_EXPIRED'
  | 'APPROVAL_ALREADY_RECORDED';

export type LifecycleMutationResult =
  | { ok: true; snapshot: TaskLifecycleSnapshot; deduplicated: boolean }
  | { ok: false; reason: LifecycleFailureReason; issues?: string[] };

export type ApprovalValidation = {
  valid: boolean;
  bindingValid: boolean;
  identityVerified: false;
  grantsExecution: false;
  issues: string[];
};

const TRANSITIONS: Readonly<Record<TaskState, readonly TaskState[]>> = {
  RECEIVED: ['CONTRACTED', 'PAUSED', 'CANCELLED'],
  CONTRACTED: ['PLANNED', 'PAUSED', 'CANCELLED'],
  PLANNED: ['SHADOW_REVIEWED', 'PAUSED', 'CANCELLED'],
  SHADOW_REVIEWED: ['EVIDENCE_REVIEW', 'PAUSED', 'CANCELLED'],
  EVIDENCE_REVIEW: ['CLOSED', 'NEEDS_REVIEW', 'PAUSED', 'CANCELLED'],
  NEEDS_REVIEW: ['EVIDENCE_REVIEW', 'PAUSED', 'CANCELLED'],
  PAUSED: [
    'RECEIVED',
    'CONTRACTED',
    'PLANNED',
    'SHADOW_REVIEWED',
    'EVIDENCE_REVIEW',
    'NEEDS_REVIEW',
    'CANCELLED',
  ],
  CLOSED: [],
  CANCELLED: [],
};

function isTaskState(value: unknown): value is TaskState {
  return typeof value === 'string' && (TASK_STATES as readonly string[]).includes(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, nested]) => nested !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }
  return value;
}

async function hashValue(value: unknown): Promise<string> {
  return sha256Hex(JSON.stringify(canonicalize(value)));
}

function validHash(value: unknown): value is string {
  return typeof value === 'string' && HASH_PATTERN.test(value);
}

function sanitizeReason(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const reason = value.trim();
  return /^[A-Z0-9_-]{3,80}$/.test(reason) ? reason : undefined;
}

function allowedContextKeys(type: TaskEventType, toState: TaskState): Set<string> {
  if (type === 'TASK_RECEIVED') return new Set();
  if (type === 'APPROVAL_RECORDED') return new Set(['approval']);
  const keys = ['reasonCode'];
  if (toState === 'CONTRACTED') keys.push('contractHash');
  if (toState === 'PLANNED') keys.push('planHash');
  if (toState === 'SHADOW_REVIEWED') keys.push('intentAlignmentHash');
  if (toState === 'EVIDENCE_REVIEW') {
    keys.push('evidenceDecisionHash', 'evidenceVerdict');
  }
  return new Set(keys);
}

function operationShape(
  type: TaskEventType,
  toState: TaskState,
  context: TaskEventContext
): unknown {
  return type === 'APPROVAL_RECORDED'
    ? { type, context }
    : { type, toState, context };
}

/** Canonical SHA-256 binding helper; integrity relative to a digest, not provenance. */
export async function hashTaskLifecycleBinding(value: unknown): Promise<string> {
  return hashValue(value);
}

async function eventHash(event: Omit<TaskLifecycleEvent, 'eventHash'>): Promise<string> {
  return hashValue(event);
}

async function snapshotHash(
  snapshot: Omit<TaskLifecycleSnapshot, 'snapshotHash'>
): Promise<string> {
  return hashValue({
    schemaVersion: snapshot.schemaVersion,
    taskId: snapshot.taskId,
    state: snapshot.state,
    revision: snapshot.revision,
    pausedFrom: snapshot.pausedFrom,
    bindings: snapshot.bindings,
    approvals: snapshot.approvals,
    headHash: snapshot.headHash,
  });
}

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (!value || typeof value !== 'object' || seen.has(value as object)) return value;
  seen.add(value as object);
  for (const nested of Object.values(value as Record<string, unknown>)) {
    deepFreeze(nested, seen);
  }
  return Object.freeze(value);
}

function immutableSnapshot(snapshot: TaskLifecycleSnapshot): TaskLifecycleSnapshot {
  return deepFreeze(snapshot);
}

export function allowedTaskTransitions(from: TaskState): readonly TaskState[] {
  return isTaskState(from) ? TRANSITIONS[from] : [];
}

export function canTaskTransition(from: TaskState, to: TaskState): boolean {
  return isTaskState(from) && isTaskState(to) && TRANSITIONS[from].includes(to);
}

export function isTaskTerminal(state: TaskState): boolean {
  return state === 'CLOSED' || state === 'CANCELLED';
}

function transitionRequestContext(
  toState: TaskState,
  supplied: TaskEventContext
): TaskEventContext {
  const reasonCode = sanitizeReason(supplied.reasonCode);
  return {
    ...(toState === 'CONTRACTED' && typeof supplied.contractHash === 'string'
      ? { contractHash: supplied.contractHash }
      : {}),
    ...(toState === 'PLANNED' && typeof supplied.planHash === 'string'
      ? { planHash: supplied.planHash }
      : {}),
    ...(toState === 'SHADOW_REVIEWED' && typeof supplied.intentAlignmentHash === 'string'
      ? { intentAlignmentHash: supplied.intentAlignmentHash }
      : {}),
    ...(toState === 'EVIDENCE_REVIEW' && typeof supplied.evidenceDecisionHash === 'string'
      ? { evidenceDecisionHash: supplied.evidenceDecisionHash }
      : {}),
    ...(toState === 'EVIDENCE_REVIEW' &&
    (supplied.evidenceVerdict === 'PROVEN' || supplied.evidenceVerdict === 'UNPROVEN')
      ? { evidenceVerdict: supplied.evidenceVerdict }
      : {}),
    ...(reasonCode ? { reasonCode } : {}),
  };
}

function contextForTransition(
  snapshot: TaskLifecycleSnapshot,
  toState: TaskState,
  context: TaskEventContext
): { ok: true; context: TaskEventContext; bindings: TaskLifecycleBindings; pausedFrom?: TaskState }
  | { ok: false } {
  const bindings = { ...snapshot.bindings };
  let pausedFrom = snapshot.pausedFrom;

  if (snapshot.state === 'PAUSED' && toState !== 'CANCELLED') {
    if (!snapshot.pausedFrom || toState !== snapshot.pausedFrom) return { ok: false };
    return { ok: true, context, bindings };
  }
  if (toState === 'CONTRACTED') {
    if (!validHash(context.contractHash)) return { ok: false };
    bindings.contractHash = context.contractHash;
  }
  if (toState === 'PLANNED') {
    if (!validHash(context.planHash) || !validHash(bindings.contractHash)) return { ok: false };
    bindings.planHash = context.planHash;
  }
  if (toState === 'SHADOW_REVIEWED') {
    if (!validHash(context.intentAlignmentHash) || !validHash(bindings.planHash)) {
      return { ok: false };
    }
    bindings.intentAlignmentHash = context.intentAlignmentHash;
  }
  if (toState === 'EVIDENCE_REVIEW') {
    if (
      !validHash(context.evidenceDecisionHash) ||
      (context.evidenceVerdict !== 'PROVEN' && context.evidenceVerdict !== 'UNPROVEN') ||
      !validHash(bindings.intentAlignmentHash)
    ) {
      return { ok: false };
    }
    bindings.evidenceDecisionHash = context.evidenceDecisionHash;
    bindings.evidenceVerdict = context.evidenceVerdict;
  }
  if (toState === 'CLOSED') {
    if (
      snapshot.state !== 'EVIDENCE_REVIEW' ||
      bindings.evidenceVerdict !== 'PROVEN' ||
      !validHash(bindings.evidenceDecisionHash)
    ) {
      return { ok: false };
    }
  }
  if (toState === 'PAUSED') pausedFrom = snapshot.state;
  if (toState === 'CANCELLED' || toState === 'NEEDS_REVIEW') pausedFrom = undefined;

  return { ok: true, context, bindings, ...(pausedFrom ? { pausedFrom } : {}) };
}

async function buildEvent(input: {
  taskId: string;
  sequence: number;
  idempotencyKey: string;
  type: TaskEventType;
  fromState: TaskState | null;
  toState: TaskState;
  occurredAtMs: number;
  context: TaskEventContext;
  previousHash: string;
}): Promise<TaskLifecycleEvent> {
  const operationHash = await hashValue(
    operationShape(input.type, input.toState, input.context)
  );
  const withoutHash: Omit<TaskLifecycleEvent, 'eventHash'> = {
    schemaVersion: 1,
    sequence: input.sequence,
    eventId: (await sha256Hex(`${input.taskId}\u0000${input.idempotencyKey}`)).slice(0, 32),
    taskId: input.taskId,
    idempotencyKey: input.idempotencyKey,
    type: input.type,
    fromState: input.fromState,
    toState: input.toState,
    occurredAtMs: input.occurredAtMs,
    context: input.context,
    operationHash,
    previousHash: input.previousHash,
  };
  return { ...withoutHash, eventHash: await eventHash(withoutHash) };
}

async function finalizeSnapshot(
  input: Omit<TaskLifecycleSnapshot, 'snapshotHash'>
): Promise<TaskLifecycleSnapshot> {
  const snapshot: TaskLifecycleSnapshot = {
    ...input,
    snapshotHash: await snapshotHash(input),
  };
  return immutableSnapshot(snapshot);
}

export async function createTaskLifecycle(input: {
  taskId: string;
  idempotencyKey: string;
  occurredAtMs?: number;
}): Promise<LifecycleMutationResult> {
  if (!ID_PATTERN.test(input.taskId)) return { ok: false, reason: 'INVALID_TASK_ID' };
  if (!IDEMPOTENCY_PATTERN.test(input.idempotencyKey)) {
    return { ok: false, reason: 'INVALID_IDEMPOTENCY_KEY' };
  }
  const occurredAtMs = input.occurredAtMs ?? Date.now();
  if (!Number.isSafeInteger(occurredAtMs) || occurredAtMs < 0) {
    return { ok: false, reason: 'INVALID_TIMESTAMP' };
  }
  const event = await buildEvent({
    taskId: input.taskId,
    sequence: 1,
    idempotencyKey: input.idempotencyKey,
    type: 'TASK_RECEIVED',
    fromState: null,
    toState: 'RECEIVED',
    occurredAtMs,
    context: {},
    previousHash: TASK_EVENT_GENESIS_HASH,
  });
  return {
    ok: true,
    deduplicated: false,
    snapshot: await finalizeSnapshot({
      schemaVersion: 1,
      taskId: input.taskId,
      state: 'RECEIVED',
      revision: 1,
      bindings: {},
      approvals: [],
      events: [event],
      headHash: event.eventHash,
    }),
  };
}

function replayResult(
  snapshot: TaskLifecycleSnapshot,
  idempotencyKey: string,
  operationHash: string
): LifecycleMutationResult | null {
  const existing = snapshot.events.find((event) => event.idempotencyKey === idempotencyKey);
  if (!existing) return null;
  return existing.operationHash === operationHash
    ? { ok: true, snapshot, deduplicated: true }
    : { ok: false, reason: 'IDEMPOTENCY_CONFLICT' };
}

export async function transitionTaskLifecycle(
  snapshot: TaskLifecycleSnapshot,
  input: {
    toState: TaskState;
    idempotencyKey: string;
    occurredAtMs?: number;
    context?: TaskEventContext;
  }
): Promise<LifecycleMutationResult> {
  const audit = await auditTaskLifecycle(snapshot);
  if (!audit.valid) return { ok: false, reason: 'SNAPSHOT_INVALID', issues: audit.issues };
  if (!IDEMPOTENCY_PATTERN.test(input.idempotencyKey)) {
    return { ok: false, reason: 'INVALID_IDEMPOTENCY_KEY' };
  }
  if (!isTaskState(input.toState)) return { ok: false, reason: 'INVALID_TRANSITION' };

  const requestedContext = transitionRequestContext(input.toState, input.context ?? {});
  const operationHash = await hashValue(
    operationShape('STATE_TRANSITION', input.toState, requestedContext)
  );
  const replay = replayResult(snapshot, input.idempotencyKey, operationHash);
  if (replay) return replay;

  if (snapshot.events.length >= MAX_EVENTS) return { ok: false, reason: 'EVENT_LIMIT_REACHED' };
  if (
    !canTaskTransition(snapshot.state, input.toState) ||
    (snapshot.state === 'PAUSED' &&
      input.toState !== 'CANCELLED' &&
      input.toState !== snapshot.pausedFrom)
  ) {
    return { ok: false, reason: 'INVALID_TRANSITION' };
  }
  const occurredAtMs = input.occurredAtMs ?? Date.now();
  const previousAtMs = snapshot.events.at(-1)?.occurredAtMs ?? 0;
  if (
    !Number.isSafeInteger(occurredAtMs) ||
    occurredAtMs < 0 ||
    occurredAtMs < previousAtMs
  ) {
    return { ok: false, reason: 'INVALID_TIMESTAMP' };
  }
  const prepared = contextForTransition(snapshot, input.toState, requestedContext);
  if (!prepared.ok) return { ok: false, reason: 'TRANSITION_CONTEXT_MISSING' };

  const event = await buildEvent({
    taskId: snapshot.taskId,
    sequence: snapshot.revision + 1,
    idempotencyKey: input.idempotencyKey,
    type: 'STATE_TRANSITION',
    fromState: snapshot.state,
    toState: input.toState,
    occurredAtMs,
    context: prepared.context,
    previousHash: snapshot.headHash,
  });
  return {
    ok: true,
    deduplicated: false,
    snapshot: await finalizeSnapshot({
      schemaVersion: 1,
      taskId: snapshot.taskId,
      state: input.toState,
      revision: snapshot.revision + 1,
      ...(prepared.pausedFrom ? { pausedFrom: prepared.pausedFrom } : {}),
      bindings: prepared.bindings,
      approvals: [...snapshot.approvals],
      events: [...snapshot.events, event],
      headHash: event.eventHash,
    }),
  };
}

export async function pauseTaskLifecycle(
  snapshot: TaskLifecycleSnapshot,
  idempotencyKey: string,
  occurredAtMs?: number
): Promise<LifecycleMutationResult> {
  return transitionTaskLifecycle(snapshot, { toState: 'PAUSED', idempotencyKey, occurredAtMs });
}

export async function resumeTaskLifecycle(
  snapshot: TaskLifecycleSnapshot,
  idempotencyKey: string,
  occurredAtMs?: number
): Promise<LifecycleMutationResult> {
  if (snapshot.state !== 'PAUSED' || !snapshot.pausedFrom) {
    return { ok: false, reason: 'NOT_PAUSED' };
  }
  return transitionTaskLifecycle(snapshot, {
    toState: snapshot.pausedFrom,
    idempotencyKey,
    occurredAtMs,
  });
}

export async function computeTaskApprovalFingerprint(input: {
  taskId: string;
  decision: TaskApprovalDecision;
  scopeHash: string;
  subjectHash: string;
  contractHash: string;
}): Promise<string> {
  return hashValue(input);
}

export async function createTaskApproval(input: {
  approvalId: string;
  taskId: string;
  reviewerId: string;
  decision: TaskApprovalDecision;
  scopeHash: string;
  subjectHash: string;
  contractHash: string;
  reviewerIdentityEvidenceRef: string;
  issuedAtMs?: number;
  expiresAtMs?: number;
}): Promise<TaskApprovalRecord> {
  const issuedAtMs = input.issuedAtMs ?? Date.now();
  const expiresAtMs = input.expiresAtMs ?? issuedAtMs + TASK_APPROVAL_DEFAULT_TTL_MS;
  if (
    !ID_PATTERN.test(input.approvalId) ||
    !ID_PATTERN.test(input.taskId) ||
    !input.reviewerId.trim() ||
    !input.reviewerIdentityEvidenceRef.trim() ||
    (input.decision !== 'APPROVE' && input.decision !== 'REJECT') ||
    ![input.scopeHash, input.subjectHash, input.contractHash].every(validHash) ||
    !Number.isSafeInteger(issuedAtMs) ||
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs <= issuedAtMs ||
    expiresAtMs - issuedAtMs > TASK_APPROVAL_MAX_TTL_MS
  ) {
    throw new Error('approval-input-invalid');
  }
  const binding = {
    taskId: input.taskId,
    decision: input.decision,
    scopeHash: input.scopeHash,
    subjectHash: input.subjectHash,
    contractHash: input.contractHash,
  };
  const body = {
    schemaVersion: 1 as const,
    approvalId: input.approvalId,
    taskId: input.taskId,
    reviewerFingerprint: await sha256Hex(input.reviewerId),
    decision: input.decision,
    scopeHash: input.scopeHash,
    subjectHash: input.subjectHash,
    contractHash: input.contractHash,
    decisionFingerprint: await computeTaskApprovalFingerprint(binding),
    reviewerIdentityEvidenceHash: await sha256Hex(input.reviewerIdentityEvidenceRef),
    issuedAtMs,
    expiresAtMs,
    identityAssurance: 'RECORDED_NOT_VERIFIED' as const,
    grantsExecution: false as const,
  };
  return { ...body, approvalHash: await hashValue(body) };
}

export async function validateTaskApproval(
  approval: TaskApprovalRecord,
  expected: Partial<
    Pick<
      TaskApprovalRecord,
      'taskId' | 'decision' | 'scopeHash' | 'subjectHash' | 'contractHash'
    >
  > = {},
  asOfMs: number = approval?.issuedAtMs
): Promise<ApprovalValidation> {
  const issues: string[] = [];
  if (!approval || typeof approval !== 'object') {
    return {
      valid: false,
      bindingValid: false,
      identityVerified: false,
      grantsExecution: false,
      issues: ['approval-not-object'],
    };
  }
  const approvalKeys = new Set([
    'schemaVersion',
    'approvalId',
    'taskId',
    'reviewerFingerprint',
    'decision',
    'scopeHash',
    'subjectHash',
    'contractHash',
    'decisionFingerprint',
    'reviewerIdentityEvidenceHash',
    'issuedAtMs',
    'expiresAtMs',
    'approvalHash',
    'identityAssurance',
    'grantsExecution',
  ]);
  if (Object.keys(approval).some((key) => !approvalKeys.has(key))) {
    issues.push('approval-fields-invalid');
  }
  if (approval.schemaVersion !== TASK_LIFECYCLE_SCHEMA_VERSION) {
    issues.push('approval-schema-version-invalid');
  }
  const { approvalHash, ...body } = approval;
  if (!validHash(approvalHash) || approvalHash !== (await hashValue(body))) {
    issues.push('approval-hash-mismatch');
  }
  if (!ID_PATTERN.test(approval.approvalId)) issues.push('approval-id-invalid');
  if (!ID_PATTERN.test(approval.taskId)) issues.push('approval-task-id-invalid');
  for (const field of [
    approval.reviewerFingerprint,
    approval.scopeHash,
    approval.subjectHash,
    approval.contractHash,
    approval.decisionFingerprint,
    approval.reviewerIdentityEvidenceHash,
  ]) {
    if (!validHash(field)) issues.push('approval-binding-hash-invalid');
  }
  if (approval.decision !== 'APPROVE' && approval.decision !== 'REJECT') {
    issues.push('approval-decision-invalid');
  } else {
    const expectedFingerprint = await computeTaskApprovalFingerprint({
      taskId: approval.taskId,
      decision: approval.decision,
      scopeHash: approval.scopeHash,
      subjectHash: approval.subjectHash,
      contractHash: approval.contractHash,
    });
    if (approval.decisionFingerprint !== expectedFingerprint) {
      issues.push('approval-decision-fingerprint-mismatch');
    }
  }
  if (
    !Number.isSafeInteger(approval.issuedAtMs) ||
    !Number.isSafeInteger(approval.expiresAtMs) ||
    approval.expiresAtMs <= approval.issuedAtMs ||
    approval.expiresAtMs - approval.issuedAtMs > TASK_APPROVAL_MAX_TTL_MS
  ) {
    issues.push('approval-time-invalid');
  } else if (!Number.isSafeInteger(asOfMs) || asOfMs < approval.issuedAtMs) {
    issues.push('approval-not-yet-valid');
  } else if (asOfMs >= approval.expiresAtMs) {
    issues.push('approval-expired');
  }
  if (
    approval.identityAssurance !== 'RECORDED_NOT_VERIFIED' ||
    approval.grantsExecution !== false
  ) {
    issues.push('approval-trust-overstated');
  }
  for (const [key, value] of Object.entries(expected)) {
    if (value !== undefined && approval[key as keyof TaskApprovalRecord] !== value) {
      issues.push(`approval-binding-mismatch:${key}`);
    }
  }
  const bindingIssues = issues.filter(
    (issue) => issue !== 'approval-expired' && issue !== 'approval-not-yet-valid'
  );
  return {
    valid: issues.length === 0,
    bindingValid: bindingIssues.length === 0,
    identityVerified: false,
    grantsExecution: false,
    issues: [...new Set(issues)],
  };
}

export async function recordTaskApproval(
  snapshot: TaskLifecycleSnapshot,
  approval: TaskApprovalRecord,
  idempotencyKey: string,
  occurredAtMs?: number
): Promise<LifecycleMutationResult> {
  const audit = await auditTaskLifecycle(snapshot);
  if (!audit.valid) return { ok: false, reason: 'SNAPSHOT_INVALID', issues: audit.issues };
  if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
    return { ok: false, reason: 'INVALID_IDEMPOTENCY_KEY' };
  }
  const approvalRecord = { ...approval };
  const context: TaskEventContext = { approval: approvalRecord };
  const operationHash = await hashValue(
    operationShape('APPROVAL_RECORDED', snapshot.state, context)
  );
  const replay = replayResult(snapshot, idempotencyKey, operationHash);
  if (replay) return replay;

  if (snapshot.events.length >= MAX_EVENTS) return { ok: false, reason: 'EVENT_LIMIT_REACHED' };
  if (isTaskTerminal(snapshot.state) || !validHash(snapshot.bindings.contractHash)) {
    return { ok: false, reason: 'APPROVAL_INVALID', issues: ['approval-contract-unavailable'] };
  }
  const at = occurredAtMs ?? Date.now();
  const previousAtMs = snapshot.events.at(-1)?.occurredAtMs ?? 0;
  if (!Number.isSafeInteger(at) || at < 0 || at < previousAtMs) {
    return { ok: false, reason: 'INVALID_TIMESTAMP' };
  }
  const approvalValidation = await validateTaskApproval(
    approval,
    {
      taskId: snapshot.taskId,
      contractHash: snapshot.bindings.contractHash,
    },
    at
  );
  if (!approvalValidation.valid) {
    return {
      ok: false,
      reason: approvalValidation.issues.includes('approval-expired')
        ? 'APPROVAL_EXPIRED'
        : 'APPROVAL_INVALID',
      issues: approvalValidation.issues,
    };
  }
  if (
    snapshot.approvals.some(
      (recorded) =>
        recorded.approvalId === approval.approvalId ||
        recorded.approvalHash === approval.approvalHash
    )
  ) {
    return { ok: false, reason: 'APPROVAL_ALREADY_RECORDED' };
  }
  const event = await buildEvent({
    taskId: snapshot.taskId,
    sequence: snapshot.revision + 1,
    idempotencyKey,
    type: 'APPROVAL_RECORDED',
    fromState: snapshot.state,
    toState: snapshot.state,
    occurredAtMs: at,
    context,
    previousHash: snapshot.headHash,
  });
  return {
    ok: true,
    deduplicated: false,
    snapshot: await finalizeSnapshot({
      schemaVersion: 1,
      taskId: snapshot.taskId,
      state: snapshot.state,
      revision: snapshot.revision + 1,
      ...(snapshot.pausedFrom ? { pausedFrom: snapshot.pausedFrom } : {}),
      bindings: { ...snapshot.bindings },
      approvals: [...snapshot.approvals, approvalRecord],
      events: [...snapshot.events, event],
      headHash: event.eventHash,
    }),
  };
}

function applyTransitionBindings(
  current: TaskLifecycleBindings,
  toState: TaskState,
  context: TaskEventContext
): TaskLifecycleBindings {
  const next = { ...current };
  if (toState === 'CONTRACTED' && validHash(context.contractHash)) {
    next.contractHash = context.contractHash;
  }
  if (toState === 'PLANNED' && validHash(context.planHash)) {
    next.planHash = context.planHash;
  }
  if (toState === 'SHADOW_REVIEWED' && validHash(context.intentAlignmentHash)) {
    next.intentAlignmentHash = context.intentAlignmentHash;
  }
  if (
    toState === 'EVIDENCE_REVIEW' &&
    validHash(context.evidenceDecisionHash) &&
    (context.evidenceVerdict === 'PROVEN' || context.evidenceVerdict === 'UNPROVEN')
  ) {
    next.evidenceDecisionHash = context.evidenceDecisionHash;
    next.evidenceVerdict = context.evidenceVerdict;
  }
  return next;
}

export async function auditTaskLifecycle(
  snapshot: TaskLifecycleSnapshot,
  options: { expectedHeadHash?: string } = {}
): Promise<TaskAuditReport> {
  const issues: string[] = [];
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      valid: false,
      issues: ['snapshot-not-object'],
      reconstructedState: null,
      revision: 0,
      headHash: '',
      approvalCount: 0,
      externalAnchorRequired: true,
      externalAnchorVerified: false,
      executionAuthorized: false,
    };
  }
  if (snapshot.schemaVersion !== TASK_LIFECYCLE_SCHEMA_VERSION) {
    issues.push('snapshot-schema-version-invalid');
  }
  if (!ID_PATTERN.test(snapshot.taskId)) issues.push('task-id-invalid');
  const events = Array.isArray(snapshot.events) ? snapshot.events : [];
  if (events.length === 0 || events.length > MAX_EVENTS) issues.push('event-count-invalid');

  let state: TaskState | null = null;
  let pausedFrom: TaskState | undefined;
  let headHash = TASK_EVENT_GENESIS_HASH;
  let bindings: TaskLifecycleBindings = {};
  let previousAtMs = -1;
  const approvals: TaskApprovalRecord[] = [];
  const approvalIds = new Set<string>();
  const approvalHashes = new Set<string>();
  const idempotencyKeys = new Set<string>();

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || typeof event !== 'object') {
      issues.push(`event-${index + 1}-malformed`);
      continue;
    }
    if (event.schemaVersion !== TASK_LIFECYCLE_SCHEMA_VERSION) {
      issues.push(`event-${index + 1}-schema-version-invalid`);
    }
    if (event.sequence !== index + 1) issues.push(`event-${index + 1}-sequence-invalid`);
    if (event.taskId !== snapshot.taskId) issues.push(`event-${index + 1}-task-mismatch`);
    if (!IDEMPOTENCY_PATTERN.test(event.idempotencyKey)) {
      issues.push(`event-${index + 1}-idempotency-invalid`);
    } else if (idempotencyKeys.has(event.idempotencyKey)) {
      issues.push(`event-${index + 1}-idempotency-duplicate`);
    }
    idempotencyKeys.add(event.idempotencyKey);
    if (
      !Number.isSafeInteger(event.occurredAtMs) ||
      event.occurredAtMs < 0 ||
      event.occurredAtMs < previousAtMs
    ) {
      issues.push(`event-${index + 1}-timestamp-invalid`);
    } else {
      previousAtMs = event.occurredAtMs;
    }
    const contextIsValid =
      Boolean(event.context) && typeof event.context === 'object' && !Array.isArray(event.context);
    if (!contextIsValid) issues.push(`event-${index + 1}-context-invalid`);
    const context = contextIsValid ? event.context : {};
    if (
      (event.type === 'TASK_RECEIVED' ||
        event.type === 'STATE_TRANSITION' ||
        event.type === 'APPROVAL_RECORDED') &&
      isTaskState(event.toState)
    ) {
      const allowedKeys = allowedContextKeys(event.type, event.toState);
      if (Object.keys(context).some((key) => !allowedKeys.has(key))) {
        issues.push(`event-${index + 1}-context-fields-invalid`);
      }
    }
    if (
      context.reasonCode !== undefined &&
      sanitizeReason(context.reasonCode) !== context.reasonCode
    ) {
      issues.push(`event-${index + 1}-reason-code-invalid`);
    }
    if (event.previousHash !== headHash) issues.push(`event-${index + 1}-previous-hash-mismatch`);
    const expectedEventId = (
      await sha256Hex(`${snapshot.taskId}\u0000${event.idempotencyKey}`)
    ).slice(0, 32);
    if (event.eventId !== expectedEventId) issues.push(`event-${index + 1}-id-invalid`);
    const { eventHash: recordedHash, ...withoutHash } = event;
    if (!validHash(recordedHash) || recordedHash !== (await eventHash(withoutHash))) {
      issues.push(`event-${index + 1}-hash-mismatch`);
    }
    const expectedOperationHash = await hashValue(
      operationShape(event.type, event.toState, context)
    );
    if (event.operationHash !== expectedOperationHash) {
      issues.push(`event-${index + 1}-operation-hash-mismatch`);
    }

    if (index === 0) {
      if (
        event.type !== 'TASK_RECEIVED' ||
        event.fromState !== null ||
        event.toState !== 'RECEIVED' ||
        Object.keys(context).length !== 0
      ) {
        issues.push('genesis-event-invalid');
      } else {
        state = 'RECEIVED';
      }
    } else if (event.type === 'STATE_TRANSITION') {
      if (!state || event.fromState !== state || !canTaskTransition(state, event.toState)) {
        issues.push(`event-${index + 1}-transition-invalid`);
      } else {
        const resuming = state === 'PAUSED' && event.toState !== 'CANCELLED';
        if (
          !resuming &&
          event.toState === 'CONTRACTED' &&
          !validHash(context.contractHash)
        ) {
          issues.push(`event-${index + 1}-contract-binding-missing`);
        }
        if (!resuming && event.toState === 'PLANNED' && !validHash(context.planHash)) {
          issues.push(`event-${index + 1}-plan-binding-missing`);
        }
        if (
          !resuming &&
          event.toState === 'SHADOW_REVIEWED' &&
          !validHash(context.intentAlignmentHash)
        ) {
          issues.push(`event-${index + 1}-alignment-binding-missing`);
        }
        if (
          !resuming &&
          event.toState === 'EVIDENCE_REVIEW' &&
          (!validHash(context.evidenceDecisionHash) ||
            (context.evidenceVerdict !== 'PROVEN' &&
              context.evidenceVerdict !== 'UNPROVEN'))
        ) {
          issues.push(`event-${index + 1}-evidence-binding-missing`);
        }
        if (
          event.toState === 'CLOSED' &&
          (bindings.evidenceVerdict !== 'PROVEN' ||
            !validHash(bindings.evidenceDecisionHash))
        ) {
          issues.push(`event-${index + 1}-close-without-proven-evidence`);
        }
        if (event.toState === 'PAUSED') pausedFrom = state;
        else if (state === 'PAUSED' && event.toState !== 'CANCELLED') {
          if (!pausedFrom || event.toState !== pausedFrom) {
            issues.push(`event-${index + 1}-resume-target-invalid`);
          }
          pausedFrom = undefined;
        } else if (event.toState === 'CANCELLED' || event.toState === 'NEEDS_REVIEW') {
          pausedFrom = undefined;
        }
        bindings = applyTransitionBindings(bindings, event.toState, context);
        state = event.toState;
      }
    } else if (event.type === 'APPROVAL_RECORDED') {
      if (
        !state ||
        isTaskTerminal(state) ||
        event.fromState !== state ||
        event.toState !== state ||
        !context.approval ||
        !validHash(bindings.contractHash)
      ) {
        issues.push(`event-${index + 1}-approval-event-invalid`);
      } else {
        const approval = context.approval;
        const validation = await validateTaskApproval(
          approval,
          {
            taskId: snapshot.taskId,
            contractHash: bindings.contractHash,
          },
          event.occurredAtMs
        );
        if (!validation.valid) issues.push(`event-${index + 1}-approval-invalid`);
        if (
          approvalIds.has(approval.approvalId) ||
          approvalHashes.has(approval.approvalHash)
        ) {
          issues.push(`event-${index + 1}-approval-duplicate`);
        }
        if (validation.valid) {
          approvals.push(approval);
          approvalIds.add(approval.approvalId);
          approvalHashes.add(approval.approvalHash);
        }
      }
    } else {
      issues.push(`event-${index + 1}-type-invalid`);
    }
    headHash = typeof recordedHash === 'string' ? recordedHash : '';
  }

  if (!isTaskState(snapshot.state) || snapshot.state !== state) {
    issues.push('snapshot-state-mismatch');
  }
  if (snapshot.revision !== events.length) issues.push('snapshot-revision-mismatch');
  if (snapshot.headHash !== headHash) issues.push('snapshot-head-hash-mismatch');
  if (snapshot.pausedFrom !== pausedFrom) issues.push('snapshot-paused-from-mismatch');
  if (
    !snapshot.bindings ||
    typeof snapshot.bindings !== 'object' ||
    JSON.stringify(canonicalize(snapshot.bindings)) !== JSON.stringify(canonicalize(bindings))
  ) {
    issues.push('snapshot-bindings-mismatch');
  }
  const snapshotApprovals = Array.isArray(snapshot.approvals) ? snapshot.approvals : [];
  if (!Array.isArray(snapshot.approvals)) issues.push('snapshot-approvals-invalid');
  if (
    JSON.stringify(snapshotApprovals.map((approval) => approval?.approvalHash)) !==
    JSON.stringify(approvals.map((approval) => approval.approvalHash))
  ) {
    issues.push('snapshot-approvals-mismatch');
  }
  const { snapshotHash: recordedSnapshotHash, ...snapshotBody } = snapshot;
  if (
    !validHash(recordedSnapshotHash) ||
    recordedSnapshotHash !== (await snapshotHash(snapshotBody))
  ) {
    issues.push('snapshot-hash-mismatch');
  }
  const externalAnchorVerified =
    options.expectedHeadHash !== undefined &&
    validHash(options.expectedHeadHash) &&
    options.expectedHeadHash === headHash;
  if (options.expectedHeadHash !== undefined) {
    if (!validHash(options.expectedHeadHash)) issues.push('external-anchor-invalid');
    else if (options.expectedHeadHash !== headHash) issues.push('external-anchor-mismatch');
  }

  return {
    valid: issues.length === 0,
    issues: [...new Set(issues)],
    reconstructedState: state,
    revision: events.length,
    headHash,
    approvalCount: approvals.length,
    externalAnchorRequired: true,
    externalAnchorVerified,
    executionAuthorized: false,
  };
}

export function serializeTaskLifecycle(snapshot: TaskLifecycleSnapshot): string {
  return JSON.stringify(snapshot);
}

async function rebuildProjectionFromEvents(
  events: TaskLifecycleEvent[]
): Promise<TaskLifecycleSnapshot | null> {
  const first = events[0];
  if (!first || typeof first.taskId !== 'string') return null;
  let state: TaskState = 'RECEIVED';
  let pausedFrom: TaskState | undefined;
  let bindings: TaskLifecycleBindings = {};
  const approvals: TaskApprovalRecord[] = [];

  for (const event of events.slice(1)) {
    if (!event || typeof event !== 'object') continue;
    const context =
      event.context && typeof event.context === 'object' && !Array.isArray(event.context)
        ? event.context
        : {};
    if (event.type === 'STATE_TRANSITION' && isTaskState(event.toState)) {
      if (event.toState === 'PAUSED') pausedFrom = state;
      else if (state === 'PAUSED' && event.toState !== 'CANCELLED') pausedFrom = undefined;
      else if (event.toState === 'CANCELLED' || event.toState === 'NEEDS_REVIEW') {
        pausedFrom = undefined;
      }
      bindings = applyTransitionBindings(bindings, event.toState, context);
      state = event.toState;
    } else if (event.type === 'APPROVAL_RECORDED' && context.approval) {
      approvals.push(context.approval);
    }
  }
  const head = events.at(-1)?.eventHash;
  if (typeof head !== 'string') return null;
  return finalizeSnapshot({
    schemaVersion: 1,
    taskId: first.taskId,
    state,
    revision: events.length,
    ...(pausedFrom ? { pausedFrom } : {}),
    bindings,
    approvals,
    events,
    headHash: head,
  });
}

export async function recoverTaskLifecycle(
  serialized: string
): Promise<
  | {
      ok: true;
      snapshot: TaskLifecycleSnapshot;
      audit: TaskAuditReport;
      projectionRebuilt: boolean;
    }
  | { ok: false; issues: string[] }
> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return { ok: false, issues: ['snapshot-json-invalid'] };
  }
  const snapshot = parsed as TaskLifecycleSnapshot;
  const initialAudit = await auditTaskLifecycle(snapshot);
  if (initialAudit.valid) {
    return {
      ok: true,
      snapshot: immutableSnapshot(snapshot),
      audit: initialAudit,
      projectionRebuilt: false,
    };
  }

  // The journal is authoritative after an interrupted projection write. Only a
  // completely valid hash chain is accepted; broken event content never heals.
  const events = Array.isArray(snapshot?.events) ? snapshot.events : [];
  const rebuilt = await rebuildProjectionFromEvents(events);
  if (!rebuilt) return { ok: false, issues: initialAudit.issues };
  const rebuiltAudit = await auditTaskLifecycle(rebuilt);
  if (!rebuiltAudit.valid) return { ok: false, issues: rebuiltAudit.issues };
  return { ok: true, snapshot: rebuilt, audit: rebuiltAudit, projectionRebuilt: true };
}

async function requireSnapshot(result: LifecycleMutationResult): Promise<TaskLifecycleSnapshot> {
  if (!result.ok) throw new Error(result.reason);
  return result.snapshot;
}

/** Build the advisory lifecycle projection from already-produced hashes. */
export async function buildShadowTaskLifecycle(input: {
  taskId: string;
  contractHash: string;
  planHash: string;
  intentAlignmentHash: string;
  evidenceDecisionHash: string;
  evidenceVerdict: EvidenceDecisionVerdict;
  occurredAtMs?: number;
}): Promise<TaskLifecycleReport> {
  const at = input.occurredAtMs ?? Date.now();
  let snapshot = await requireSnapshot(
    await createTaskLifecycle({
      taskId: input.taskId,
      idempotencyKey: 'lifecycle-received',
      occurredAtMs: at,
    })
  );
  snapshot = await requireSnapshot(
    await transitionTaskLifecycle(snapshot, {
      toState: 'CONTRACTED',
      idempotencyKey: 'lifecycle-contracted',
      occurredAtMs: at,
      context: { contractHash: input.contractHash },
    })
  );
  snapshot = await requireSnapshot(
    await transitionTaskLifecycle(snapshot, {
      toState: 'PLANNED',
      idempotencyKey: 'lifecycle-planned',
      occurredAtMs: at,
      context: { planHash: input.planHash },
    })
  );
  snapshot = await requireSnapshot(
    await transitionTaskLifecycle(snapshot, {
      toState: 'SHADOW_REVIEWED',
      idempotencyKey: 'lifecycle-shadow-reviewed',
      occurredAtMs: at,
      context: { intentAlignmentHash: input.intentAlignmentHash },
    })
  );
  snapshot = await requireSnapshot(
    await transitionTaskLifecycle(snapshot, {
      toState: 'EVIDENCE_REVIEW',
      idempotencyKey: 'lifecycle-evidence-review',
      occurredAtMs: at,
      context: {
        evidenceDecisionHash: input.evidenceDecisionHash,
        evidenceVerdict: input.evidenceVerdict,
      },
    })
  );
  snapshot = await requireSnapshot(
    await transitionTaskLifecycle(snapshot, {
      toState: input.evidenceVerdict === 'PROVEN' ? 'CLOSED' : 'NEEDS_REVIEW',
      idempotencyKey:
        input.evidenceVerdict === 'PROVEN'
          ? 'lifecycle-closed'
          : 'lifecycle-needs-review',
      occurredAtMs: at,
      context:
        input.evidenceVerdict === 'PROVEN'
          ? {}
          : { reasonCode: 'EVIDENCE_UNPROVEN' },
    })
  );
  return {
    schemaVersion: 1,
    shadow: true,
    advisory: true,
    executionAuthorized: false,
    runnerStatePresent: false,
    snapshot,
    audit: await auditTaskLifecycle(snapshot),
  };
}

/** إثبات ربط دورة الحياة بملف مهمة تشغيل فعلي (الموجة 4). */
export interface TaskLifecycleLinkageProof {
  verified: true;
  /** بصمة الملف كما حُسبت من الكائن الفعلي ومُطابقت مع المُدخلة. */
  dossierHash: string;
  taskId: string;
  contractHash: string;
}

export interface LinkedTaskLifecycleReport extends TaskLifecycleReport {
  linkage: TaskLifecycleLinkageProof;
}

/**
 * دورة حياة مربوطة بمثبت: تُبنى سلسلة الظل نفسها، لكن فقط بعد التحقق أن
 * `dossier` هو ملف مهمة هذا التشغيل فعلًا — بصمته المُعاد حسابها تطابق
 * `dossierHash`، ومعرّفه وعقدُه يطابقان مدخلات الباني. أي اختلاف يرمي
 * `linkage-unproven` (المتصل يرجع لباني الظل ويُعلن ذلك).
 *
 * هذا إثبات سلامة ربط داخل العملية الواحدة (نفس الكائنات المنتجة في هذا
 * التشغيل) — لا مصدر خارجي ولا سلطة تنفيذ: التقرير يبقى
 * `shadow/advisory` بلا `RUNNING`، تمامًا كسابقه.
 */
export async function buildLinkedTaskLifecycle(input: {
  taskId: string;
  contractHash: string;
  planHash: string;
  intentAlignmentHash: string;
  evidenceDecisionHash: string;
  evidenceVerdict: EvidenceDecisionVerdict;
  dossier: TaskDossier;
  dossierHash: string;
  occurredAtMs?: number;
}): Promise<LinkedTaskLifecycleReport> {
  if (!HASH_PATTERN.test(input.dossierHash)) throw new Error('linkage-unproven');
  if (input.dossier.taskId !== input.taskId) throw new Error('linkage-unproven');
  if (input.dossier.contractHash !== input.contractHash) throw new Error('linkage-unproven');
  const recomputed = await hashTaskLifecycleBinding(input.dossier);
  if (recomputed !== input.dossierHash) throw new Error('linkage-unproven');
  const report = await buildShadowTaskLifecycle({
    taskId: input.taskId,
    contractHash: input.contractHash,
    planHash: input.planHash,
    intentAlignmentHash: input.intentAlignmentHash,
    evidenceDecisionHash: input.evidenceDecisionHash,
    evidenceVerdict: input.evidenceVerdict,
    occurredAtMs: input.occurredAtMs,
  });
  return {
    ...report,
    linkage: {
      verified: true,
      dossierHash: input.dossierHash,
      taskId: input.taskId,
      contractHash: input.contractHash,
    },
  };
}
