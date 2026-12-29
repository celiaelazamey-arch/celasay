import { canProvision } from '@/lib/tenantPolicy';
import { checkTransfer } from '@/lib/quranCharter';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { guardWriteRequest } from '@/lib/supabaseWriteGuard';
import { languageForPath, sanitizeWorkspacePath } from '@/lib/workspace';
import { SUPABASE_SYNC_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';
import {
  DEFAULT_SUPABASE_URL,
  SUPABASE_TABLES,
  getSupabaseProjectRef,
} from '@/lib/supabaseConfig';

/**
 * Server-side gateway to Supabase (PR #15 mandatory auth + PR #16 atomic RPC).
 *
 * - Sign-in is mandatory: `requireUser` verifies the Supabase access token on
 *   every request before any database call (401/503 fail-closed).
 * - Reads and writes are scoped strictly to the verified `user_id`.
 * - All writes run inside `public.sync_owned_session` (single Postgres
 *   transaction, service-role-only EXECUTE, ownership predicate on conflict,
 *   message-ID cross-session collision rejection). If the migration is not
 *   applied yet, writes fail closed with 502 — never fall back to ad-hoc SQL.
 * - Anonymous sessions created by this browser before sign-in became
 *   mandatory can still be claimed once via `action: 'claim'` + `ownerToken`.
 */

const MAX_FILES_PER_SYNC = 100;
const MAX_FILE_CONTENT = 300_000;
const MAX_MESSAGES_KEEP = 50;
const MAX_MESSAGE_CONTENT = 200_000;
const UPSTREAM_TIMEOUT_MS = 4500;
const SYNC_RATE_LIMIT = 60; // requests / minute / verified user
// 8–128 chars, URL-safe: mirrors the DB check constraint on session_op_idempotency.
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

function getConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return {
    url,
    serviceKey,
    projectRef: getSupabaseProjectRef(url),
    configured: Boolean(serviceKey),
  };
}

/**
 * Supabase 2027 API-key compatibility:
 * - New opaque secret keys (`sb_secret_...`) are NOT JWTs. Supabase requires
 *   them in the `apikey` header ONLY; the API gateway synthesizes the internal
 *   `service_role` Authorization JWT upstream. Sending `Bearer sb_secret_...`
 *   risks `Invalid JWT` on any hop that parses Authorization as a JWT.
 * - Legacy `service_role` keys (`eyJ...` JWTs) keep the classic dual-header form.
 */
