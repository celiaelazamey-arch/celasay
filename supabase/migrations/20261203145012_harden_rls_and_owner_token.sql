-- 20261203145012_harden_rls_and_owner_token.sql — تصلّب RLS ونطاق الملكية
--
-- **ملف مستعاد، لا ملف جديد.** هذا الترحيل طُبِّق يدويًا على المشروع الحي
-- `yqzhgogmtscoqejuxplv` بتاريخ 2026-12-03 (الساعة 14:50:12) لكن نصّه لم يكن
-- في الشجرة؛ فكان أي مشروع جديد يُنشأ من `supabase/migrations/` يخرج **بلا**
-- RLS ولا سحب صلاحيات anon/authenticated — أي بفجوة أمنية صامتة.
--
-- الجسم أدناه منقول **بايتًا ببايت** من
-- `supabase_migrations.schema_migrations.statements` في ذلك المشروع
-- (md5 = 8a390c8c4fe4e16e2c7d952060c66b00، 2543 حرفًا). لا تعديل ولا تحسين.
--
-- انحراف موثّق: تعليق السطر الأول يشير إلى `supabase/schema.sql @ 967abc1`،
-- وذلك الملف/الالتزام **غير موجودين في هذا المستودع**. مصدر التصلّب الأصلي
-- خارج الشجرة؛ وهذا الملف هو ما يغلق الفجوة. راجع docs/ENV-MATRIX.md §12.

-- Celasay security hardening (from supabase/schema.sql @ main 967abc1)
-- 1) owner_token column + index for per-browser session ownership
-- 2) deny-by-default RLS: drop the old open anon policies
-- 3) revoke direct anon/authenticated privileges (gateway-only access)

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

alter table public.agent_sessions enable row level security;
alter table public.agent_messages enable row level security;
alter table public.workspace_files enable row level security;

drop policy if exists "Allow public workspace session access" on public.agent_sessions;
drop policy if exists "Allow public workspace messages access" on public.agent_messages;
drop policy if exists "Allow public workspace files access" on public.workspace_files;

revoke all on public.agent_sessions from anon, authenticated;
revoke all on public.agent_messages from anon, authenticated;
revoke all on public.workspace_files from anon, authenticated;
revoke usage, select on all sequences in schema public from anon, authenticated;