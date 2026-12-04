import { NextRequest, NextResponse } from 'next/server';
import {
  canAccessSession,
  canClaimAnonymousSession,
  verifySupabaseAccessToken,
} from '@/lib/supabaseAuth';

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
  detail: string,
  label: string
): NextResponse {
  return NextResponse.json(
    {
      connected: true,
      liveReachable: false,
      ok: false,
      error: label,
      upstreamStatus: status,
      detail: detail.slice(0, 300),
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
  const owner = (
    req.headers.get('x-owner-token') ||
    req.nextUrl.searchParams.get('owner') ||
    ''
  ).trim();

  if (!authUser && (!owner || owner.length > 128)) {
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
      url: cfg.url,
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

  let body: Record<string, unknown> | null = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }

  const session = body?.session;
  const ownerToken = typeof body?.ownerToken === 'string' ? body.ownerToken.trim() : '';

  if (
    typeof session !== 'object' ||
    session === null ||
    typeof (session as { id?: unknown }).id !== 'string' ||
    !(session as { id: string }).id
  ) {
    return NextResponse.json(
      { ok: false, error: 'Missing session payload' },
      { status: 400 }
    );
  }
  if (!ownerToken || ownerToken.length > 128) {
    return NextResponse.json(
      { ok: false, error: 'missing-owner-token' },
      { status: 400 }
    );
  }

  const sessionId = String((session as { id: string }).id).slice(0, 100);
  const headers = buildHeaders(cfg.serviceKey);

  try {
    const authUser = await verifySupabaseAccessToken(
      req.headers.get('authorization'),
      cfg.url,
      cfg.serviceKey
    );

    // A claim needs a verified user. Without this guard an unauthenticated
    // "claim" would fall through and be treated as a normal sync.
    if (body?.action === 'claim' && !authUser) {
      return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
    }

    // Atomic claim of an anonymous session into the authenticated user's account
    if (body?.action === 'claim' && authUser) {
      const checkClaimRes = await fetch(
        `${cfg.url}/rest/v1/agent_sessions?id=eq.${encodeURIComponent(
          sessionId
        )}&select=id,user_id,owner_token`,
        { headers, cache: 'no-store', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }
      );
      if (!checkClaimRes.ok) {
        return NextResponse.json({ ok: false, error: 'claim-check-failed' }, { status: 502 });
      }
      const existingRows = (await checkClaimRes.json()) as {
        id: string;
        user_id?: string | null;
        owner_token?: string | null;
      }[];
      if (!Array.isArray(existingRows) || existingRows.length === 0) {
        return NextResponse.json({ ok: false, error: 'session-not-found' }, { status: 404 });
      }
      if (!canClaimAnonymousSession(existingRows[0], authUser, ownerToken)) {
        return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
      }

      const patchRes = await fetch(
        `${cfg.url}/rest/v1/agent_sessions?id=eq.${encodeURIComponent(
          sessionId
        )}&user_id=is.null&owner_token=eq.${encodeURIComponent(ownerToken)}`,
        {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=representation' },
          body: JSON.stringify({ user_id: authUser.id, updated_at: new Date().toISOString() }),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        }
      );
      if (!patchRes.ok) {
        return NextResponse.json({ ok: false, error: 'claim-failed' }, { status: 502 });
      }
      const updated = (await patchRes.json()) as unknown[];
      if (!Array.isArray(updated) || updated.length === 0) {
        return NextResponse.json({ ok: false, error: 'claim-conflict' }, { status: 409 });
      }
      return NextResponse.json({ ok: true, claimed: true, sessionId });
    }

    // 0. Ownership check — refuse to touch a session id owned by another user/token.
    const checkRes = await fetch(
      `${cfg.url}/rest/v1/agent_sessions?id=eq.${encodeURIComponent(
        sessionId
      )}&select=id,user_id,owner_token`,
      {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );
    if (checkRes.ok) {
      const rows = (await checkRes.json()) as {
        id: string;
        user_id?: string | null;
        owner_token?: string | null;
      }[];
      if (
        Array.isArray(rows) &&
        rows.length > 0 &&
        !canAccessSession(rows[0], authUser, ownerToken)
      ) {
        return NextResponse.json(
          { ok: false, error: 'owner-mismatch' },
          { status: 403 }
        );
      }
    }

    // 1. Upsert agent_sessions (scoped with the owner token).
    const sessionRes = await fetch(
      `${cfg.url}/rest/v1/agent_sessions?on_conflict=id`,
      {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          id: sessionId,
          title: String(
            (session as { title?: unknown }).title || 'Agent Session'
          ).slice(0, 200),
          mode: String((session as { mode?: unknown }).mode || 'agent').slice(0, 20),
          model_id: String((session as { modelId?: unknown }).modelId || 'auto').slice(0, 100),
          repo: String(
            (session as { repo?: unknown }).repo || 'celiaelazamey-arch/celasay'
          ).slice(0, 200),
          branch: String((session as { branch?: unknown }).branch || 'main').slice(0, 200),
          owner_token: authUser ? '' : ownerToken,
          user_id: authUser ? authUser.id : null,
          updated_at: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );

    if (!sessionRes.ok) {
      const errText = await sessionRes.text();
      return upstreamErrorResponse(sessionRes.status, errText, 'session-upsert-failed');
    }

    // 2. Upsert workspace_files (validated + capped).
    let syncedFiles = 0;
    const files = Array.isArray((session as { files?: unknown }).files)
      ? ((session as { files: IncomingFile[] }).files || [])
      : [];
    if (files.length > 0) {
      const fileRows = files
        .filter(
          (f) =>
            f &&
            typeof f.path === 'string' &&
            f.path.trim() &&
            typeof f.content === 'string'
        )
        .slice(0, MAX_FILES_PER_SYNC)
        .map((f) => ({
          session_id: sessionId,
          path: String(f.path).slice(0, 200),
          language: String(f.language || 'html').slice(0, 30),
          content: String(f.content).slice(0, MAX_FILE_CONTENT),
          updated_at: new Date().toISOString(),
        }));

      if (fileRows.length > 0) {
        const filesRes = await fetch(
          `${cfg.url}/rest/v1/workspace_files?on_conflict=session_id,path`,
          {
            method: 'POST',
            headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify(fileRows),
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          }
        );
        if (!filesRes.ok) {
          const errText = await filesRes.text();
          return upstreamErrorResponse(filesRes.status, errText, 'files-upsert-failed');
        }
        syncedFiles = fileRows.length;
      }
    }

    // 3. Upsert the most recent messages and prune anything older so cloud
    //    storage stays bounded per session (the browser keeps full history).
    let syncedMessages = 0;
    let prunedMessages = 0;
    const allMessages = Array.isArray((session as { messages?: unknown }).messages)
      ? ((session as { messages: IncomingMessage[] }).messages || [])
      : [];
    const validMessages = allMessages.filter(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        m.id &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string'
    );
    const recent = validMessages.slice(-MAX_MESSAGES_KEEP);

    if (recent.length > 0) {
      const messageRows = recent.map((m) => ({
        id: String(m.id).slice(0, 100),
        session_id: sessionId,
        role: m.role,
        content: String(m.content).slice(0, MAX_MESSAGE_CONTENT),
        thinking: typeof m.thinking === 'string' ? String(m.thinking).slice(0, 20_000) : null,
        thinking_duration_ms:
          typeof m.thinkingDurationMs === 'number' ? m.thinkingDurationMs : null,
        tool_calls: Array.isArray(m.toolCalls) ? m.toolCalls.slice(0, 50) : [],
        battle_candidates: m.battleCandidates ?? null,
        battle_vote:
          m.battleVote === 'A' || m.battleVote === 'B' || m.battleVote === 'tie'
            ? m.battleVote
            : null,
      }));

      const messagesRes = await fetch(`${cfg.url}/rest/v1/agent_messages?on_conflict=id`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(messageRows),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (!messagesRes.ok) {
        const errText = await messagesRes.text();
        return upstreamErrorResponse(messagesRes.status, errText, 'messages-upsert-failed');
      }
      syncedMessages = messageRows.length;
    }

    // Prune: keep only the ids we just upserted.
    if (validMessages.length > MAX_MESSAGES_KEEP && recent.length > 0) {
      const keepIds = recent
        .map((m) => `"${String(m.id).slice(0, 100).replace(/"/g, '')}"`)
        .join(',');
      const pruneRes = await fetch(
        `${cfg.url}/rest/v1/agent_messages?session_id=eq.${encodeURIComponent(
          sessionId
        )}&id=not.in.(${keepIds})`,
        {
          method: 'DELETE',
          headers: { ...headers, Prefer: 'return=representation' },
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        }
      );
      if (pruneRes.ok) {
        try {
          const deleted = await pruneRes.json();
          prunedMessages = Array.isArray(deleted) ? deleted.length : 0;
        } catch {
          prunedMessages = 0;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      syncedAt: new Date().toISOString(),
      counts: {
        files: syncedFiles,
        messages: syncedMessages,
        prunedOlderMessages: prunedMessages,
      },
      projectRef: SUPABASE_PROJECT_REF,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: 'supabase-unreachable',
        detail: 'Network error or timeout while contacting PostgREST.',
        syncedAt: new Date().toISOString(),
        projectRef: SUPABASE_PROJECT_REF,
      },
      { status: 502 }
    );
  }
}