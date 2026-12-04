-- Encrypted per-user OAuth connector storage (Incremental Consent).
-- Reachable ONLY from server-side routes using SUPABASE_SERVICE_ROLE_KEY.
-- RLS is enabled with NO anon/authenticated policies (deny-by-default).

create table if not exists public.user_connectors (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  account_email text,
  scope text not null default '',
  encrypted_refresh_token text not null,
  encrypted_access_token text,
  access_token_expires_at timestamptz,
  drive_folder_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_user_connectors_user_provider
  on public.user_connectors(user_id, provider);

alter table public.user_connectors enable row level security;

revoke all on public.user_connectors from anon, authenticated;
revoke usage, select on sequence public.user_connectors_id_seq from anon, authenticated;
grant all on public.user_connectors to service_role;
grant usage, select on sequence public.user_connectors_id_seq to service_role;
