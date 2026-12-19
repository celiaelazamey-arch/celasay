# قائمة تحقق مطابقة ترحيلات Supabase واختبار staging

**التاريخ:** 2026-12-19 · **نطاقها:** إعداد ومراجعة فقط؛ لا أوامر كتابة على Supabase أُجريت هنا.

> **قاعدة الإيقاف:** لا `db push`، ولا `migration up`، ولا `migration repair`، ولا SQL كتابة على الإنتاج حتى يطابق سجل الترحيلات بالكامل، وتُثبت بيئة staging المعزولة، وتُراجع نسخة الاستعادة، ويوافق المالك صراحةً. لا تستخدم مرجع الإنتاج للتجربة.

## أ. حقائق البداية المثبتة

- الالتزام الذي بدأ منه التدقيق: `c514ab7779ceb9a1da678f84a3de952d4c581189`.
- مشروع الإنتاج الذي ظهر في الفحص السابق: `yqzhgogmtscoqejuxplv`؛ **محظور كهدف staging**.
- سجل Supabase الحي أظهر **18** مدخلًا، والشجرة المحلية فيها **19** ملف SQL.
- `purge_preview` موجود في السجل الحي لكن بإصدار/طابع زمني غير مطابق لاسم ملف الشجرة (`20261214000000_purge_preview.sql` مقابل version حيّ `20261213070932`). يجب إثبات التطابق بمقارنة المحتوى/الأثر، لا بالاسم وحده.
- ترحيلان محليان غير موجودين في السجل الحي، وغياب أثرهما أكدته قراءة الكتالوج:
  1. `20261215000000_personal_workspace.sql` — دالة `public.ensure_personal_workspace(uuid,text)` غير موجودة.
  2. `20261216000000_semantic_probe_daily_permissions.sql` — عرض `public.semantic_probe_daily` موجود، لكن `anon` و`authenticated` يملكان `SELECT`.
- بصمتا الملفين المحليين، لمنع تطبيق محتوى مختلف عما اختُبر:
  - `personal_workspace`: `742fb1facb27f56e7959a724c73b5c47d0ad2a34f534496a2d76602e845cc805`
  - `semantic_probe_daily_permissions`: `d079b14fff0cc489b2a5787d9b0c1984d913bcf5a457293b1b276d083b95fda6`
- ملاحظة: تقرير `verify_real.py --static-only` يقرأ حزمة evidence تاريخية، لذلك رقم `16/19` وادعاء أن `purge_preview` معلّق فيها **ليس سجل الإنتاج الحالي**.

## ب. بوابة صفر — تعريف staging ومنع استهداف الإنتاج

لا تبدأ قبل إكمال كل بند:

- [ ] يحدد المالك مشروع Supabase staging أو فرع قاعدة بيانات مخصصًا، ويؤكد `project_ref` من لوحة Supabase أو نتيجة قائمة المشاريع.
- [ ] يثبت آليًا أن `STAGING_PROJECT_REF` يختلف عن `yqzhgogmtscoqejuxplv`، وأن حالة المشروع `ACTIVE_HEALTHY`، وأن URL وproject ref وservice key كلها تخص الهدف نفسه.
- [ ] لا تُنسخ بيانات مستخدمين حقيقية إلى staging؛ استخدم حسابًا تجريبيًا اصطناعيًا فقط.
- [ ] تُحدد نقطة استعادة مناسبة لـstaging ويُختبر الرجوع/الاستعادة. قبل الإنتاج يلزم تأكيد نسخة احتياطية مستقلة.
- [ ] الأسرار تُدخل في مدير الأسرار/بيئة staging مباشرة؛ لا تُطبع في السجلات ولا تُلصق في المحادثة أو ملفات Git.
- [ ] لا يغيّر هذا الإجراء متغيرات Vercel Production أو إعدادات المشروع الحي.

**إيقاف:** إذا لم يحدد المالك بيئة staging المعزولة أو تعذر إثبات مرجعها، تبقى الخطوات التالية محلية فقط.

## ج. مطابقة سجل الترحيلات — قراءة فقط

