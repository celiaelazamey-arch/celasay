import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_CHECKPOINT_TTL_MS, createPendingDriveStep, openPendingDriveStep } from '@/lib/agentToolCheckpoint';

const user = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const anotherTask = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const key = '783b84f54eac3a908b1d9efc2a469d1e424bf2c3adf551b08d02f75cbed961af';
beforeEach(() => vi.stubEnv('AGENT_CHECKPOINT_KEY', key));
afterEach(() => vi.unstubAllEnvs());
describe('pending Drive step envelope (not authorization or replay prevention)', () => {
  it('binds a unique encrypted step to a user and task', () => {
    const first = createPendingDriveStep(user, task, 1000);
    const second = createPendingDriveStep(user, task, 1000);
    expect(first).not.toBe(second);
    expect(first).not.toContain(user);
    expect(openPendingDriveStep(first, user, task, 1001)).toMatchObject({
      userId: user, taskId: task, tool: 'list_drive_workspace_files', args: {}, issuedAt: 1000,
    });
    expect(openPendingDriveStep(first, other, task, 1001)).toBeNull();
    expect(openPendingDriveStep(first, user, anotherTask, 1001)).toBeNull();
  });
  it('rejects tampering, invalid encodings, future issue times and expired checkpoints', () => {
    const value = createPendingDriveStep(user, task, 1000);
    const pieces = value.split('.');
    pieces[2] = `${pieces[2][0] === 'A' ? 'B' : 'A'}${pieces[2].slice(1)}`;
    expect(openPendingDriveStep(pieces.join('.'), user, task, 1001)).toBeNull();
    expect(openPendingDriveStep(`${value}.extra`, user, task, 1001)).toBeNull();
    expect(openPendingDriveStep(value, user, task, 999)).toBeNull();
    expect(openPendingDriveStep(value, user, task, 1000 + AGENT_CHECKPOINT_TTL_MS)).toBeNull();
  });
  it('fails closed with missing, invalid or different keys', () => {
    const value = createPendingDriveStep(user, task, 1000);
    vi.stubEnv('AGENT_CHECKPOINT_KEY', '');
    expect(() => createPendingDriveStep(user, task, 1000)).toThrow('agent-checkpoint-unavailable');
    expect(openPendingDriveStep(value, user, task, 1001)).toBeNull();
    vi.stubEnv('AGENT_CHECKPOINT_KEY', 'f'.repeat(64));
    expect(openPendingDriveStep(value, user, task, 1001)).toBeNull();
    vi.stubEnv('AGENT_CHECKPOINT_KEY', key);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', key);
    expect(() => createPendingDriveStep(user, task, 1000)).toThrow('agent-checkpoint-unavailable');
  });
});

it('encrypts output bound to its exact step and rejects tampering', async () => {
  const { sealPendingDriveOutput, openPendingDriveOutput } = await import('@/lib/agentToolCheckpoint');
  const token = createPendingDriveStep(user, task, 1000);
  const step = openPendingDriveStep(token, user, task, 1001)!;
  const output = '{"files":[{"name":"private.txt"}]}';
  const sealed = sealPendingDriveOutput(step, output);
  expect(sealed).not.toContain('private.txt');
  expect(openPendingDriveOutput(step, sealed)).toBe(output);
  expect(openPendingDriveOutput({ ...step, stepId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }, sealed)).toBeNull();
  const parts = sealed.split('.'); parts[2] = `${parts[2][0] === 'A' ? 'B' : 'A'}${parts[2].slice(1)}`;
  expect(openPendingDriveOutput(step, parts.join('.'))).toBeNull();
  expect(() => sealPendingDriveOutput(step, 'x'.repeat(4001))).toThrow('agent-output-invalid');
});

it('encrypts bounded pending context and rejects altered, cross-step or credential fields', async () => {
  const { sealPendingDriveContext, openPendingDriveContext } = await import('@/lib/agentToolCheckpoint');
  const step = openPendingDriveStep(createPendingDriveStep(user, task, 1000), user, task, 1001)!;
  const context = { version: 1 as const, messages: [{ role: 'user' as const, content: 'context preview' }],
    pendingTool: { id: step.stepId, name: 'list_drive_workspace_files' as const, args: {} },
    executedSteps: 1, fingerprints: ['read_file:{}'], inspectedTools: ['read_file'] };
  const sealed = sealPendingDriveContext(step, context);
  expect(sealed).not.toContain('context preview');
  expect(openPendingDriveContext(step, sealed)).toEqual(context);
  expect(openPendingDriveContext({ ...step, userId: other }, sealed)).toBeNull();
  const parts = sealed.split('.'); parts[2] = `${parts[2][0] === 'A' ? 'B' : 'A'}${parts[2].slice(1)}`;
  expect(openPendingDriveContext(step, parts.join('.'))).toBeNull();
  expect(() => sealPendingDriveContext(step, { ...context, apiKey: 'not allowed' } as typeof context)).toThrow('agent-context-invalid');
  expect(() => sealPendingDriveContext(step, { ...context, executedSteps: 5 })).toThrow('agent-context-invalid');
});
