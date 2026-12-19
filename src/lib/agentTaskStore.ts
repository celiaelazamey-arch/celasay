import { buildHeaders } from '@/app/api/supabase/route';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';

export const TASK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Returns null for an unavailable task/session, throws when storage fails. */
export async function resolveAgentTask(userId: string, taskId: string | null, sessionId: string | null): Promise<string | null> {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) throw new Error('task-store-unavailable');
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const res = await fetch(`${url}/rest/v1/rpc/resolve_agent_task`, {
    method: 'POST', headers: buildHeaders(key),
    body: JSON.stringify({ p_user_id: userId, p_task_id: taskId, p_session_id: sessionId }),
    redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('task-store-unavailable');
  const value: unknown = await res.json();
  if (value === null) return null;
  if (typeof value !== 'string' || !TASK_UUID.test(value)) throw new Error('task-store-invalid-response');
  return value;
}
