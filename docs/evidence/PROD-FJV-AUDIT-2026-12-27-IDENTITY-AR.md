# قياس هوية قاعدة الإنتاج `fjv` — أول مخرج فعلي (2026-12-27)

**من شغّله:** مالك المشروع، يدويًا في SQL Editor على لوحة Supabase — لا هذه الجلسة. موصل Supabase المتاح لهذه الجلسة يرى مشروعًا واحدًا (`yqzhgogmtscoqejuxplv`) ولا يرى `fjvwinhmqrgpegcpkwwb` (قياس `list_projects` في 2026-12-27)، ولا يوجد مسار شبكي من بيئة الجلسة إلى `db.fjvwinhmqrgpegcpkwwb.supabase.co:5432` (`Network is unreachable`) ولا HTTPS إليه (مقطوع في TLS).

**الأداة:** `supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql`، الاستعلام **(1) وحده**، عند الالتزام `e3c3267378d89e2736c271ab4e604f284949b447`. قراءة فقط (`SELECT`)، بلا كتابة وبلا قراءة أسرار أو بيانات شخصية: كتالوج ووجود كائنات وإصدار فقط.

**الشاهد الحاكم على الهوية:** اسم المشروع أعلى SQL Editor — `fjvwinhmqrgpegcpkwwb`. البصمة أدناه مرآة له، لا بديلًا عنه.

## المخرج كما ورد، حرفيًا

```text
db,pg_version,tables,views,sequences,has_workspace_quotas,has_reservations,has_quota_policy,has_account_entitlements,has_drive_file_index,has_response_cache,has_offline_queue,has_pgvector,verdict

postgres,17.12,13,1,2,true,true,true,true,true,true,true,true,LIKELY-PRODUCTION-FJV
```

## قراءة الحقول

| الحقل | القيمة | ما تعنيه |
|---|---|---|
| `db` | `postgres` | اسم قاعدة البيانات الافتراضي في كل مشاريع Supabase — **ليس** معرّف مشروع، ولا يُقرأ كدليل |
| `pg_version` | `17.12` | إصدار PostgreSQL على الإنتاج (≥ 17 ⇒ فرع `MAINTAIN` في (4) فعّال لا معطّل) |
| `tables` / `views` | `13` / `1` | كائنات `public` القابلة للقراءة |
| `sequences` | `2` | تتابعان — يُتوقع أن يكونا `user_connectors_id_seq` و`workspace_files_id_seq`؛ الأسماء تُقاس في (2) و(4-د) |
| كائنات الحصص الأربعة | `true` ×4 | `workspace_quotas` · `workspace_quota_reservations` · `quota_policy` · `account_entitlements` — كلها موجودة |
| `has_drive_file_index` | `true` | جدول فهرس Drive موجود (يُتوقع معه `has_pgvector = true`) |
| `has_response_cache` | `true` | موجود (ترحيله مشروط بامتداد `vector`) |
| `has_offline_queue` | `true` | `offline_agent_queue` موجود |
| `has_pgvector` | `true` | امتداد `vector` مثبَّت |
| `verdict` | `LIKELY-PRODUCTION-FJV` | بصمة تمييزية: كائنا الحصص والاستحقاقات حاضران معًا |

## ما يُثبته هذا القياس

1. **الهوية:** المشروع الذي شُغّل عليه الاستعلام يحمل بصمة `fjv` (كائنا الحصص والاستحقاقات)، لا بصمة `yqzh` (غائبان، 9 جداول). هذا يُغلق سؤال «هل نقيس على القاعدة الصحيحة؟» بشرط أن يكون الاسم أعلى الشاشة صحيحًا.
2. **الحصص موجودة كبنية** على الإنتاج: الأشياء الأربعة كلها حاضرة — «مطبَّقة إنشائيًا».
3. **`pgvector` مثبَّت**، وما يتبعه من كائنات (`drive_file_index` · `response_cache`) موجود.

## ما لا يُثبته — ويجب ألّا يُقرأ منه

- **لا يُثبت عدد الترحيلات المسجّلة ولا مطابقتها.** الرقم `13` جدولًا **متوافق** مع «11 جدولًا + `drive_file_index` + `response_cache`»، لكن «متوافق مع» ليست «مُثبتًا». العدد الدقيق في **(5)**، والتكرارات في **(5-ج)**.
- **لا يقول شيئًا عن الصلاحيات:** (4) · (4-ب) · (4-ج) · (4-د) · (9) لم تُشغَّل بعد. مسألة `workspace_files_id_seq` وصلاحية `service_role` **مفتوحة كما هي**.
- **لا يقول شيئًا عن صفوف الحصص** (`quota_policy` قد تكون فارغة = الفرض مطفأ) ولا عن صفوف الحصص المحسوبة: ذلك في (7-أ) و(7-ب).
- **لا يقول شيئًا عن عدد صفوف فهرس Drive** الفعلي: (8-أ) تقدير و(8-ب) عدّ دقيق.
- **`LIKELY` ليست `PROVEN`.** الحكم مبنيّ على كائنين اثنين قابلين للتغيير بـSQL بسيط؛ الشاهد الحاكم يبقى اسم المشروع في الواجهة.

## الخطوة التالية بالترتيب المتفق عليه

(2) جرد الكائنات → (3) RLS والسياسات → (4) و(4-ب) و(4-ج) و**(4-د)** — وفي (4-د) صفّا التتابعين بأعمدتهما، وهما الفاصل في مسألة صلاحية الكتابة — ثم (5) و(6) و(7) و(8) و(9) و(10).

**لا منح، ولا ترحيل، ولا تغيير إنتاج أو Vercel أو Supabase بناءً على هذا القياس.**
