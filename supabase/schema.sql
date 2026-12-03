-- Supabase Schema for Celasay · Arena Agent Mode
-- Project Ref: yqzhgogmtscoqejuxplv (supabase-aero-cable)

create table if not exists public.agent_sessions (
  id text primary key,
  title text not null,
  mode text not null default 'agent',
  model_id text not null default 'auto',
  repo text not null default 'celiaelazamey-arch/celasay',
  branch text not null default 'main',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

alter table public.agent_sessions enable row level security;
alter table public.agent_messages enable row level security;
alter table public.workspace_files enable row level security;

drop policy if exists "Allow public workspace session access" on public.agent_sessions;
create policy "Allow public workspace session access"
  on public.agent_sessions for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow public workspace messages access" on public.agent_messages;
create policy "Allow public workspace messages access"
  on public.agent_messages for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow public workspace files access" on public.workspace_files;
create policy "Allow public workspace files access"
  on public.workspace_files for all
  to anon, authenticated
  using (true)
  with check (true);

grant usage on schema public to anon, authenticated;
grant all on public.agent_sessions to anon, authenticated;
grant all on public.agent_messages to anon, authenticated;
grant all on public.workspace_files to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