1. احفظ لقطة نصية مؤرخة لسجل الترحيلات البعيد، ثم قائمة الملفات المحلية وبصماتها. يمكن استعمال لوحة Supabase أو أداة CLI المعتمدة لدى المالك. أمر CLI للقراءة المعتادة:

   ```bash
   npx supabase migration list --remote=<STAGING_PROJECT_REF>
   ```

   هذا الأمر يعرض السجل ولا يطبّق ملفات. قد تتطلب هوية CLI نطاق صلاحية `database_write` حتى لقراءة التاريخ؛ إن طلبت الأداة توسيع الصلاحية، **لا توسّعها تلقائيًا**—استخدم واجهة/هوية قراءة معتمدة أو توقّف. لا تستخدم `--yes`.

2. أنشئ جدول مطابقة لكل صف: `local filename · local SHA-256 · remote version · remote name · schema effect confirmed? · decision`. لا تجمع الصفوف بالترتيب أو تقارب الاسم وحدهما.
3. افحص خاصةً التاريخ البديل لـ`purge_preview`: قارن تعريف الدالة/العرض/القيود الناتجة مع ترحيل الملف المحلي. لا تعلّم نسخة محلية بأنها «مطبقة» لمجرد وجود اسم قريب.
4. سجل كل ترحيل بعيد بلا ملف محلي (مثل التاريخ القديم) وكل ملف محلي غير موجود بعيدًا؛ اشرح لماذا هو متوافق أو ما الإجراء المقترح. يجب حل أي ترحيل سابق إضافي غير معروف قبل متابعة التطبيق.
5. لا تستخدم `migration repair` لتجميل الجدول. لا يُستخدم إلا بعد إثبات أن أثر الإصدار الذي سيُعلَّم «applied» موجود فعلًا ومطابق؛ تعديل التاريخ لا ينفّذ SQL.
6. لا تستخدم `migration up --remote` إلا إذا أظهرت المطابقة أن **كل** الترحيلات المعلقة التي سيطبقها الأمر معروفة ومراجعة، وأنه لن يعيد تشغيل تاريخ قديم بسبب الاختلافات. لا تضف `--include-all` لتجاوز تحذير.

**مخرج البوابة:** جدول مطابقة يوقعه مراجع قاعدة البيانات والمالك. إن بقيت أي خانة مجهولة: `STOP`، ولا تُرسل DDL.

## د. تحقق الاعتماديات قبل التطبيق على staging

نفّذ استعلامات catalog فقط، بلا قراءة صفوف مستخدمين. يفضّل تشغيلها في محرر SQL على staging بعد التحقق من مرجع المشروع:

```sql
select current_database() as database_name,
       current_user as connected_role,
       current_setting('transaction_read_only') as transaction_read_only,
       to_regclass('public.agent_sessions') is not null as agent_sessions_exists,
       to_regclass('public.semantic_probe_daily') is not null as semantic_probe_daily_exists,
       to_regclass('public.semantic_probe_samples') is not null as semantic_probe_samples_exists;

select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'agent_sessions'
order by ordinal_position;

select p.oid::regprocedure as function_name,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_catalog.pg_proc p
where p.oid = to_regprocedure('public.ensure_personal_workspace(uuid,text)');

select c.relname,
       c.relrowsecurity as rls_enabled,
       has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon_table_access,
       has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as authenticated_table_access,
       has_table_privilege('service_role', c.oid, 'select,insert,update,delete') as service_table_access
from pg_catalog.pg_class c
where c.oid = to_regclass('public.agent_sessions');

select conname, pg_get_constraintdef(oid) as definition
from pg_catalog.pg_constraint
where conrelid = to_regclass('public.agent_sessions') and contype = 'f';
```

المطلوب قبل الترحيل: جدول `agent_sessions` موجود ويحوي `id`, `title`, `user_id`, `owner_token`, `updated_at`؛ RLS مفعّل، لا صلاحيات DML لـ`anon/authenticated`، وصلاحيات الخدمة مناسبة؛ ويوجد قيد ملكية يربط `user_id` بـ`auth.users(id)`. العرض `semantic_probe_daily` موجود؛ وأي تعريف سابق للدالة الجديدة مفهوم. اختلاف مخطط الجدول أو غياب العرض أو تغير قيد الملكية يعني إيقافًا ومراجعة الترحيلات السابقة، لا تعديل SQL في اللحظة الأخيرة.

