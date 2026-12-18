import { NextRequest, NextResponse } from 'next/server';
import { buildHeaders } from '@/app/api/supabase/route';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import { GOOGLE_DRIVE_PROVIDER } from '@/lib/googleOAuthScopes';

/** Task lifecycle IDs are currently ephemeral shadow traces, not owned DB tasks.
 * Never interpret a session ID as a task ID: that would broaden a task grant.
 */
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
  const { provider, decision, taskId } = body as Record<string, unknown>;
  if (provider !== GOOGLE_DRIVE_PROVIDER || !['skip', 'task_only', 'always_allow'].includes(String(decision))) {
    return respond({ ok: false, error: 'invalid-provider-or-decision' }, 400);
  }
  if (taskId !== undefined && (typeof taskId !== 'string' || !/^[A-Za-z0-9_.:-]{3,128}$/.test(taskId))) {
    return respond({ ok: false, error: 'invalid-task-id' }, 400);
  }
  if (decision === 'skip') return respond({ ok: true, decision });
  if (decision === 'task_only') {
    if (!taskId) return respond({ ok: false, error: 'task-id-required' }, 400);
    return respond({ ok: false, error: 'task-ownership-unavailable' }, 503);
  }
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) return respond({ ok: false, error: 'permissions-unavailable' }, 503);
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  try {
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
