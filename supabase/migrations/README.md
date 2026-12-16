# حالات الترحيلات — ملف بملف

> **المصدر والمبدأ:** كل حالة هنا مقترنة بمصدرها، ولا يُكتب «مطبَّق» بلا مقياس.
> الأعمدة:
> - **`yqzh`** — مشروع اللقطة `yqzhgogmtscoqejuxplv`: المصدر = حزمة الأدلة
>   `tools/evidence/real-verification-2026-12-06.json` (آخر تحديث في الدمج
>   `48d8b50` بتاريخ 2026-12-14: `applied_repo_migrations=16` + `pending`
>   بالاسم) والسرد في `README.md` «تحتوي supabase/migrations/».
> - **`fjvw`** — مشروع الإنتاج `fjvwinhmqrgpegcpkwwb`: **`untested-live` في كل
>   صف** — لا يمكن قياسه من هذه البيئة (النطاقات محجوبة؛ المحاولة الموثّقة في
>   `docs/real-verification-2026-12-15.md` §1)، وحالة غير معروفة لا تُكتب
>   «مطبَّق». الخطة: `docs/ENV-MATRIX.md` §12-ب + `docs/SUPABASE-UNIFY-KIT-AR.md`.
>
> **الترتيب:** الأسماء بالصيغة الزمنية؛ التطبيق اليدوي يسبق الملف المُعاد
> استعادته (أثر `supabase_migrations.schema_migrations` لا يقرأ هذا المجلد).

| الملف | الهدف | `yqzh` (مقيس) | `fjvw` (إنتاج) |
|---|---|---|---|
| `20261203000000_init_schema.sql` | المخطط الأولي (كان `supabase/schema.sql`) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261203000001_add_user_id_auth.sql` | إضافة `user_id` قابل للتعويض للمصادقة | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261203145012_harden_rls_and_owner_token.sql` | تصلّب RLS ونطاق الملكية — **طُبِّق يدوياً ثم استُعيد الملف بايتاً ببايت** من `schema_migrations` | ✅ مطبَّق (أدلة + صف مستعاد) | `untested-live` |
| `20261204000000_atomic_session_sync.sql` | `sync_owned_session` الذرّية (تفويض وكتابة في معاملة واحدة، service_role وحده) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261205000000_message_ordering.sql` | ترتيب رسائل حتمي عبر المزامنة الدفعية | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261206000000_user_connectors.sql` | تخزين موصلات OAuth مشفّر لكل مستخدم (Incremental Consent) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261206000001_revoke_user_connectors_seq_privs.sql` | إغلاق فجوة P3: سحب صلاحيات التسلسل المتبقية | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261206000002_revoke_workspace_files_seq_privs.sql` | إغلاق فجوة P3-b: سحب صلاحيات تسلسل الملفات | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261207000000_claim_idempotency.sql` | F9a — ادّعاء جلسة مقاوم للتكرار (`session_op_idempotency`) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261208000000_retention.sql` | سياسة الاحتفاظ: `purge_expired_data` / `purge_owner_data` (service_role) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261209000000_purge_user_data.sql` | أساس محو بيانات المستخدم (دالة — بلا API بعد) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261210000000_response_cache.sql` | الذاكرة الدلالية `vector(128)` + HNSW + `match_response_cache` | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261211000000_offline_queue.sql` | طابور المهام للوضع غير المتصل (سحب ذرّي + إعادة جدولة) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261212000000_semantic_probe_samples.sql` | عينات قياس الكاش الدلالي (بصمات فقط) | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261213000000_function_public_execute.sql` | إغلاق `EXECUTE` الموروث على الدوال | ✅ مطبَّق (الأدلة) | `untested-live` |
| `20261213000001_fix_rows_today_revoke.sql` | ترحيل إصلاحي — **مثيل صفّ `20261208000328` المستعاد يدوياً** (الملف أُعيد لاحقاً) | ✅ مطبَّق (أدلة + صف مستعاد) | `untested-live` |
| `20261214000000_purge_preview.sql` | معاينة/تنفيذ المحو المحكوم (#111) — بلا جدول جديد | ⚠️ **تعارض مفتوح**: حزمة الأدلة = `pending` بالاسم، و`README.md` يدّعي «سُجّل … بالإصدار `20261213070932`» — لم يُقَس من هنا ⇒ `untested-live` حتى إعادة القياس | `untested-live` |
| `20261215000000_personal_workspace.sql` | مساحة عمل شخصية بلا مخزن ملفات إضافي | ⏸️ **محلي فقط** — لم يُطبَّق على مشروع حي؛ [دليل التفعيل](../../docs/TENANT-ROLLOUT-AR.md) | `untested-live` |

## قواعد القراءة

1. `✅ مطبَّق (الأدلة)` = موجود في `applied_repo_migrations` بحزمة الأدلة
   المقيسة، لا في السرد وحده.
2. أي صف `pending` أو «تعارض» = **لا يُطبَّق صامتاً**: التطبيق خطوة يدوية
   موثّقة، وحزمتان (`purge_preview` · `personal_workspace`) تنتظران قرار المالك.
3. عمود الإنتاج `untested-live` لا يُغيَّر إلى ✅ إلا بقياس حيّ على `fjvw`
   (استعلام قراءة فقط — `supabase/checks/PROD-READONLY-AUDIT.sql`) مع تسجيل
   النتيجة في `docs/real-verification-*.md`.
4. هذا الملف تحت حراسة `tests/migrationsReadme.test.ts`: كل ملف `.sql` له
   صف، وكل صف يشير لملف حقيقي، وكل صف إنتاج موسوم `untested-live`.
