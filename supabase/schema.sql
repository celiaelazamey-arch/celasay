-- Supabase Schema for Celasay Arena Agent Mode
-- Run this migration inside your Supabase SQL Editor

create extension if not exists "uuid-ossp";

create table if not exists public.agent_sessions (
  id uuid primary key default uuid_generate_v4(),
  title text not null,
  mode text not null default 'agent',
  model_id text not null default 'auto',
  repo text not null default 'celiaelazamey-arch/celasay',
  branch text not null default 'main',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agent_messages (
  id uuid primary key default uuid_generate_v4(),
  session_id uuid not null references public.agent_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  thinking text,
  thinking_duration_ms integer,
  tool_calls jsonb default '[]'::jsonb,
  battle_candidates jsonb,
  battle_vote text check (battle_vote in ('A', 'B', 'tie')),
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_files (
  id uuid primary key default uuid_generate_v4(),
  session_id uuid not null references public.agent_sessions(id) on delete cascade,
  path text not null,
  language text not null default 'html',
  content text not null,
  updated_at timestamptz not null default now(),
  unique (session_id, path)
);

create index if not exists idx_agent_messages_session on public.agent_messages(session_id);
create index if not exists idx_workspace_files_session on public.workspace_files(session_id);
