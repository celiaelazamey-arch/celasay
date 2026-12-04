-- Initial schema for Celasay · Arena Agent Mode (formerly supabase/schema.sql)
-- Project Ref: fjvwinhmqrgpegcpkwwb
--
-- SECURITY MODEL (post-audit):
--   The database is reachable ONLY from the server-side gateway route
--   (/api/supabase) using SUPABASE_SERVICE_ROLE_KEY (environment variable,
--   never hardcoded, never shipped to the browser). The service role bypasses
--   RLS server-side; ownership of each session row is enforced at the route
--   level via an opaque per-browser `owner_token`.
--
--   RLS is ENABLED with NO anon/authenticated policies (deny-by-default), so
--   even a leaked publishable/anon key grants zero direct access. The old
--   fully-open policies ("Allow public workspace * access") are dropped here.
--
--   This file is idempotent: safe to re-run on an existing project. On a
--   project where it was applied by hand in the SQL Editor, mark it as
--   applied with `supabase migration repair` instead of pushing it again.

create table if not exists public.agent_sessions (
  id text primary key,
  title text not null,
  mode text not null default 'agent',
  model_id text not null default 'auto',
  repo text not null default 'celiaelazamey-arch/celasay',
  branch text not null default 'main',
  owner_token text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migration-safe: add owner_token to databases created before this revision.
alter table public.agent_sessions
  add column if not exists owner_token text not null default '';

create table if not exists public.agent_messages (
  id text primary key,
  session_id text not null references public.agent_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  thinking text,
  thinking_duration_ms integer,
  tool_calls jsonb default '[]'::jsonb,
  battle_candidates jsonb,
  battle_vote text,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_files (
  id bigserial primary key,
  session_id text not null references public.agent_sessions(id) on delete cascade,
  path text not null,
  language text not null default 'html',
  content text not null,
  updated_at timestamptz not null default now(),
  unique (session_id, path)
);

create index if not exists idx_agent_messages_session on public.agent_messages(session_id);
create index if not exists idx_workspace_files_session on public.workspace_files(session_id);
create index if not exists idx_agent_sessions_owner on public.agent_sessions(owner_token);

-- Deny-by-default RLS: enable policies enforcement and REMOVE the previous
-- open "for all to anon" policies. No replacement policies are created on
-- purpose — the service-role gateway is the only path in.
alter table public.agent_sessions enable row level security;
alter table public.agent_messages enable row level security;
alter table public.workspace_files enable row level security;

drop policy if exists "Allow public workspace session access" on public.agent_sessions;
drop policy if exists "Allow public workspace messages access" on public.agent_messages;
drop policy if exists "Allow public workspace files access" on public.workspace_files;

-- Remove direct anonymous/authenticated privileges (defense in depth).
revoke all on public.agent_sessions from anon, authenticated;
revoke all on public.agent_messages from anon, authenticated;
revoke all on public.workspace_files from anon, authenticated;
revoke usage, select on all sequences in schema public from anon, authenticated;