-- 20261212000000_semantic_probe_samples.sql — عينات قياس الكاش الدلالي (بلا نصوص)
--
-- الغرض: جمع أزواج حقيقية لضبط عتبة 0.92 والحارس البنيوي لاحقاً. البيانات
-- أرقام وبصمات فقط: لا نص موجّه، لا معرّف مستخدم، لا IP، لا ردّ نموذج.
-- التصميم والقرارات: docs/SEMANTIC-SAMPLE-COLLECTION-AR.md
--
-- الحماية (ثلاث طبقات):
--   1. RLS مفعّل وصفر سياسات ⇒ لا وصول anon/authenticated أصلاً.
--   2. revoke كل الصلاحيات عن anon/authenticated، والكتابة لـ service_role وحدها.
--   3. قيد `check` على كل عمود رقمي يمنع القيم الخارجة عن النطاق قبل أي كتابة.
--
-- الاحتفاظ: 30 يوماً. الحذف دالة + مسار cron، وليس افتراضاً في وثيقة:
--   public.purge_semantic_probe_samples() — انظر §6.
--
-- ملاحظة توافق: بلا إضافات خارجية (لا pgvector هنا). يعمل على PGlite وعلى
-- Supabase بنفس النص.

-- 1) الجدول --------------------------------------------------------------------
create table if not exists public.semantic_probe_samples (
  id uuid primary key default gen_random_uuid(),
  collected_at timestamptz not null default now(),

  -- بصمة الزوج: sha256(النص أ ‖ 0x00 ‖ النص ب). لا تُعكس، ولا تحمل أي نص.
  -- الغرض الوحيد: عدّ تكرار الزوج نفسه بلا تخزينه.
  pair_fingerprint bytea not null check (octet_length(pair_fingerprint) = 32),

  -- التشابه الجيبي المقيس [0,1]، والمسافة عن العتبة 0.92 (سالبة = تحت العتبة).
  similarity numeric(6, 5) not null check (similarity >= 0 and similarity <= 1),
  distance_from_threshold numeric(6, 5) not null,

  -- هل خُدم الطلب فعلاً من الكاش؟
  served boolean not null,

  -- إشارة الحارس البنيوي: نسبة الكلمات المشتركة، وعدد الكلمات الفارقة.
  shared_tokens_ratio numeric(6, 5) not null
    check (shared_tokens_ratio >= 0 and shared_tokens_ratio <= 1),
  differing_token_count smallint not null check (differing_token_count >= 0),

  -- أطوال الكلمات: لاختبار فرضية «الخطر يتزايد مع الطول».
  tokens_a smallint not null check (tokens_a > 0),
  tokens_b smallint not null check (tokens_b > 0),

  language text not null check (language in ('ar', 'en', 'mixed')),

  -- شرط الاتساق: إن خُدم، فلا بد أن يكون التشابه قد بلغ العتبة.
  constraint semantic_probe_served_implies_threshold
    check (not served or similarity >= 0.92)
);

comment on table public.semantic_probe_samples is
  'عينات قياس الكاش الدلالي: أرقام وبصمات فقط، بلا أي نص أو معرّف مستخدم.';
comment on column public.semantic_probe_samples.pair_fingerprint is
  'sha256(a || 0x00 || b) — لعدّ تكرار الزوج بلا تخزينه.';

-- 2) فهارس للتقارير (لا فهرس على البصمة: التقارير تجميعية لا بحث بالمفتاح) ---
create index if not exists semantic_probe_collected_idx
  on public.semantic_probe_samples (collected_at desc);

-- يخدم سؤال «كم فخاً مؤكداً في آخر 24 ساعة» مباشرة.
create index if not exists semantic_probe_trap_idx
  on public.semantic_probe_samples (collected_at desc)
  where served and differing_token_count > 0;

-- 3) عزل الوصول ---------------------------------------------------------------
alter table public.semantic_probe_samples enable row level security;
revoke all on public.semantic_probe_samples from anon, authenticated;
grant select, insert, delete on public.semantic_probe_samples to service_role;

-- 4) سقف يومي من جهة القاعدة (لا يُترك للعميل وحده) ---------------------------
-- الحد 5000 صفاً/يوم كما في التصميم. يُفرض هنا لأن مسار الكتابة قد يتغيّر،
-- والسقف يجب أن يبقى حيث البيانات.
create or replace function public.semantic_probe_rows_today()
returns bigint
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select count(*) from public.semantic_probe_samples
  where collected_at >= date_trunc('day', now() at time zone 'utc');
$$;

-- نفس القاعدة: بلا هذا السطر يبقى EXECUTE ممنوحاً لكل مستخدم عبر PUBLIC.
revoke all on function public.semantic_probe_rows_today() from public, anon, authenticated;
grant execute on function public.semantic_probe_rows_today() to service_role;

