import { buildHeaders } from '@/app/api/supabase/route';
import { TASK_UUID } from '@/lib/agentTaskStore';
import { openPendingDriveStep, openPendingDriveOutput, sealPendingDriveOutput, openPendingDriveContext, sealPendingDriveContext, type PendingDriveContext, type PendingDriveStep } from '@/lib/agentToolCheckpoint';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';

export type PendingDecisionResult =
  | { status: 'consumed' | 'rejected'; step: PendingDriveStep }
  | { status: 'invalid' | 'expired' | 'unavailable' | 'conflict' | 'capacity' };

/**
 * Server-only primitive. `authenticatedUserId` MUST come from requireUser, not
 * the request body. A verified envelope is not authorization to call Google;
 * a future resume path must recheck policy and task state in the guarded executor.
 * Decision consumption precedes network work. A lease can later be reclaimed,
 * but loop context is not yet persisted or restored.
 */
export async function decidePendingDriveStep(params: {
  authenticatedUserId: string; taskId: string; checkpoint: string; decision: 'allow' | 'reject';
}): Promise<PendingDecisionResult> {
  if (params.decision !== 'allow' && params.decision !== 'reject') return { status: 'invalid' };
  const step = openPendingDriveStep(params.checkpoint, params.authenticatedUserId, params.taskId);
  if (!step) return { status: 'invalid' };
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) throw new Error('agent-checkpoint-store-unavailable');
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const response = await fetch(`${url}/rest/v1/rpc/decide_pending_drive_step`, {
    method: 'POST', headers: buildHeaders(key),
    body: JSON.stringify({ p_user_id: params.authenticatedUserId, p_task_id: params.taskId,
      p_step_id: step.stepId, p_expires_ms: step.expiresAt, p_decision: params.decision }),
    redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('agent-checkpoint-store-unavailable');
  const result: unknown = await response.json();
  if (result === 'consumed' && params.decision === 'allow') return { status: result, step };
  if (result === 'rejected' && params.decision === 'reject') return { status: result, step };
  if (result === 'conflict' || result === 'unavailable' || result === 'expired' || result === 'capacity') return { status: result };
  throw new Error('agent-checkpoint-store-invalid-response');
}

/**
 * A single live lease can update the stored status. Leases do not cancel an
 * already-running network request; callers must use the guarded read-only tool.
 * The tool output can be stored, but the model loop is not yet restored.
 */
export async function claimPendingDriveStep(params: {
  authenticatedUserId: string; taskId: string; checkpoint: string;
}): Promise<
  | { status: 'claimed'; step: PendingDriveStep; leaseId: string }
  | { status: 'invalid' | 'unavailable' | 'expired' | 'conflict' | 'busy' | 'permission_required' | 'result_ready' }
> {
  const step = openPendingDriveStep(params.checkpoint, params.authenticatedUserId, params.taskId);
  if (!step) return { status: 'invalid' };
  const leaseId = crypto.randomUUID();
  const result = await checkpointRpc('claim_pending_drive_step', {
    p_user_id: params.authenticatedUserId, p_task_id: params.taskId, p_step_id: step.stepId, p_lease_id: leaseId,
  });
  if (result === 'claimed') return { status: result, step, leaseId };
  if (result === 'invalid' || result === 'unavailable' || result === 'expired' || result === 'conflict' || result === 'busy' || result === 'permission_required' || result === 'result_ready') return { status: result };
  throw new Error('agent-checkpoint-store-invalid-response');
}

/** Atomically store encrypted tool output under the current lease, or mark failure retryable. */
export async function finishPendingDriveStep(params: {
  authenticatedUserId: string; taskId: string; checkpoint: string; leaseId: string; succeeded: boolean; output?: string;
}): Promise<'tool_completed' | 'retryable_failed' | 'invalid' | 'unavailable' | 'conflict'> {
  const step = openPendingDriveStep(params.checkpoint, params.authenticatedUserId, params.taskId);
  if (!step || !TASK_UUID.test(params.leaseId) || typeof params.succeeded !== 'boolean') return 'invalid';
  if ((params.succeeded && typeof params.output !== 'string') || (!params.succeeded && params.output !== undefined)) return 'invalid';
  const sealed = params.succeeded ? sealPendingDriveOutput(step, params.output!) : null;
  const result = await checkpointRpc('finish_pending_drive_step', {
    p_user_id: params.authenticatedUserId, p_task_id: params.taskId, p_step_id: step.stepId,
    p_lease_id: params.leaseId, p_succeeded: params.succeeded, p_result_ciphertext: sealed,
  });
  if ((result === 'tool_completed' && params.succeeded) || (result === 'retryable_failed' && !params.succeeded) ||
      result === 'invalid' || result === 'unavailable' || result === 'conflict') return result;
  throw new Error('agent-checkpoint-store-invalid-response');
}

async function checkpointRpc(name: 'claim_pending_drive_step' | 'finish_pending_drive_step' | 'load_pending_drive_step_result' | 'register_pending_drive_context' | 'load_pending_drive_context', body: object): Promise<unknown> {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) throw new Error('agent-checkpoint-store-unavailable');
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: buildHeaders(key), body: JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('agent-checkpoint-store-unavailable');
  return response.json();
}