## هـ. بوابة محلية قبل staging

شغّل من الالتزام الذي سيُختبر، ومن دون أي متغيرات تشير إلى الإنتاج:

```bash
sha256sum supabase/migrations/20261215000000_personal_workspace.sql \
  supabase/migrations/20261216000000_semantic_probe_daily_permissions.sql
npx vitest run tests/migrationOwnership.test.ts tests/semanticProbeSql.test.ts tests/tenantCore.test.ts
npm run gate
```

الاختبارات المطلوبة موجودة بالفعل:

- `migrationOwnership.test.ts`: إنشاء مساحة عمل مرة واحدة، الإعادة ترجع نفس المعرف، ارتباطها بالمعاينة والمحو، والصلاحية محصورة في `service_role`.
- `semanticProbeSql.test.ts`: العرض لا يمنح `SELECT` لـ`PUBLIC/anon/authenticated`، ويمنحه للخدمة فقط.
- `tenantCore.test.ts`: عقد مسار provisioning والحراسة بمشروع مثبت وقائمة cohort.

يجب أن تمر البوابات كاملة؛ لا تتجاوز اختبارًا ولا تُخفض عتبة لتسريع الترحيل.

## و. تطبيق staging — بعد اجتياز المطابقة فقط

الترتيب المقصود بسبب الاعتمادية:

1. `20261215000000_personal_workspace.sql` ينشئ RPC التي تعتمد على `agent_sessions`.
2. `20261216000000_semantic_probe_daily_permissions.sql` يسحب صلاحية العرض ويمنح `SELECT` للخدمة فقط؛ يفترض وجود `semantic_probe_daily` من ترحيل سابق.

- [ ] يعرض سجل staging أن الملفات السابقة غير مطبقة وأن جميع الترحيلات الأقدم مطابقة.
- [ ] تُطبَّق آلية الترحيل الرسمية على staging فقط. إذا كان سجلّ staging مختلفًا، لا تُنفّذ الأمر الجامع؛ اكتب خطة تسوية سجل منفصلة أولًا.
- [ ] بعد التنفيذ، أعد عرض سجل الترحيلات وتأكد من أن الإصدارين سُجّلا وفق نظام النسخ المتفق عليه.
- [ ] افحص نتائج الصلاحيات أدناه.
- [ ] نفّذ اختبار التطبيق بحساب staging اصطناعي واحد فقط، ثم نظّف بياناته عبر إجراء staging معتمد.

### فحص صلاحيات `semantic_probe_daily`

```sql
select c.relkind,
       has_table_privilege('anon', c.oid, 'select') as anon_select,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_select,
       has_table_privilege('service_role', c.oid, 'select') as service_select
from pg_catalog.pg_class c
where c.oid = to_regclass('public.semantic_probe_daily');
```

**النتيجة المطلوبة حرفيًا:** صف واحد، `relkind = 'v'`, `anon_select = false`, `authenticated_select = false`, `service_select = true`.

تحقق أيضًا من ACL الصريحة، لا من دالة المساعدة فقط:

```sql
select pg_get_userbyid(a.grantee) as grantee,
       a.privilege_type,
       a.is_grantable
from pg_catalog.pg_class c
cross join lateral pg_catalog.aclexplode(c.relacl) a
where c.oid = to_regclass('public.semantic_probe_daily')
order by grantee, privilege_type;
```

المسموح للخدمة هو `SELECT` فقط؛ لا `PUBLIC` grant ولا `anon` ولا `authenticated`. لا تسجل قيم المؤشرات في تقرير الإغلاق؛ سجّل verdict الصلاحيات فقط.

### فحص RPC `ensure_personal_workspace`

```sql
select p.oid::regprocedure as function_name,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'execute') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'execute') as service_execute
from pg_catalog.pg_proc p
where p.oid = to_regprocedure('public.ensure_personal_workspace(uuid,text)');
```

**النتيجة المطلوبة:** صف واحد؛ `security_definer = false` (security invoker)، `search_path` يضم `pg_catalog, public`، `anon_execute = false`, `authenticated_execute = false`, `service_execute = true`.

### اختبار سلوكي لمساحة العمل — staging فقط

