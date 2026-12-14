-- 20261230000000_agent_spend_ledger.sql — سجل إنفاق الوكلاء
--
-- الغرض: دفتر إضافي فقط (append-only) يثبت لكل مهمة: ما حُجز عند الإدراج
-- في الطابور، وما سُوّي عند النجاح، وما فشل بصفر. الوحدات «وحدات تخطيط
-- داخلية» (تقدير كلفة قبل التشغيل × معامل الوضع) لا عملة مزوّد — الفصل
-- موثق في src/lib/taskBudget.ts. لا أسرار هنا: لا مفاتيح، لا نصوص طلبات،
-- معرفات وعددات فقط. الكتابة والقراءة عبر service_role حصرًا (RLS مرفوض
-- افتراضيًا كجدول الطابور).

do $$
begin
  create table if not exists public.agent_spend_ledger (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    job_id uuid,
    kind text not null,
    units int not null default 0,
    estimated_units int,
    cap_units int,
    mode text,
    day date not null default (now() at time zone 'utc')::date,
    basis text,
    created_at timestamptz not null default now(),
    constraint agent_spend_ledger_kind check (kind in ('reserved', 'settled', 'failed')),
    constraint agent_spend_ledger_units check (units >= 0),
    constraint agent_spend_ledger_estimate check (
      estimated_units is null or estimated_units >= 0
    ),
    constraint agent_spend_ledger_cap check (
      cap_units is null or cap_units between 1 and 100000
    )
  );

  create index if not exists agent_spend_ledger_user_created_idx
    on public.agent_spend_ledger (user_id, created_at desc);

  create index if not exists agent_spend_ledger_user_day_idx
    on public.agent_spend_ledger (user_id, day, kind);

  alter table public.agent_spend_ledger enable row level security;
  -- Deny-by-default: لا سياسات إطلاقًا؛ الخدمة فقط تقرأ وتكتب.
  revoke all on table public.agent_spend_ledger from public, anon, authenticated, service_role;
  grant select, insert on table public.agent_spend_ledger to service_role;
exception when insufficient_privilege or undefined_table then
  raise warning 'agent_spend_ledger: skipped (%)', sqlerrm;
end $$;
