import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPendingDriveStep } from '@/lib/agentToolCheckpoint';
import { claimPendingDriveStep, decidePendingDriveStep, finishPendingDriveStep } from '@/lib/agentPendingStepStore';
const user = '11111111-1111-4111-8111-111111111111';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.stubEnv('AGENT_CHECKPOINT_KEY', '783b84f54eac3a908b1d9efc2a469d1e424bf2c3adf551b08d02f75cbed961af');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-fixture');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it('verifies user and task binding before calling the decision RPC', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json('consumed')); vi.stubGlobal('fetch', fetcher);
  const checkpoint = createPendingDriveStep(user, task);
  expect(await decidePendingDriveStep({ authenticatedUserId: other, taskId: task, checkpoint, decision: 'allow' })).toEqual({ status: 'invalid' });
  expect(fetcher).not.toHaveBeenCalled();
  const result = await decidePendingDriveStep({ authenticatedUserId: user, taskId: task, checkpoint, decision: 'allow' });
  expect(result.status).toBe('consumed');
  const body = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(body).toMatchObject({ p_user_id: user, p_task_id: task, p_decision: 'allow' });
  expect(body.p_step_id).toMatch(/^[0-9a-f-]{36}$/);
});
it('propagates conflicts and fails closed on upstream or unexpected responses', async () => {
  const checkpoint = createPendingDriveStep(user, task);
  const input = { authenticatedUserId: user, taskId: task, checkpoint, decision: 'reject' as const };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json('conflict')).mockResolvedValueOnce(Response.json('consumed')).mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  expect(await decidePendingDriveStep(input)).toEqual({ status: 'conflict' });
  await expect(decidePendingDriveStep(input)).rejects.toThrow('agent-checkpoint-store-invalid-response');
  await expect(decidePendingDriveStep(input)).rejects.toThrow('agent-checkpoint-store-unavailable');
});

it('claims one lease and fences retries and completion responses', async () => {
  const checkpoint = createPendingDriveStep(user, task);
  const input = { authenticatedUserId: user, taskId: task, checkpoint };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json('claimed'))
    .mockResolvedValueOnce(Response.json('retryable_failed'))
    .mockResolvedValueOnce(Response.json('busy'))
    .mockResolvedValueOnce(Response.json('completed'));
  vi.stubGlobal('fetch', fetcher);
  const claim = await claimPendingDriveStep(input);
  expect(claim.status).toBe('claimed');
  if (claim.status !== 'claimed') throw new Error('expected claim');
  expect(await finishPendingDriveStep({ ...input, leaseId: claim.leaseId, succeeded: false })).toBe('retryable_failed');
  expect((await claimPendingDriveStep(input)).status).toBe('busy');
  await expect(finishPendingDriveStep({ ...input, leaseId: claim.leaseId, succeeded: false })).rejects.toThrow('agent-checkpoint-store-invalid-response');
  expect((await claimPendingDriveStep({ ...input, authenticatedUserId: other })).status).toBe('invalid');
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it('commits encrypted output and reloads it without a second tool call', async () => {
  const { loadPendingDriveOutput } = await import('@/lib/agentPendingStepStore');
  const checkpoint = createPendingDriveStep(user, task);
  const input = { authenticatedUserId: user, taskId: task, checkpoint };
  const leaseId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  let stored = '';
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/finish_pending_drive_step')) {
      const data = JSON.parse(String(init.body)); stored = data.p_result_ciphertext;
      return Response.json('tool_completed');
    }
    if (url.endsWith('/load_pending_drive_step_result')) return Response.json({ status: 'ready', result_ciphertext: stored });
    throw new Error('unexpected call');
  });
  vi.stubGlobal('fetch', fetcher);
  expect(await finishPendingDriveStep({ ...input, leaseId, succeeded: true, output: 'private file' })).toBe('tool_completed');
  expect(stored).not.toContain('private file');
  expect(await loadPendingDriveOutput(input)).toEqual({ status: 'ready', output: 'private file' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('stores and loads a sealed bounded context only after a verified step', async () => {
  const { registerPendingDriveContext, loadPendingDriveContext } = await import('@/lib/agentPendingStepStore');
  const { openPendingDriveStep } = await import('@/lib/agentToolCheckpoint');
  const checkpoint = createPendingDriveStep(user, task);
  const step = openPendingDriveStep(checkpoint, user, task)!;
  const context = { version: 1 as const, messages: [{ role: 'user' as const, content: 'private context' }],
    pendingTool: { id: step.stepId, name: 'list_drive_workspace_files' as const, args: {} },
    executedSteps: 0, fingerprints: [], inspectedTools: [] };
  const input = { authenticatedUserId: user, taskId: task, checkpoint };
  let stored = '';
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/register_pending_drive_context')) { stored = JSON.parse(String(init.body)).p_ciphertext; return Response.json('registered'); }
    if (url.endsWith('/load_pending_drive_context')) return Response.json({ status: 'ready', context_ciphertext: stored });
    throw new Error('unexpected');
  });
  vi.stubGlobal('fetch', fetcher);
  expect(await registerPendingDriveContext({ ...input, context })).toBe('registered');
  expect(stored).not.toContain('private context');
  expect(await loadPendingDriveContext(input)).toEqual({ status: 'ready', context });
  expect(await loadPendingDriveContext({ ...input, authenticatedUserId: other })).toEqual({ status: 'invalid' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