- [ ] أنشئ/اختر حسابًا تجريبيًا اصطناعيًا في staging، وتحقق أن UUID يخصه.
- [ ] عبر إعدادات Preview/staging فقط، ثبّت `CELASAY_APPROVED_PROJECT_REF` على مشروع staging، واجعل `CELASAY_PROVISIONING=true`، وأضف UUID الاختبار وحده إلى `CELASAY_PROVISIONING_USER_IDS`. لا تضع هذه القيم في Production.
- [ ] سجّل الدخول إلى نسخة staging ثم أرسل طلب `POST /api/supabase` من الأصل نفسه بجلسة ذلك المستخدم وJSON `{"action":"provision","lang":"ar"}`.
- [ ] الطلب الأول يجب أن يعيد 2xx و`ok:true` و`created:true` ومعرف جلسة غير فارغ.
- [ ] أعد الطلب نفسه: يجب أن يعيد المعرف نفسه و`created:false`؛ لا يُنشأ صف ثانٍ.
- [ ] تحقّق من صف واحد مملوك لـUUID الاختبار فقط، وأن `preview_user_data` يرى مساحة الاختبار، وأن اختبار محرك المحو المحلي يثبت شمول المساحة. لا تشغّل مسار purge على بيانات غير اصطناعية.
- [ ] اختبر `CELASAY_PROVISIONING=false` أو مستخدمًا خارج cohort: يجب أن يظل provisioning مرفوضًا (`503 provisioning-disabled`) ولا تُنشأ جلسة.
- [ ] نظّف حساب الاختبار وبياناته في staging، ثم أعد متغيرات provisioning إلى الإيقاف/المحو.

### معايير دخانية إضافية: الإعادة والتزامن و503

**الإعادة المتتابعة:** أرسل طلبين صحيحين لنفس مستخدم staging واللغة نفسها. الأول: `2xx`, `ok:true`, `created:true`; الثاني: `2xx`, `ok:true`, `created:false`; يجب تطابق `id` وأن يبقى عدد جلسات ذلك المستخدم قبل/بعد = `+1` فقط. فقدان استجابة الطلب الأول ثم إعادة الطلب يجب أن يعطي السلوك نفسه، لا جلسة ثانية.

**التزامن الحقيقي:** أرسل طلبَي `provision` متزامنين للحساب التجريبي نفسه من اتصالين/طلبين مستقلين، مع حاجز يبدأهما معًا. يجب أن ينجحا، يعيدا `id` واحدًا، ويظهر `created:true` مرة واحدة و`created:false` مرة واحدة، وينشئا صفًا واحدًا فقط. نفّذها على staging فقط؛ اختبار `tests/postgres-isolation.mjs` يحتوي مسار تزامن محليًا اختياريًا، ويمكن تشغيله بـ`POSTGRES_BIN=... npm run test:postgres` فقط إذا توفرت أدوات PostgreSQL المحلية. غياب `POSTGRES_BIN` هو **SKIPPED لا PASS**، ولا يبرر اختبار التزامن على الإنتاج.

**تفسير رموز 503 (كلها ليست متكافئة):**

| الحالة | النتيجة المتوقعة | حكم الدخان |
|---|---|---|
| provisioning مطفأ أو المستخدم خارج cohort | `503 provisioning-disabled`، ولا RPC ولا صف جديد | نجاح لاختبار الرفض المغلق |
| مفتاح خدمة Supabase غير مضبوط | `503 supabase-not-configured` قبل RPC | فشل preflight؛ لا تفعّل الميزة |
| مستخدم مصادق ومسموح + staging مضبوط + الترحيل مطبق وRPC تعمل | `2xx` مع حقول `ok/id/created` الصحيحة | معيار النجاح الأساسي |
| RPC غائبة أو PostgREST يرفضها/غير متاح | `503 workspace-unavailable` | فشل rollout؛ أوقف cohort وافحص سجل الترحيل، لا تعاود الطلب بلا حد |
| مصادقة مفقودة/فاشلة أو CSRF غير صحيح | رفض قبل RPC (401/403 وفق الحارس) | نجاح حراسة؛ لا تسجل رمز دخول أو cookie |

