-- 20261216000000_semantic_probe_daily_permissions.sql — صلاحيات عرض المؤشرات
--
-- كان العرض يُنشأ دون ACL صريح. في PostgreSQL النظيفة هذا يعني صلاحية المالك،
-- لكن default privileges قد تختلف بين Supabase projects. لا نعتمد على الافتراض:
-- نسحب أي منحة موروثة من PUBLIC/anon/authenticated ثم نمنح القراءة للخدمة فقط.
-- هذا الترحيل لا يغيّر تعريف العرض ولا يثبت حالة مشروع إنتاج حتى يُقرأ كتالوجه.

revoke all on table public.semantic_probe_daily from public, anon, authenticated;
grant select on table public.semantic_probe_daily to service_role;