/** Load previously committed output, without re-invoking Drive. */
export async function loadPendingDriveOutput(params: {
  authenticatedUserId: string; taskId: string; checkpoint: string;
}): Promise<{ status: 'ready'; output: string } | { status: 'invalid' | 'unavailable' | 'expired' | 'not_ready' }> {
  const step = openPendingDriveStep(params.checkpoint, params.authenticatedUserId, params.taskId);
  if (!step) return { status: 'invalid' };
  const result = await checkpointRpc('load_pending_drive_step_result', {
    p_user_id: params.authenticatedUserId, p_task_id: params.taskId, p_step_id: step.stepId,
  });
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('agent-checkpoint-store-invalid-response');
  const value = result as Record<string, unknown>;
  if (value.status === 'ready' && typeof value.result_ciphertext === 'string') {
    const output = openPendingDriveOutput(step, value.result_ciphertext);
    if (output === null) throw new Error('agent-checkpoint-store-invalid-response');
    return { status: 'ready', output };
  }
  if (value.status === 'invalid' || value.status === 'unavailable' || value.status === 'expired' || value.status === 'not_ready') return { status: value.status };
  throw new Error('agent-checkpoint-store-invalid-response');
}

/** Store only a redacted, bounded, encrypted context; not yet wired to the loop. */
export async function registerPendingDriveContext(params: {
  authenticatedUserId: string; taskId: string; checkpoint: string; context: PendingDriveContext;
}): Promise<'registered' | 'invalid' | 'unavailable' | 'expired' | 'conflict' | 'capacity'> {
  const step = openPendingDriveStep(params.checkpoint, params.authenticatedUserId, params.taskId);
  if (!step) return 'invalid';
  const ciphertext = sealPendingDriveContext(step, params.context);
  const result = await checkpointRpc('register_pending_drive_context', {
    p_user_id: params.authenticatedUserId, p_task_id: params.taskId, p_step_id: step.stepId,
    p_expires_ms: step.expiresAt, p_ciphertext: ciphertext,
  });
  if (result === 'registered' || result === 'invalid' || result === 'unavailable' || result === 'expired' || result === 'conflict' || result === 'capacity') return result;
  throw new Error('agent-checkpoint-store-invalid-response');
}

/** Reads require an active owned task, an allow decision, and current policy. */
export async function loadPendingDriveContext(params: {
  authenticatedUserId: string; taskId: string; checkpoint: string;
}): Promise<{ status: 'ready'; context: PendingDriveContext } | { status: 'invalid' | 'unavailable' | 'expired' }> {
  const step = openPendingDriveStep(params.checkpoint, params.authenticatedUserId, params.taskId);
  if (!step) return { status: 'invalid' };
  const result = await checkpointRpc('load_pending_drive_context', {
    p_user_id: params.authenticatedUserId, p_task_id: params.taskId, p_step_id: step.stepId,
  });
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('agent-checkpoint-store-invalid-response');
  const value = result as Record<string, unknown>;
  if (value.status === 'ready' && typeof value.context_ciphertext === 'string') {
    const context = openPendingDriveContext(step, value.context_ciphertext);
    if (!context) throw new Error('agent-checkpoint-store-invalid-response');
    return { status: 'ready', context };
  }
  if (value.status === 'invalid' || value.status === 'unavailable' || value.status === 'expired') return { status: value.status };
  throw new Error('agent-checkpoint-store-invalid-response');
}