لا تُعتبر معالجة `503` بإرجاع `2xx` أو fallback محلي نجاحًا. بعد تفعيل staging، لا يُقبل أي `503` للمستخدم المدرج مع إعداد صحيح؛ أما الحالات المقصودة أعلاه فتبقى مرفوضة مغلقًا. اختبارات `tests/tenantCore.test.ts` تغطي حاليًا رفض cohort وغياب RPC عبر mock، و`tests/migrationOwnership.test.ts` تغطي idempotence؛ لا يُدَّعى أن mock يثبت اتصال staging.

**إيقاف فوري:** 500/503 غير متوقع، UUID خارج cohort، اختلاف project ref، تكرار جلسات، أي grant عام، أو وجود بيانات ليست للاختبار. أوقف التفعيل، احتفظ بسجلات منقاة، ولا تحاول إصلاحًا مباشرًا على الإنتاج.

## ز. قرار الانتقال إلى الإنتاج

لا ينتقل التغيير للإنتاج إلا بعد تحقق كل الشروط:

- [ ] جدول الترحيلات موقّع ومطابق؛ كل version قديم مختلف فُسّر، ولا ملفات pending مجهولة.
- [ ] الاختبارات المحلية وبوابات CI للالتزام المراد نشره خضراء؛ فحص ما بعد النشر يعيد SHA المتوقع.
- [ ] اختبارات staging للصلاحيات والـRPC تنجح كما هو محدد، مع سجل دليل منقح لا يحوي مفاتيح أو بيانات حساب.
- [ ] نسخة احتياطية/خطة استعادة مؤكدة، ومالك Supabase يعطي موافقة صريحة على نافذة التنفيذ.
- [ ] يطبّق مالك قاعدة البيانات migration workflow المتفق عليه **على الإنتاج وحده** بعد إعادة قراءة project ref. لا تستعمل `db push` قبل حسم اختلاف `purge_preview` وبقية التاريخ.
- [ ] بعد التطبيق، أعد استعلامات catalog نفسها على الإنتاج، وتحقق أن `anon/authenticated` لا يقرآن العرض وأن `service_role` وحده يملك RPC الجديدة.
- [ ] لا توسّع provisioning cohort إنتاجيًّا في هذه الخطوة. تفعيلها لاحقًا قرار مستقل، بمالك، وبمستخدمين تجريبيين محددين.
- [ ] راقب `/api/health` و`/api/supabase` والسجلات المنقّاة بعد التغيير؛ إذا فشل شرط صلاحيات أو رجعت 5xx، أوقف cohort provisioning وأعد النظر قبل أي خطوة أخرى.

## ح. خطة رجوع آمنة

- ترحيل الصلاحيات **لا يُرجع** منحًا إلى `anon/authenticated`؛ لا تستخدم `GRANT` رجوعيًا لإخفاء مشكلة.
- إذا أخفق provisioning في staging أو الإنتاج بعد النشر، أوقف العلم/قائمة cohort فورًا. ترك الدالة الإضافية موجودة أكثر أمانًا من `DROP FUNCTION` عشوائيًا، ولا توجد حاجة إلى إدخال بيانات جديدة.
- لا تُرجع ملف migration إلى حالة `reverted` في السجل إلا بعد قرار واعٍ ومراجعة اعتماديات؛ إصلاح ledger ليس rollback للـDDL.
- إذا كشف التحقق أن عملية سابقة طبقت ترحيلًا أقدم بشكل جزئي، توقف واحتفظ بالقياسات قبل أي كتابة أو استعادة.

## ط. نموذج سجل الإغلاق

```text
staging_project_ref: (يملؤه المالك خارج المحادثة)
production_project_ref_rechecked: yes/no
migration_list_before_sha256: …
migration_mapping_reviewed_by: …
backup_or_restore_point: …
local_checks: PASS/FAIL
staging_function_acl: PASS/FAIL
staging_view_acl: PASS/FAIL
staging_first_provision: PASS/FAIL (created=true)
staging_retry: PASS/FAIL (same id, created=false)
negative_cohort_test: PASS/FAIL
cleanup: PASS/FAIL
owner_approval_for_production: yes/no
production_change: NOT STARTED / APPROVED / COMPLETED
post_change_health_sha: …
```

**حالة هذه القائمة عند إنشائها:** غير منفذة؛ مشروع staging لم يُحدَّد في هذا الإجراء، ولم يُنفَّذ أي SQL.
