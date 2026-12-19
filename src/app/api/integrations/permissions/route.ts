import { NextRequest, NextResponse } from 'next/server';
import { buildHeaders } from '@/app/api/supabase/route';
import { decidePendingDriveStep } from '@/lib/agentPendingStepStore';
import { isAgentCheckpointConfigured } from '@/lib/agentToolCheckpoint';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import { GOOGLE_DRIVE_PROVIDER } from '@/lib/googleOAuthScopes';

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const respond = (body: object, status = 200) => {
    const res = NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
    return auth.applyCookies ? auth.applyCookies(res) : res;
  };
  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) return respond({ ok: false, error: `csrf-${csrf.reason}` }, 403);
  const limit = await enforceRateLimit(`connector-permissions:${auth.user.id}`, 30, 60_000);
  if (!limit.ok) return respond({ ok: false, error: 'rate-limited' }, 429);

  let body: unknown;
  try { body = await req.json(); } catch { return respond({ ok: false, error: 'invalid-json' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return respond({ ok: false, error: 'invalid-request' }, 400);
  const { provider, decision, taskId, checkpoint } = body as Record<string, unknown>;
  if (provider !== GOOGLE_DRIVE_PROVIDER || !['skip', 'task_only', 'always_allow', 'revoke', 'reject'].includes(String(decision))) {
    return respond({ ok: false, error: 'invalid-provider-or-decision' }, 400);
  }
  if (taskId !== undefined && (typeof taskId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(taskId))) {
    return respond({ ok: false, error: 'invalid-task-id' }, 400);
  }
  if (decision === 'skip') return respond({ ok: true, decision });
  if ((decision === 'task_only' || decision === 'reject') && !taskId) return respond({ ok: false, error: 'task-id-required' }, 400);
  if (decision === 'reject' && (typeof checkpoint !== 'string' || checkpoint.length === 0 || checkpoint.length > 4096)) {
    return respond({ ok: false, error: 'invalid-checkpoint' }, 400);
  }
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) return respond({ ok: false, error: 'permissions-unavailable' }, 503);
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  try {
    if (decision === 'reject') {
      if (!isAgentCheckpointConfigured()) return respond({ ok: false, error: 'permissions-unavailable' }, 503);
      // The checkpoint is cryptographically bound to the authenticated user;
      // the RPC serializes the rejection with task closure and approval.
      const result = await decidePendingDriveStep({
        authenticatedUserId: auth.user.id, taskId: taskId as string,
        checkpoint: checkpoint as string, decision: 'reject',
      });
      if (result.status === 'rejected') return respond({ ok: true, decision: 'reject' });
      if (result.status === 'conflict') return respond({ ok: false, error: 'checkpoint-conflict' }, 409);
      if (result.status === 'unavailable') return respond({ ok: false, error: 'task-unavailable' }, 404);
      if (result.status === 'expired') return respond({ ok: false, error: 'checkpoint-expired' }, 410);
      if (result.status === 'capacity') return respond({ ok: false, error: 'checkpoint-capacity' }, 429);
      return respond({ ok: false, error: 'invalid-checkpoint' }, 400);
    }
    if (decision === 'revoke') {
      // Provider-wide revocation removes both global and task-scoped grants.
      // Scoping to the authenticated user prevents deleting anyone else's policy.
      const query = `user_id=eq.${encodeURIComponent(auth.user.id)}&provider=eq.${encodeURIComponent(provider)}`;
      const res = await fetch(`${url}/rest/v1/connector_tool_permissions?${query}`, {
        method: 'DELETE', headers: { ...buildHeaders(key), Prefer: 'return=minimal' },
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return respond({ ok: false, error: 'permission-save-failed' }, 502);
      return respond({ ok: true, decision });
    }
    if (decision === 'task_only') {
      const res = await fetch(`${url}/rest/v1/rpc/approve_connector_for_task`, {
        method: 'POST', headers: buildHeaders(key),
        body: JSON.stringify({ p_user_id: auth.user.id, p_task_id: taskId, p_provider: provider }),
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return respond({ ok: false, error: 'permission-save-failed' }, 502);
      if (await res.json() !== true) return respond({ ok: false, error: 'task-unavailable' }, 404);
      return respond({ ok: true, decision });
    }
    const res = await fetch(`${url}/rest/v1/connector_tool_permissions?on_conflict=user_id,provider,task_id`, {
      method: 'POST',
      headers: { ...buildHeaders(key), Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: auth.user.id, provider, task_id: null, permission_level: 'always_allow' }),
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return respond({ ok: false, error: 'permission-save-failed' }, 502);
    return respond({ ok: true, decision });
  } catch {
    return respond({ ok: false, error: 'permission-save-failed' }, 502);
  }
}
