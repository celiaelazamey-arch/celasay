-- 20261213000000_function_public_execute.sql — إغلاق EXECUTE الموروث على دالات public
--
-- المشكلة (مقيسة حياً 2026-12-07 على yqzhgogmtscoqejuxplv):
--   Supabase يعرّف **default privileges** على المخطط public تمنح anon و
--   authenticated صلاحية EXECUTE على كل دالة جديدة، **صراحةً لهذين الدورين**:
--     pg_default_acl / objtype 'f' / nspname 'public'
--     → {postgres=X, anon=X, authenticated=X, service_role=X}
--
--   الأثر على شكل ACL: الدالة الجديدة في هذه القاعدة **لا تحمل مدخل PUBLIC**
--   (`=X/`) الذي تعطيه PostgreSQL افتراضياً. لأن المنح صريح للدورين، فإن:
--     • `revoke ... from public`        → **لا يفعل شيئاً** (لا مدخل PUBLIC)
--     • `revoke ... from anon`          → يعمل على anon وحده
--     • `from public, anon, authenticated` → يُغلق الحالتين
--
--   هذا بالضبط ما جعل الترحيل السابق يبدو صحيحاً وهو ليس كذلك:
--     20261212000000 سحب purge من `anon, authenticated` (فنجح) ولم يسحب
--     semantic_probe_rows_today إطلاقاً ⇒ بقيت anon_exec = true.
--     ثم محاولة سحب استهدفت `public` وحدها ⇒ بقيت true أيضاً.
--     الدليل: ACL الفعلي كان `=X/postgres | anon=X | authenticated=X | ...`
--
--   مُستبعَد بالقياس (فرضية كانت خاطئة، لا تُكتب كحقيقة): أن `grant execute
--   to service_role` بعد السحب يعيد فتح anon — اختُبر داخل معاملة، والنتيجة
--   anon_exec = false بعد revoke + grant.
--
--   الأثر قبل الإصلاح: **لا تسريب** — الجداول عليها revoke + RLS بصفر سياسات،
--   فنداء anon يفشل بـ 42501 permission denied for table (مُقاس). لكن الحماية
--   كانت تعتمد على الطبقة الثانية وحدها. صلاحية لم نمنحها لا يجوز أن تبقى.
--
-- الحارس: tests/migrationOwnership.test.ts §«كل دالة محميّة من anon/authenticated».
-- نطاق الترحيل: الصلاحيات وحدها — لا يعيد تعريف دالة، ولا يلمس جدولاً أو صفاً.

-- 1) دالات العينات (ترحيل 20261212000000) -------------------------------------
revoke all on function public.semantic_probe_rows_today() from public, anon, authenticated;
revoke all on function public.purge_semantic_probe_samples(int) from public, anon, authenticated;

-- 2) دالة الذاكرة الدلالية (ترحيل 20261210000000) — سحبها القديم استهدف anon وحده
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'match_response_cache'
  ) then
    execute 'revoke all on function public.match_response_cache(uuid, vector, float8, int) from public, anon, authenticated';
  else
    -- بلا pgvector (PGlite مثلاً) الدالة غير موجودة، ولا شيء يُسحب.
    raise notice 'match_response_cache absent — nothing to revoke';
  end if;
end;
$$;

-- 3) تأكيد داخل الترحيل: يفشل بصوت عالٍ إن بقي أي منفذ مفتوح ---------------
do $$
declare
  v_leak text;
begin
  select string_agg(p.proname, ', ') into v_leak
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('semantic_probe_rows_today', 'purge_semantic_probe_samples', 'match_response_cache')
    and (
      has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('authenticated', p.oid, 'execute')
    );
  if v_leak is not null then
    raise exception 'function execute still granted to anon/authenticated: %', v_leak;
  end if;
end;
$$;
