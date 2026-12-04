import { NextRequest, NextResponse } from 'next/server';
import { verifySupabaseAccessToken } from '@/lib/supabaseAuth';

/**
 * Server-side gateway to Supabase.
 *
 * Security model (post-audit):
 * - The database is reachable ONLY from this route, using SUPABASE_SERVICE_ROLE_KEY
 *   from the environment. No key is hardcoded in the repository anymore.
 * - RLS policies for anon/authenticated are removed in supabase/migrations
 *   (deny-by-default defense in depth).
 * - Every browser gets an opaque `ownerToken`; rows are scoped to it and
 *   ownership is verified before any write, so one client can never read or
 *   overwrite another client's session.
 */

const SUPABASE_PROJECT_REF = 'fjvwinhmqrgpegcpkwwb';
const SUPABASE_TABLES = ['agent_sessions', 'agent_messages', 'workspace_files'];

const MAX_FILES_PER_SYNC = 100;
const MAX_FILE_CONTENT = 300_000;
const MAX_MESSAGES_KEEP = 50;
const MAX_MESSAGE_CONTENT = 200_000;
const UPSTREAM_TIMEOUT_MS = 4500;

function getConfig() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    `https://${SUPABASE_PROJECT_REF}.supabase.co`;
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceKey, configured: Boolean(serviceKey) };
}

function buildHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };
  return headers;
}

function notConfiguredResponse() {
  return NextResponse.json(
    {
      connected: false,
      liveReachable: false,
      ok: false,
      error: 'supabase-not-configured',
      hint: 'Set SUPABASE_SERVICE_ROLE_KEY in the server environment (Vercel → Project → Settings → Environment Variables), then apply the SQL files in supabase/migrations.',
      projectRef: SUPABASE_PROJECT_REF,
      tables: SUPABASE_TABLES,
      sessions: [],
    },
    { status: 503 }
  );
}

function upstreamErrorResponse(
  status: number,
  _detail: string,
  label: string
): NextResponse {
  return NextResponse.json(
    {
      connected: true,
      liveReachable: false,
      ok: false,
      error: label,
      upstreamStatus: status,
      detail: 'Supabase request failed.',
      projectRef: SUPABASE_PROJECT_REF,
      tables: SUPABASE_TABLES,
      sessions: [],
    },
    { status: 502 }
  );
}