-- 5) عرض المؤشرات — كل ما يحتاجه تقرير 24 ساعة، بلا لمس النصوص -----------------
-- المنطق في SQL لا في TypeScript: التجميع يجب أن يكون قابلاً للتحقق من psql.
create or replace view public.semantic_probe_daily as
with windowed as (
  select *
  from public.semantic_probe_samples
  where collected_at >= now() - interval '24 hours'
)
select
  count(*)::bigint as total_pairs,
  count(*) filter (where served)::bigint as served_pairs,
  count(*) filter (where served and differing_token_count > 0)::bigint as trap_pairs,
  case
    when count(*) filter (where served) = 0 then 0::numeric
    else round(
      (count(*) filter (where served and differing_token_count > 0))::numeric
        / (count(*) filter (where served))::numeric,
      5)
  end as trap_rate,
  -- الحد الأدنى للعينة قبل أي إنذار: 100 استعلام مخدوم (§2 من المستند).
  (
    count(*) filter (where served) >= 100
    and count(*) filter (where served and differing_token_count > 0) >= 5
    and (
      (count(*) filter (where served and differing_token_count > 0))::numeric
        / (count(*) filter (where served))::numeric
    ) >= 0.03
  ) as alert_threshold_reached,
  min(similarity) as min_similarity,
  max(similarity) as max_similarity,
  avg(similarity) as avg_similarity
from windowed;

comment on view public.semantic_probe_daily is
  'مؤشرات 24 ساعة: معدل الفخاخ وقرار الإنذار. عتبة الإنذار: ≥3% من المخدوم و≥5 فخاخ و≥100 استعلام.';

-- 6) الاحتفاظ 30 يوماً — دالة صريحة لا تعتمد على ذاكرة المشغّل -----------------
create or replace function public.purge_semantic_probe_samples(p_retain_days int default 30)
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_deleted bigint;
begin
  if p_retain_days is null or p_retain_days < 1 or p_retain_days > 365 then
    raise exception 'invalid-retain-days' using errcode = '22023';
  end if;
  delete from public.semantic_probe_samples
  where collected_at < now() - make_interval(days => p_retain_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- `from anon, authenticated` وحدها لا تكفي: PostgreSQL يمنح EXECUTE لـ PUBLIC
-- تلقائياً عند إنشاء الدالة، و`anon` يرث من PUBLIC. القياس الحي بعد التطبيق
-- (2026-12-07) أثبت ذلك: `has_function_privilege('anon', ...)` = true.
revoke all on function public.purge_semantic_probe_samples(int) from public, anon, authenticated;
grant execute on function public.purge_semantic_probe_samples(int) to service_role;

-- 6.5) الجدولة — نفس الترحيلة، محروسة، لأن «غير مجدول» ليس احتفاظاً -------------
--    ملاحظة صدق: مهمة `celasay-retention-daily` أُنشئت يدوياً على المشروع الحي
--    ولم تكن معلنة في المستودع. هذا القسم يجعل كل جدولة معلنة ومتكررة بأمانة.
--    `cron.schedule` يرفض الاسم المكرر، فهو `if not exists` بطبيعته.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'celasay-retention-daily',
      '15 3 * * *',
      'select public.purge_expired_data();'
    );
    -- جدولة تنظيف العينات بعد 30 يوماً (03:45 UTC، بعد مهمة الاحتفاظ العامة).
    perform cron.schedule(
      'celasay-semantic-probe-purge',
      '45 3 * * *',
      'select public.purge_semantic_probe_samples(30);'
    );
  else
    raise notice 'pg_cron unavailable — retention jobs must be scheduled by the owner';
  end if;
exception
  when others then
    -- Extensions/plan differences must not block the data-protection migration:
    -- the table and the function exist either way; only the timer is missing.
    raise warning 'cron scheduling skipped: %', sqlerrm;
end;
$$;

-- 7) الحذف الكامل (GDPR) — بلا إعادة تعريف purge_user_data --------------------
--    الترحيلات السابقة تعرّفه بالفعل (آخرها 20261211000000_offline_queue.sql).
--    إعادة تعريفه هنا بنسخة منقوصة تمحو سلوكاً أُضيف هناك (حذف طابور المهام)،
--    وهو ما كشفه tests/offlineQueueSql.test.ts: بقيت مهمة مستخدم بعد الحذف
--    الكامل. الصواب أن يُغيّر الترحيل ما يملكه فقط.
--
--    العينات بلا معرّف مستخدم، فلا يمكن نسبتها إلى شخص ولا التأكد من أنها
--    ليست مشتقة من بياناته ⇒ أي حذف كامل يُفرّغ الجدول. التنفيذ في طبقة
--    الخدمة حيث تُستدعى الدالة، وليس بإعادة تعريفها هنا.
comment on table public.semantic_probe_samples is
  'عينات قياس الكاش الدلالي: أرقام وبصمات فقط، بلا أي نص أو معرّف مستخدم. تُفرَّغ عند أي طلب حذف كامل للمستخدم (docs/DATA-RETENTION.md).';
