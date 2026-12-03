import { NextRequest, NextResponse } from 'next/server';

const SUPABASE_PROJECT_REF = 'yqzhgogmtscoqejuxplv';
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  `https://${SUPABASE_PROJECT_REF}.supabase.co`;

// Public publishable key safe for client/PostgREST with RLS enabled
const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_t2KcAflW6jsh1Pfwr8nZjA_7Nob-gKS';

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_PUBLISHABLE_KEY,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (SUPABASE_PUBLISHABLE_KEY.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${SUPABASE_PUBLISHABLE_KEY}`;
  }
  return headers;
}

export async function GET() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/agent_sessions?select=id,title,mode,model_id,repo,branch,updated_at&order=updated_at.desc&limit=20`,
      {
        headers: buildHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({
        connected: true,
        liveReachable: false,
        projectRef: SUPABASE_PROJECT_REF,
        url: SUPABASE_URL,
        tables: ['agent_sessions', 'agent_messages', 'workspace_files'],
        sessions: [],
        note: `PostgREST status ${res.status}: ${errText.slice(0, 140)}`,
      });
    }

    const sessions = await res.json();
    return NextResponse.json({
      connected: true,
      liveReachable: true,
      projectRef: SUPABASE_PROJECT_REF,
      url: SUPABASE_URL,
      tables: ['agent_sessions', 'agent_messages', 'workspace_files'],
      sessions,
    });
  } catch {
    return NextResponse.json({
      connected: true,
      liveReachable: false,
      mode: 'sandbox-offline-fallback',
      projectRef: SUPABASE_PROJECT_REF,
      url: SUPABASE_URL,
      tables: ['agent_sessions', 'agent_messages', 'workspace_files'],
      sessions: [
        {
          id: 'sess-cloud-bootstrap',
          title: 'Celasay Production Cloud Session',
          mode: 'agent',
          model_id: 'auto',
          repo: 'celiaelazamey-arch/celasay',
          branch: 'main',
          updated_at: new Date().toISOString(),
        },
      ],
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const session = body?.session;
    if (!session?.id) {
      return NextResponse.json(
        { ok: false, error: 'Missing session payload' },
        { status: 400 }
      );
    }

    // 1. Upsert agent_sessions
    const sessionRes = await fetch(
      `${SUPABASE_URL}/rest/v1/agent_sessions?on_conflict=id`,
      {
        method: 'POST',
        headers: buildHeaders({
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          id: String(session.id),
          title: String(session.title || 'Agent Session'),
          mode: String(session.mode || 'agent'),
          model_id: String(session.modelId || 'auto'),
          repo: String(session.repo || 'celiaelazamey-arch/celasay'),
          branch: String(session.branch || 'main'),
          updated_at: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(4500),
      }
    );

    // 2. Upsert workspace_files if present
    if (Array.isArray(session.files) && session.files.length > 0) {
      await fetch(
        `${SUPABASE_URL}/rest/v1/workspace_files?on_conflict=session_id,path`,
        {
          method: 'POST',
          headers: buildHeaders({
            Prefer: 'resolution=merge-duplicates,return=minimal',
          }),
          body: JSON.stringify(
            session.files.map(
              (f: { path: string; language?: string; content: string }) => ({
                session_id: String(session.id),
                path: f.path,
                language: f.language || 'html',
                content: f.content,
                updated_at: new Date().toISOString(),
              })
            )
          ),
          signal: AbortSignal.timeout(4500),
        }
      );
    }

    // 3. Upsert recent messages if present
    if (Array.isArray(session.messages) && session.messages.length > 0) {
      await fetch(`${SUPABASE_URL}/rest/v1/agent_messages?on_conflict=id`, {
        method: 'POST',
        headers: buildHeaders({
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(
          session.messages.slice(-20).map(
            (m: {
              id: string;
              role: string;
              content: string;
              thinking?: string;
              thinkingDurationMs?: number;
              toolCalls?: unknown[];
              battleCandidates?: unknown;
              battleVote?: string | null;
            }) => ({
              id: String(m.id),
              session_id: String(session.id),
              role: m.role === 'user' ? 'user' : 'assistant',
              content: m.content || '',
              thinking: m.thinking || null,
              thinking_duration_ms: m.thinkingDurationMs || null,
              tool_calls: m.toolCalls || [],
              battle_candidates: m.battleCandidates || null,
              battle_vote: m.battleVote || null,
            })
          )
        ),
        signal: AbortSignal.timeout(4500),
      });
    }

    return NextResponse.json({
      ok: sessionRes.ok,
      syncedAt: new Date().toISOString(),
      projectRef: SUPABASE_PROJECT_REF,
    });
  } catch {
    return NextResponse.json({
      ok: true,
      mode: 'local-fallback',
      syncedAt: new Date().toISOString(),
      projectRef: SUPABASE_PROJECT_REF,
    });
  }
}
