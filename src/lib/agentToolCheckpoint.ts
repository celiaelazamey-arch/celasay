import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { TASK_UUID } from '@/lib/agentTaskStore';
import { parseStrict32ByteKey } from '@/lib/tokenEncryption';

/**
 * Authenticated envelope for a single pending Drive step, not an authorization
 * grant and not a complete loop snapshot. Consumption/replay control must be
 * enforced by a transactional server-side store before this can be used to resume.
 */
export interface PendingDriveStep {
  version: 1;
  userId: string;
  taskId: string;
  stepId: string;
  tool: 'list_drive_workspace_files';
  args: Record<string, never>;
  issuedAt: number;
  expiresAt: number;
}

export const AGENT_CHECKPOINT_TTL_MS = 10 * 60_000;
const AAD = Buffer.from('celasay:agent-pending-drive-step:v1');
const MAX_TOKEN_LENGTH = 4096;

/** Dedicated 32-byte hex key; no fallback to OAuth, service role, or other keys. */
function checkpointKey(): Buffer | null {
  const value = (process.env.AGENT_CHECKPOINT_KEY || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(value)) return null;
  if ([process.env.TOKEN_ENCRYPTION_KEY, process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS,
    process.env.PURGE_TOKEN_SECRET, process.env.SUPABASE_SERVICE_ROLE_KEY]
    .some(secret => secret?.trim().toLowerCase() === value.toLowerCase())) return null;
  try { return parseStrict32ByteKey(value); } catch { return null; }
}

/** Check configuration without disclosing key material. */
export function isAgentCheckpointConfigured(): boolean { return checkpointKey() !== null; }

export function createPendingDriveStep(userId: string, taskId: string, now = Date.now()): string {
  const key = checkpointKey();
  if (!key) throw new Error('agent-checkpoint-unavailable');
  if (!TASK_UUID.test(userId) || !TASK_UUID.test(taskId) || !Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(now + AGENT_CHECKPOINT_TTL_MS)) {
    throw new Error('agent-checkpoint-invalid');
  }
  const step: PendingDriveStep = {
    version: 1, userId, taskId, stepId: randomUUID(), tool: 'list_drive_workspace_files',
    args: {}, issuedAt: now, expiresAt: now + AGENT_CHECKPOINT_TTL_MS,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(step), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
}

/** Verification binds the envelope to the authenticated user and requested task. */
export function openPendingDriveStep(
  token: string, authenticatedUserId: string, taskId: string, now = Date.now()
): PendingDriveStep | null {
  const key = checkpointKey();
  if (!key || !TASK_UUID.test(authenticatedUserId) || !TASK_UUID.test(taskId) ||
      !Number.isSafeInteger(now) || now < 0 || typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || parts.slice(1).some(x => !/^[A-Za-z0-9_-]+$/.test(x))) return null;
  try {
    const [iv, ciphertext, tag] = parts.slice(1).map(part => Buffer.from(part, 'base64url'));
    if (iv.length !== 12 || tag.length !== 16 || !ciphertext.length ||
        [iv, ciphertext, tag].some((part, i) => part.toString('base64url') !== parts[i + 1])) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const value: unknown = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const step = value as PendingDriveStep;
    if (step.version !== 1 || step.userId !== authenticatedUserId || step.taskId !== taskId ||
        typeof step.stepId !== 'string' || !TASK_UUID.test(step.stepId) ||
        step.tool !== 'list_drive_workspace_files' || !step.args || typeof step.args !== 'object' ||
        Array.isArray(step.args) || Object.keys(step.args).length !== 0 ||
        !Number.isSafeInteger(step.issuedAt) || !Number.isSafeInteger(step.expiresAt) ||
        step.issuedAt > now || step.expiresAt !== step.issuedAt + AGENT_CHECKPOINT_TTL_MS || now >= step.expiresAt) return null;
    return step;
  } catch {
    return null;
  }
}

/** Encrypt a bounded tool output; ciphertext is bound to this exact checkpoint. */
export function sealPendingDriveOutput(step: PendingDriveStep, output: string): string {
  const key = checkpointKey();
  if (!key) throw new Error('agent-checkpoint-unavailable');
  if (!TASK_UUID.test(step.userId) || !TASK_UUID.test(step.taskId) || !TASK_UUID.test(step.stepId) ||
      typeof output !== 'string' || output.length > 4000) throw new Error('agent-output-invalid');
  const aad = Buffer.from(`celasay:drive-output:v1:${step.userId}:${step.taskId}:${step.stepId}`);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(output, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
}

export function openPendingDriveOutput(step: PendingDriveStep, sealed: string): string | null {
  const key = checkpointKey();
  if (!key || typeof sealed !== 'string' || sealed.length > 24000 || !TASK_UUID.test(step.userId) ||
      !TASK_UUID.test(step.taskId) || !TASK_UUID.test(step.stepId)) return null;
  const parts = sealed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || !/^[A-Za-z0-9_-]+$/.test(parts[1]) ||
      !/^[A-Za-z0-9_-]*$/.test(parts[2]) || !/^[A-Za-z0-9_-]+$/.test(parts[3])) return null;
  try {
    const [iv, ciphertext, tag] = parts.slice(1).map(x => Buffer.from(x, 'base64url'));
    if (iv.length !== 12 || tag.length !== 16 || [iv, ciphertext, tag].some((x, i) => x.toString('base64url') !== parts[i + 1])) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`celasay:drive-output:v1:${step.userId}:${step.taskId}:${step.stepId}`));
    decipher.setAuthTag(tag);
    const output = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return output.length <= 4000 ? output : null;
  } catch { return null; }
}

