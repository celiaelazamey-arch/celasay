-- Add nullable user_id for Supabase Auth (apply after 20261203000000_init_schema.sql)
-- Keeps owner_token for legacy/anonymous sessions; RLS remains deny-by-default.

alter table public.agent_sessions
  add column if not exists user_id uuid
  references auth.users(id) on delete cascade;

create index if not exists idx_agent_sessions_user
  on public.agent_sessions(user_id);