export function buildHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };
  if (!serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

function notConfiguredResponse(projectRef: string) {
  return NextResponse.json(
    {
      connected: false,
      liveReachable: false,
      ok: false,
      error: 'supabase-not-configured',
      hint: 'Set SUPABASE_SERVICE_ROLE_KEY in the server environment (Vercel → Project → Settings → Environment Variables), then verify the approved project and its migration history before applying reviewed changes.',
      projectRef,
      tables: SUPABASE_TABLES,
      sessions: [],
    },
    { status: 503 }
  );
}

function upstreamErrorResponse(projectRef: string, status: number, label: string): NextResponse {
  return NextResponse.json(
    {
      connected: true,
      liveReachable: false,
      ok: false,
      error: label,
      upstreamStatus: status,
      detail: 'Supabase request failed.',
      projectRef,
      tables: SUPABASE_TABLES,
      sessions: [],
    },
    { status: 502 }
  );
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

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const userId = auth.user.id;
  const applyCookies = auth.applyCookies ?? ((r: NextResponse) => r);

  const limit = await enforceRateLimit(`supabase-read:${userId}`, 120, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const cfg = getConfig();
  if (!cfg.configured) return notConfiguredResponse(cfg.projectRef);
  const headers = buildHeaders(cfg.serviceKey);
  const sessionIdParam = (req.nextUrl.searchParams.get('sessionId') || '').trim();

  // Full session restore (only for a session owned by the verified user).
  if (sessionIdParam) {
    const sessionId = sessionIdParam.slice(0, 100);
    const filter = `id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(userId)}`;
    try {
      const sessRes = await fetch(
        `${cfg.url}/rest/v1/agent_sessions?select=id,title,mode,model_id,repo,branch,created_at,updated_at&${filter}&limit=1`,
        { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }
      );
      if (!sessRes.ok) return upstreamErrorResponse(cfg.projectRef, sessRes.status, 'postgrest-error');
      const rows = (await sessRes.json()) as Record<string, unknown>[];
      if (!Array.isArray(rows) || rows.length === 0) {
        return NextResponse.json({ ok: false, error: 'session-not-found' }, { status: 404 });
      }

      const sessionFilter = `session_id=eq.${encodeURIComponent(sessionId)}`;
      const [msgRes, fileRes] = await Promise.all([
        fetch(
          `${cfg.url}/rest/v1/agent_messages?select=id,role,content,thinking,thinking_duration_ms,tool_calls,battle_candidates,battle_vote,position,created_at&${sessionFilter}&order=position.asc,created_at.asc&limit=${MAX_MESSAGES_KEEP}`,
          { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }
        ),
        fetch(
          `${cfg.url}/rest/v1/workspace_files?select=path,language,content,updated_at&${sessionFilter}&order=path.asc&limit=${MAX_FILES_PER_SYNC}`,
          { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }
        ),
      ]);
      if (!msgRes.ok || !fileRes.ok) {
        return upstreamErrorResponse(cfg.projectRef, !msgRes.ok ? msgRes.status : fileRes.status, 'postgrest-error');
      }
      const rawMessages = (await msgRes.json()) as Record<string, unknown>[];
      const rawFiles = (await fileRes.json()) as Record<string, unknown>[];

      const messages = (Array.isArray(rawMessages) ? rawMessages : []).map((m) => ({
        id: String(m.id || ''),
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.content || ''),
        timestamp: String(m.created_at || new Date().toISOString()),
        thinking: typeof m.thinking === 'string' ? m.thinking : undefined,
        thinkingDurationMs:
          typeof m.thinking_duration_ms === 'number' ? m.thinking_duration_ms : undefined,
        toolCalls: Array.isArray(m.tool_calls) ? m.tool_calls : undefined,
        battleCandidates: m.battle_candidates ?? undefined,
        battleVote:
          m.battle_vote === 'A' || m.battle_vote === 'B' || m.battle_vote === 'tie'
            ? m.battle_vote
            : undefined,
      }));
      const files = (Array.isArray(rawFiles) ? rawFiles : [])
        .map((f) => {
          const path = sanitizeWorkspacePath(String(f.path || ''));
          if (!path) return null;
          const content = String(f.content || '');
          return {
            path,
            content,
            originalContent: content,
            language: languageForPath(path),
            updatedAt: String(f.updated_at || new Date().toISOString()),
          };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

      const s = rows[0];
      return applyCookies(
        NextResponse.json({
          ok: true,
          projectRef: cfg.projectRef,
          session: {
            id: String(s.id),
            title: String(s.title || 'Agent Session'),
            mode: s.mode === 'battle' || s.mode === 'direct' ? s.mode : 'agent',
            modelId: String(s.model_id || 'auto'),
            repo: String(s.repo || 'celiaelazamey-arch/celasay'),
            branch: String(s.branch || 'main'),
            createdAt: String(s.created_at || new Date().toISOString()),
            updatedAt: String(s.updated_at || new Date().toISOString()),
            terminalLogs: ['✓ Restored from Supabase cloud backup'],
            messages,
            files,
          },
        })
      );
    } catch {
      return upstreamErrorResponse(cfg.projectRef, 0, 'supabase-unreachable');
    }
  }

  const filterClause = `user_id=eq.${encodeURIComponent(userId)}`;
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/agent_sessions?select=id,title,mode,model_id,repo,branch,updated_at&${filterClause}&order=updated_at.desc&limit=30`,
      {
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );
    if (!res.ok) return upstreamErrorResponse(cfg.projectRef, res.status, 'postgrest-error');
    const sessions = await res.json();
    return applyCookies(
      NextResponse.json({
        connected: true,
        liveReachable: true,
        ok: true,
        projectRef: cfg.projectRef,
        url: cfg.url,
        tables: SUPABASE_TABLES,
        provisioning: Array.isArray(sessions) && canProvision(userId),
        sessions: Array.isArray(sessions) ? sessions : [],
      })
    );
  } catch {
    return upstreamErrorResponse(cfg.projectRef, 0, 'supabase-unreachable');
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardWriteRequest(
    req,
    {
      verifyUser: async (r) => {
        const auth = await requireUser(r);
        return auth.ok
          ? { ok: true as const, userId: auth.user.id, applyCookies: auth.applyCookies }
          : { ok: false as const, response: auth.response };
      },
      rateLimit: (key, limit, windowMs) => enforceRateLimit(key, limit, windowMs),
    },
    { rateLimit: SYNC_RATE_LIMIT, windowMs: 60_000 }
  );
  if (!guard.ok) return guard.response;
  const { userId, applyCookies } = guard;

  const cfg = getConfig();
  if (!cfg.configured) return notConfiguredResponse(cfg.projectRef);

  const bodyRead = await readJsonBodyWithLimit(req, SUPABASE_SYNC_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') {
      return applyCookies(payloadTooLargeResponse(bodyRead.maxBytes));
    }
    if (bodyRead.reason === 'timeout') {
      return applyCookies(requestBodyTimeoutResponse());
    }
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 });
  }
  const body = bodyRead.body as Record<string, unknown>;

  if (body?.action === 'provision') {
    const headers = { 'Cache-Control': 'private, no-store' };
    if (!canProvision(userId)) return applyCookies(NextResponse.json({ error: 'provisioning-disabled' }, { status: 503, headers }));
    try {
      const response = await fetch(`${cfg.url}/rest/v1/rpc/ensure_personal_workspace`, {
        method: 'POST', headers: buildHeaders(cfg.serviceKey), cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        body: JSON.stringify({ p_user_id: userId, p_language: body.lang === 'en' ? 'en' : 'ar' }),
      });
      if (!response.ok) throw new Error('rpc-unavailable');
      const result = await response.json();
      if (typeof result?.id !== 'string' || !result.id || typeof result.created !== 'boolean') throw new Error('rpc-invalid');
      return applyCookies(NextResponse.json({ ok: true, id: result.id, created: result.created }, { headers }));
    } catch {
      return applyCookies(NextResponse.json({ error: 'workspace-unavailable' }, { status: 503, headers }));
    }
  }

  const session = body?.session;
  const ownerToken = typeof body?.ownerToken === 'string' ? body.ownerToken.trim() : '';
  if (
    !session ||
    typeof session !== 'object' ||
    typeof (session as { id?: unknown }).id !== 'string' ||
    !(session as { id: string }).id.trim()
  ) {
    return NextResponse.json({ ok: false, error: 'Missing session payload' }, { status: 400 });
  }
  if (ownerToken.length < 16 || ownerToken.length > 128) {
    return NextResponse.json({ ok: false, error: 'invalid-owner-token' }, { status: 400 });
  }

  const action = body?.action === 'claim' ? 'claim' : 'sync';
  const input = session as Record<string, unknown>;

  // F9b — the idempotency key is part of the `claim` contract only. A replayed
  // key makes the RPC return the recorded outcome instead of re-running the
  // mutation, so a client that lost the response can retry safely. `sync` keeps
  // its upsert semantics and never receives (or silently ignores) a key.
  let idempotencyKey: string | null = null;
  if (action === 'claim' && body?.idempotencyKey !== undefined && body?.idempotencyKey !== null) {
    const rawKey = body.idempotencyKey;
    if (typeof rawKey !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(rawKey)) {
      return NextResponse.json({ ok: false, error: 'invalid-idempotency-key' }, { status: 400 });
    }
    idempotencyKey = rawKey;
  }
  const sessionId = String(input.id).trim().slice(0, 100);

  const files = (Array.isArray(input.files) ? (input.files as IncomingFile[]) : [])
    .filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string')
    .map((f) => {
      const path = sanitizeWorkspacePath(String(f.path));
      if (!path) return null;
      return {
        path,
        language: languageForPath(path),
        content: String(f.content).slice(0, MAX_FILE_CONTENT),
      };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null)
    .slice(0, MAX_FILES_PER_SYNC);

  if (checkTransfer(files)) {
    // 403 triggers the legacy ownership-claim flow; this is a content rejection.
    return applyCookies(NextResponse.json({ ok: false, error: 'charter-private-file' }, { status: 422 }));
  }

  const messages = (Array.isArray(input.messages) ? (input.messages as IncomingMessage[]) : [])
    .filter(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        m.id &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string'
    );
  const recent = messages.slice(-MAX_MESSAGES_KEEP).map((m, idx) => ({
    id: String(m.id).slice(0, 100),
    role: m.role,
    content: String(m.content).slice(0, MAX_MESSAGE_CONTENT),
    thinking: typeof m.thinking === 'string' ? m.thinking.slice(0, 20_000) : null,
    thinking_duration_ms:
      typeof m.thinkingDurationMs === 'number' &&
      Number.isInteger(m.thinkingDurationMs) &&
      m.thinkingDurationMs >= 0 &&
      m.thinkingDurationMs <= 2147483647
        ? m.thinkingDurationMs
        : null,
    tool_calls: Array.isArray(m.toolCalls) ? m.toolCalls.slice(0, 50) : [],
    battle_candidates: m.battleCandidates ?? null,
    battle_vote:
      m.battleVote === 'A' || m.battleVote === 'B' || m.battleVote === 'tie'
        ? m.battleVote
        : null,
    position: idx,
  }));

  try {
    const res = await fetch(`${cfg.url}/rest/v1/rpc/sync_owned_session`, {
      method: 'POST',
      redirect: 'error',
      headers: buildHeaders(cfg.serviceKey),
      body: JSON.stringify({
        p_action: action,
        p_user_id: userId,
        p_owner_token: ownerToken,
        p_session: {
          id: sessionId,
          title: String(input.title || 'Agent Session').slice(0, 200),
          mode: input.mode === 'battle' || input.mode === 'direct' ? input.mode : 'agent',
          model_id: String(input.modelId || 'auto').slice(0, 100),
          repo: String(input.repo || 'celiaelazamey-arch/celasay').slice(0, 200),
          branch: String(input.branch || 'main').slice(0, 200),
        },
        p_files: files,
        p_messages: recent,
        p_prune: messages.length > MAX_MESSAGES_KEEP,
        ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: 'supabase-sync-failed', hint: 'Ensure all SQL files in supabase/migrations (through 20261207000000_claim_idempotency.sql) are applied.' },
        { status: 502 }
      );
    }
    const result = (await res.json()) as { ok?: boolean; error?: string; claimed?: boolean };
    if (result?.error === 'forbidden') {
      return NextResponse.json({ ok: false, error: 'owner-mismatch' }, { status: 403 });
    }
    if (result?.error === 'not-found') {
      return NextResponse.json({ ok: false, error: 'session-not-found' }, { status: 404 });
    }
    if (result?.error === 'purged') {
      return NextResponse.json(
        { ok: false, error: 'stale-purge-generation' },
        { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    if (result?.ok !== true) {
      return NextResponse.json({ ok: false, error: 'supabase-invalid-response' }, { status: 502 });
    }
    return applyCookies(
      NextResponse.json({
        ...result,
        sessionId,
        syncedAt: new Date().toISOString(),
        projectRef: cfg.projectRef,
      })
    );
  } catch {
    return NextResponse.json({ ok: false, error: 'supabase-unreachable' }, { status: 502 });
  }
}