/**
 * Limited model context only, NOT a complete executable loop snapshot: callers
 * must not include provider credentials or a PII vault. The loop's remaining
 * audit state must be designed and restored before this is used in a route.
 */
export interface PendingDriveContext {
  version: 1;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  pendingTool: { id: string; name: 'list_drive_workspace_files'; args: Record<string, never> };
  executedSteps: number;
  fingerprints: string[];
  inspectedTools: string[];
}

function isPendingDriveContext(value: unknown, step: PendingDriveStep): value is PendingDriveContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(',') !== 'executedSteps,fingerprints,inspectedTools,messages,pendingTool,version' ||
      v.version !== 1 || !Number.isInteger(v.executedSteps) || (v.executedSteps as number) < 0 || (v.executedSteps as number) >= 5 ||
      !Array.isArray(v.messages) || v.messages.length < 1 || v.messages.length > 64 ||
      !Array.isArray(v.fingerprints) || v.fingerprints.length > 5 || !Array.isArray(v.inspectedTools) || v.inspectedTools.length > 16 ||
      !v.pendingTool || typeof v.pendingTool !== 'object' || Array.isArray(v.pendingTool)) return false;
  const pending = v.pendingTool as Record<string, unknown>;
  if (Object.keys(pending).sort().join(',') !== 'args,id,name' || pending.id !== step.stepId ||
      pending.name !== 'list_drive_workspace_files' || !pending.args || typeof pending.args !== 'object' ||
      Array.isArray(pending.args) || Object.keys(pending.args).length !== 0) return false;
  let total = 0;
  for (const msg of v.messages) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return false;
    const m = msg as Record<string, unknown>;
    if (Object.keys(m).sort().join(',') !== 'content,role' ||
        !['system', 'user', 'assistant'].includes(String(m.role)) || typeof m.content !== 'string' || m.content.length > 50000) return false;
    total += m.content.length;
  }
  if (total > 100000) return false;
  return [v.fingerprints, v.inspectedTools].every(items => items.every(x => typeof x === 'string' && x.length <= 1000));
}

/** AEAD bound to the same user/task/step, separate from token and output AAD. */
export function sealPendingDriveContext(step: PendingDriveStep, context: PendingDriveContext): string {
  const key = checkpointKey();
  if (!key) throw new Error('agent-checkpoint-unavailable');
  if (!TASK_UUID.test(step.userId) || !TASK_UUID.test(step.taskId) || !TASK_UUID.test(step.stepId) ||
      !isPendingDriveContext(context, step)) throw new Error('agent-context-invalid');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`celasay:drive-context:v1:${step.userId}:${step.taskId}:${step.stepId}`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(context), 'utf8'), cipher.final()]);
  const result = `v1.${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
  if (result.length > 600000) throw new Error('agent-context-invalid');
  return result;
}

export function openPendingDriveContext(step: PendingDriveStep, sealed: string): PendingDriveContext | null {
  const key = checkpointKey();
  if (!key || typeof sealed !== 'string' || sealed.length > 600000 || !TASK_UUID.test(step.userId) ||
      !TASK_UUID.test(step.taskId) || !TASK_UUID.test(step.stepId)) return null;
  const parts = sealed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1' || parts.slice(1).some(p => !/^[A-Za-z0-9_-]+$/.test(p))) return null;
  try {
    const [iv, ciphertext, tag] = parts.slice(1).map(x => Buffer.from(x, 'base64url'));
    if (iv.length !== 12 || tag.length !== 16 || [iv, ciphertext, tag].some((x, i) => x.toString('base64url') !== parts[i + 1])) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`celasay:drive-context:v1:${step.userId}:${step.taskId}:${step.stepId}`));
    decipher.setAuthTag(tag);
    const decoded: unknown = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
    return isPendingDriveContext(decoded, step) ? decoded : null;
  } catch { return null; }
}