export async function GET(req: NextRequest) {
  const cfg = getConfig();
  if (!cfg.configured) return notConfiguredResponse();

  const authUser = await verifySupabaseAccessToken(
    req.headers.get('authorization'),
    cfg.url,
    cfg.serviceKey
  );
  if (req.headers.has('authorization') && !authUser) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const owner = (
    req.headers.get('x-owner-token') ||
    req.nextUrl.searchParams.get('owner') ||
    ''
  ).trim();

  if (!authUser && (owner.length < 16 || owner.length > 128)) {
    return NextResponse.json(
      {
        connected: true,
        liveReachable: false,
        ok: false,
        error: 'unauthorized',
        projectRef: SUPABASE_PROJECT_REF,
        tables: SUPABASE_TABLES,
        sessions: [],
      },
      { status: 401 }
    );
  }

  const filterClause = authUser
    ? `user_id=eq.${encodeURIComponent(authUser.id)}`
    : `owner_token=eq.${encodeURIComponent(owner)}&user_id=is.null`;

  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/agent_sessions?select=id,title,mode,model_id,repo,branch,updated_at&${filterClause}&order=updated_at.desc&limit=20`,
      {
        headers: buildHeaders(cfg.serviceKey),
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return upstreamErrorResponse(res.status, errText, 'postgrest-error');
    }

    const sessions = await res.json();
    return NextResponse.json({
      connected: true,
      liveReachable: true,
      ok: true,
      projectRef: SUPABASE_PROJECT_REF,
      tables: SUPABASE_TABLES,
      sessions,
    });
  } catch {
    return NextResponse.json(
      {
        connected: true,
        liveReachable: false,
        ok: false,
        error: 'supabase-unreachable',
        detail: 'Network error or timeout while contacting PostgREST.',
        projectRef: SUPABASE_PROJECT_REF,
        tables: SUPABASE_TABLES,
        sessions: [],
      },
      { status: 502 }
    );
  }
}

interface IncomingFile {
  path?: unknown;
  language?: unknown;
  content?: unknown;
}

interface IncomingMessage {
  id?: unknown;
  role?: unknown;
  content?: unknown;
  thinking?: unknown;
  thinkingDurationMs?: unknown;
  toolCalls?: unknown;
  battleCandidates?: unknown;
  battleVote?: unknown;
}

export async function POST(req: NextRequest) {
  const cfg = getConfig();
  if (!cfg.configured) return notConfiguredResponse();

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 });
  }
  const session = body?.session;
  const ownerToken = typeof body?.ownerToken === 'string' ? body.ownerToken.trim() : '';
  if (!session || typeof session !== 'object' || typeof (session as { id?: unknown }).id !== 'string' || !(session as { id: string }).id.trim()) {
    return NextResponse.json({ ok: false, error: 'Missing session payload' }, { status: 400 });
  }
  if (body?.action === 'claim' && !req.headers.has('authorization')) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (ownerToken.length < 16 || ownerToken.length > 128) {
    return NextResponse.json({ ok: false, error: 'invalid-owner-token' }, { status: 400 });
  }
  const authUser = await verifySupabaseAccessToken(req.headers.get('authorization'), cfg.url, cfg.serviceKey);
  if (req.headers.has('authorization') && !authUser) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const action = body?.action === 'claim' ? 'claim' : 'sync';
  if (action === 'claim' && !authUser) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const input = session as Record<string, unknown>;
  const sessionId = String(input.id).slice(0, 100);
  const files = (Array.isArray(input.files) ? input.files as IncomingFile[] : [])
    .filter((f) => f && typeof f.path === 'string' && f.path.trim() && typeof f.content === 'string')
    .slice(0, MAX_FILES_PER_SYNC)
    .map((f) => ({ path: String(f.path).slice(0, 200), language: String(f.language || 'html').slice(0, 30), content: String(f.content).slice(0, MAX_FILE_CONTENT) }));
  const messages = (Array.isArray(input.messages) ? input.messages as IncomingMessage[] : [])
    .filter((m) => m && typeof m.id === 'string' && m.id && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string');
  const recent = messages.slice(-MAX_MESSAGES_KEEP).map((m) => ({
    id: String(m.id).slice(0, 100), role: m.role, content: String(m.content).slice(0, MAX_MESSAGE_CONTENT),
    thinking: typeof m.thinking === 'string' ? m.thinking.slice(0, 20_000) : null,
    thinking_duration_ms: typeof m.thinkingDurationMs === 'number' && Number.isInteger(m.thinkingDurationMs) && m.thinkingDurationMs >= 0 && m.thinkingDurationMs <= 2147483647 ? m.thinkingDurationMs : null,
    tool_calls: Array.isArray(m.toolCalls) ? m.toolCalls.slice(0, 50) : [],
    battle_candidates: m.battleCandidates ?? null,
    battle_vote: m.battleVote === 'A' || m.battleVote === 'B' || m.battleVote === 'tie' ? m.battleVote : null,
  }));

  try {
    // One transaction owns the authorization decision AND all mutations. The
    // RPC is service-role-only and absent migrations fail closed (no fallback).
    const res = await fetch(`${cfg.url}/rest/v1/rpc/sync_owned_session`, {
      method: 'POST',
      headers: buildHeaders(cfg.serviceKey),
      body: JSON.stringify({
        p_action: action, p_user_id: authUser?.id ?? null, p_owner_token: ownerToken,
        p_session: { id: sessionId, title: String(input.title || 'Agent Session').slice(0, 200), mode: String(input.mode || 'agent').slice(0, 20), model_id: String(input.modelId || 'auto').slice(0, 100), repo: String(input.repo || 'celiaelazamey-arch/celasay').slice(0, 200), branch: String(input.branch || 'main').slice(0, 200) },
        p_files: files, p_messages: recent, p_prune: messages.length > MAX_MESSAGES_KEEP,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return NextResponse.json({ ok: false, error: 'supabase-sync-failed' }, { status: 502 });
    const result = await res.json();
    if (result?.error === 'forbidden') return NextResponse.json({ ok: false, error: 'owner-mismatch' }, { status: 403 });
    if (result?.error === 'not-found') return NextResponse.json({ ok: false, error: 'session-not-found' }, { status: 404 });
    if (result?.ok !== true) return NextResponse.json({ ok: false, error: 'supabase-invalid-response' }, { status: 502 });
    return NextResponse.json({ ...result, sessionId, syncedAt: new Date().toISOString(), projectRef: SUPABASE_PROJECT_REF });
  } catch {
    return NextResponse.json({ ok: false, error: 'supabase-unreachable' }, { status: 502 });
  }
}
