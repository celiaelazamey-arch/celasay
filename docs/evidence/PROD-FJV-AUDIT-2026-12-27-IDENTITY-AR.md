# قياس قاعدة الإنتاج `fjv` — الهوية والكائنات وRLS والتتابعات والسجل والحصص وصلاحيات الجداول والدوال (2026-12-27)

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

## المخرج الثاني: (2) جرد الكائنات

```text
S,sequence,2,"user_connectors_id_seq, workspace_files_id_seq"
r,table,13,"account_entitlements, agent_messages, agent_sessions, drive_file_index, offline_agent_queue, quota_policy, response_cache, semantic_probe_samples, session_op_idempotency, user_connectors, workspace_files, workspace_quota_reservations, workspace_quotas"
v,view,1,semantic_probe_daily
```

**مقارنة مع الشجرة (قياس قابل للتكرار):** استخراج `create table … public.X` من 24 ملف ترحيل يعطي **13 اسمًا**، وdiff مع أسماء `fjv` **فارغ**؛ والعرض الوحيد `semantic_probe_daily` مطابق أيضًا. أي: **لا جدول ناقص ولا جدول زائد**. (هذا يثبت *مجموعة الأسماء*، لا *تسجيل الترحيلات* — ذاك (5).)

## المخرج الثالث: (3) RLS والسياسات

```text
account_entitlements,true,false,0,-1,OK          offline_agent_queue,true,false,0,-1,OK
agent_messages,true,false,0,60,OK                quota_policy,true,false,0,-1,OK
agent_sessions,true,false,0,11,OK                response_cache,true,false,0,-1,OK
drive_file_index,true,false,0,42,OK              semantic_probe_samples,true,false,0,-1,OK
session_op_idempotency,true,false,0,-1,OK        user_connectors,true,false,0,-1,OK
workspace_files,true,false,0,44,OK               workspace_quota_reservations,true,false,0,-1,OK
workspace_quotas,true,false,0,-1,OK
```

- **13/13** جدولًا عليها `rls_enabled = true` · `rls_forced = false` · `policies = 0` · `verdict = OK`. أي أن نموذج «منع افتراضي» قائم على الإنتاج كما في الشجرة (صفر `CREATE POLICY`).
- `policies = 0` هنا **تصميم لا عيب**: لا قراءة عميل مباشرة؛ الخادم يقرأ بـ`service_role`.

### إشارات من `est_rows` (تقدير `reltuples`، لا عدد)

| الجدول | تقدير | القراءة |
|---|---|---|
| `agent_messages` | 60 | حركة فعلية |
| `workspace_files` | 44 | مسار المزامنة **استُخدم** على الإنتاج |
| `agent_sessions` | 11 | جلسات قائمة |
| `drive_file_index` | 42 | **الفهرسة جرت بالفعل** على `fjv` — والحكم الدقيق في (8-ب) بـ`count(*)` |
| الباقي | -1 | «لم تُحلَّل الإحصاءات»، لا صفرًا |

**نتيجتان عمليتان:** (أ) سطر «المتوقع 0 حتى أول فهرسة» في القسم (8) **لا يصف `fjv`** — الفهرس فيه غير فارغ تقديرًا؛ (ب) وجود 44 صفًّا في `workspace_files` يُثبت أن الإدراج في هذا الجدول **حدث فعلًا** على الإنتاج، لكنه لا يُثبت أن `service_role` يستطيع ذلك **الآن** — قد تكون الصفوف كُتبت بدور آخر أو قبل ترحيل سحب الصلاحيات. الفاصل يبقى (4-د).

## المخرج الرابع: (4-د) صلاحيات التتابعات — الفاصل في مسألة الكتابة

```text
seq,anon_usage,anon_select,anon_update,auth_usage,auth_select,auth_update,service_usage,service_select,service_update,verdict

user_connectors_id_seq,false,false,false,false,false,false,true,true,true,OK

workspace_files_id_seq,false,false,false,false,false,false,true,true,true,OK
```

**النتيجة على الإنتاج:** التتابعان بلا أي صلاحية لـ`anon` و`authenticated` (لا تسرّب)، ولـ`service_role` الصلاحيات الثلاث ⇒ `verdict = OK` للاثنين. أي أن **`nextval` على `workspace_files_id_seq` يعمل بـ`service_role` على `fjv` اليوم**، ومسار `sync_owned_session` غير معطّل بسبب التتابع.

**وهذه نتيجة تُصحّح الافتراض في الاتجاهين:**
- الافتراض السابق «قد تكون فجوة على الإنتاج» — **غير قائم بالقياس**.
- والافتراض المقابل «إذن الترحيل سليم» — **أيضًا غير صحيح**. الترحيل `20261206000002` **يسحب ولا يمنح**: وجود الصلاحية على `fjv` مصدره **خارج ملفات الترحيل** (منح تلقائي عند إنشاء المشروع، أو منح يدوي سابق). لم أقِس أيّهما، ولا أدّعي.

**الأثر الذي يبقى، ويخصّ المستقبل لا الحاضر:** مشروع جديد يُنشأ بترحيلات الشجرة وحدها ليس مضمونًا أن يحصل على هذه الصلاحية — خصوصًا مع تغييرات Supabase في افتراضات المنح أعلنتها لـ2026 وتطبّقها على المشاريع القائمة من 2026-10-30. أي أن **الإنتاج سليم، والترحيل غير مكتفٍ ذاتيًا**. الإصلاح المقترح — **لم يُنفَّذ ولن يُنفَّذ بلا قرار منفصل** — سطر صريح داخل ترحيل جديد:

```sql
grant usage, select on sequence public.workspace_files_id_seq to service_role;
```

## المخرج الخامس: (5) سجل الترحيلات — تطابق تام مع الشجرة

```text
history_table_exists = true
24 صفًّا: 20261203000000 … 20261226000000
duplicate_names = 0
(5-د) الأربعة: account_entitlements · workspace_quotas · workspace_quota_reservations ·
      workspace_quota_provisioning → registered = true · verdict = OK
```

**التحقق القابل للتكرار:** استخراج أسماء ملفات `supabase/migrations/*.sql` (النسخة + الاسم) ومقارنتها بـ24 صفًّا وردت من `fjv`:

```
diff tree_migrations.txt fjv_migrations.txt  →  فارغ
tree = 24 · fjv = 24 · تكرارات = 0
```

أي **تطابق تام في الأزواج (version, name)**، لا في العدد فقط: لا ترحيل ناقص، ولا ترحيل زائد، ولا اسم مختلف.

**ما يغلقه هذا القياس:** «مطابقة الترحيلات» — أُثبتت على القاعدة الصحيحة، بلا اعتماد على الشجرة وحدها. وهو الشرط الذي كان معلّقًا منذ بداية الملف.

**وما لا يغلقه — ويجب ألّا يُقرأ منه:** السجل يُثبت أن **النسخة والاسم سُجّلا**، لا أن **نصّ SQL المطبَّق يطابق نصّ الملف**. قد تُطبَّق نسخة معدّلة يدويًا ويُسجَّل الاسم نفسه. القرائن المؤيدة: تطابق أسماء الكائنات 13/13 في (2)، وسلوك RLS في (3)، وصلاحيات التتابعين في (4-د) — كلها «متوافقة» ولا يُبنى منها «مطابقة نصّية». المطابقة النصّية لا تُقاس بهذه الحزمة، ولا أدّعيها.

**وأثر جانبي:** `history_table_exists = true` يعني أن المشروع أُدير بـCLI/ترحيلات مسجّلة، بخلاف `yqzh` (22 صفًّا فيها أسماء مكرّرة وبلا 20261221/22/24/26).

## المخرج السادس: (6) كائنات الحصص وتواقيعها

```text
workspace_quotas,reservations,quota_policy,ensure_workspace_quota,reserve_workspace_quota,release_workspace_quota,consume_workspace_quota,admin_set_entitlement
workspace_quotas,workspace_quota_reservations,quota_policy,
ensure_workspace_quota(uuid),"reserve_workspace_quota(uuid,uuid,bigint)",
"release_workspace_quota(uuid,uuid)","consume_workspace_quota(uuid,bigint)",
"admin_set_account_entitlement(uuid,text,text,bigint,uuid,text)"
```

**التواقيع مقيسة لا مفترضة — والخمسة تطابق تعريفات الشجرة حرفيًا:**

| الدالة | توقيعها في `fjv` | تعريف الترحيل |
|---|---|---|
| `ensure_workspace_quota` | `(uuid)` | `p_user_id uuid` |
| `reserve_workspace_quota` | `(uuid,uuid,bigint)` | `uuid, uuid, bigint` |
| `release_workspace_quota` | `(uuid,uuid)` | `uuid, uuid` |
| `consume_workspace_quota` | `(uuid,bigint)` | `uuid, bigint` |
| `admin_set_account_entitlement` | `(uuid,text,text,bigint,uuid,text)` | `uuid, text, text, bigint, uuid, text` (الأخير `default null`) |

لا `null` في أي عمود ⇒ **لا توقيع مختلف على الإنتاج**. (هذا يُغلق بند «التواقيع تُتحقق لا تُفترض» للخمس؛ والثلاث عشرة في (9).)

## المخرج السابع: (6-ج) جداول الحصص الثلاثة

```text
quota_policy,true,0,true,false,OK
workspace_quota_reservations,true,0,true,false,OK
workspace_quotas,true,0,true,false,OK
```

`rls_enabled = true` · `policies = 0` · `service_select = true` · **`service_delete = false`** · `verdict = OK`.

الأهم هنا `service_delete = false`: سحب `delete` من `service_role` على جداول الحصص الثلاثة **نُفِّذ فعلًا على `fjv`**، لا في الشجرة فقط — وهو الضمانة التي تمنع تراجع عدّاد الحصص بالحذف.

## المخرج الثامن: (7) بذر سياسة الحصص — **حالة تغيّرت عمّا كان موثقًا**

```text
policy_rows = 1 · default_limit_min = 50 · default_limit_max = 50
policy_updated_at = 2026-12-26 09:35:38.343285+00 · verdict = OK

quota_rows = 0 · units_consumed_total = 0 · units_consumed_max = 0
reservations_consumed = 0 · reservations_released = 0

users_without_quota_row = 3 · users_total = 3
```

**هذا يُصحّح صورة سابقة:** كانت الوثائق تقول «`quota_policy` بلا صفّ ⇒ البذر خامل»، والقياس يقول **صفّ واحد بسقف 50، بتاريخ 2026-12-26 09:35:38Z**. أي أن خطوة البذر في P0-7 **أُنجزت فعلًا**، وأن ما تبقّى منها هو الفرض لا البذر.

**ومعنى بقية الأرقام بدقة:**
- `quota_rows = 0` مع بذر قائم ⇒ **`ensure_workspace_quota` لم تُستدعَ ولا مرة**: صفوف الحصص تُنشأ عند أول نداء وكيل، ولم يقع نداء بعد البذر (أو أن الفرض مطفأ فلا يُستدعى `beginAgentQuota` أصلًا). **لا أستطيع التمييز بين الاحتمالين من قاعدة البيانات.**
- `users_without_quota_row = 3` **لا يعني 3 حسابات معرّضة للـ503 بسبب غياب صفّ الحصة وحده**، لأن الترحيل 20261226 يجعل البذر تلقائيًا: أول نداء ← `reserve` يردّ `quota-not-configured` ← `ensure` يُنشئ الصفّ من السياسة (50) ← إعادة الحجز بالمفتاح نفسه تنجح. (لو غاب هذا الترحيل لكانت الجملة معكوسة تمامًا — ولهذا كان ترتيبه مهمًا.)

  **لكن هذا مشروط، والشروط غير مقيسة بعد:** الدوال `security invoker`، فتحتاج صلاحيات الدور المستدعي **على الجداول الحية** (`workspace_quotas` · `quota_policy` · `workspace_quota_reservations`) وصلاحية تنفيذ الدوال. الشجرة تمنحها، والإنتاج لم يُقَس بعد — وهذا تحديدًا ما تقيسه (4-ج) و(6-ج) و(9-ج). فالصياغة الدقيقة: **لا يُتوقع 503 من غياب الصفّ وحده، بشرط سلامة صلاحيات `service_role` وتنفيذ الدوال وإعدادات التشغيل — وكلها معلّقة على قياس حيّ.**

  وتمييز ثانٍ: لو كان العلم مطفأً فإن `beginAgentQuota` تعود قبل أي حجز أو إنشاء صفّ؛ فالصفر **لا يُثبت** أن الفرض مفعّل ولا أن الوكيل وصل إلى مسار الحصص أصلًا.

**حدّ قياس صريح:** `AGENT_QUOTA_ENFORCEMENT` **لا يُقاس** من هنا: `/api/health` (2026-12-27T13:57:39Z) لا يعرض هذا العلم، ولا يعرضه أي مسار قراءة أعرفه. القرينة الوحيدة: صفر صفوف حصص بعد البذر. وهي قرينة لا إثبات.

## المخرج التاسع: (4) صلاحيات `anon` — نظيفة بالكامل

```text
13 صفًّا · كل الأعمدة الثمانية false · privileges_granted = 0
public_grants = 0 · verdict = OK  (بما فيها العرض semantic_probe_daily)
```

هذه **أول** قراءة إنتاجية لكامل مساحة صلاحيات الجداول لدور المتصفح المجهول: لا واحدة من الثماني (SELECT · INSERT · UPDATE · DELETE · TRUNCATE · REFERENCES · TRIGGER · MAINTAIN) ممنوحة على أي كائن، ولا منح للدور العام `PUBLIC` (`grantee = 0`). أي أن RLS-منع-افتراضي في (3) مدعوم بغياب أي منح أصلي، لا يعتمد على RLS وحده.

## المخرج العاشر: (4-ج) صلاحيات `service_role` — الكاتالوج كما يجب

```text
select/insert/update = true على 13 كائنًا
delete/truncate = true على: agent_messages · agent_sessions · drive_file_index ·
  offline_agent_queue · response_cache · semantic_probe_daily · semantic_probe_samples ·
  session_op_idempotency · user_connectors · workspace_files
delete/truncate = false على: account_entitlements · quota_policy ·
  workspace_quota_reservations · workspace_quotas
verdict = OK في 13/13
```

**القراءة:** الخادم يقرأ ويكتب كل شيء، ولا يحذف ولا يُفرّغ **سجل الاستحقاقات وسياسة السقف وعدّاد الحصص وحجوزاتها** — وهو بالضبط ما تسحبه الترحيلات. أي أن ضمانة «لا يمكن تصفير الحصص بحذف صفّ» **مقيسة على الإنتاج**، لا مفترضة من الشجرة.

**وأثرها على الحصص تحديدًا:** الشرط الذي علّقنا عليه نجاح أول طلب — صلاحيات `service_role` على الجداول الحية — **صار محقّقًا بالقياس**: `select`/`insert`/`update` = `true` على `workspace_quotas` و`quota_policy` و`workspace_quota_reservations`، و`delete` = `false`. المتبقي من الشرط ليس جدولًا بل **تنفيذ الدوال** (9-ج) وحالة العلم.

**ناقص من هذه الدفعة:** (4-ب) صلاحيات `authenticated` — لم تُلصق. وهي الدور الذي يحمله المستخدم المسجَّل، فالمجموعة لا تكتمل بدونها.

## المخرج الحادي عشر: (8) فهرس Drive — الفهرسة جرت مَرّة واحدة لمستخدم واحد

```text
(8-أ) table_exists = true · est_rows = 42 · stats_collected = true
(8-ب) rows_total = 42 · distinct_users = 1
      first_indexed_at = 2026-12-20 01:36:22Z · last_indexed_at = 2026-12-20 01:55:39Z
      verdict = INDEXING-ACTIVE
```

**القراءة الصحيحة:** الفهرسة **عملت فعلًا** (جلسة واحدة يوم 2026-12-20 بين 01:36 و01:55)، والفهرس ليس فارغًا. لكنه **لمستخدم واحد فقط**، ولا صفّ بعده منذ ذلك اليوم — فلا يُقرأ هذا «كل الملفات مفهرسة» ولا «الفهرسة مستمرة». وتطابق التقدير (42) مع العدد الدقيق (42) **مصادفة لا قاعدة**: التقدير يبقى تقديرًا، والحكم في `count(*)`.

## المخرج الثاني عشر: (9-ج) صلاحيات تنفيذ الدوال — **يحتاج تفصيلًا قبل أي حكم**

```text
functions_total = 136 · anon_executable = 118 · auth_executable = 118
service_cannot_execute = 0 · public_executable = 118 · verdict = ACTION-REVOKE-EXECUTE
```

**هذا رقم يستحق التوقف، ولا يجوز قراءته مباشرة كتسرّب من كودنا:**

- الشجرة تعرّف **18** دالة في مخطط `public` (بينها 13 في قائمة (9))، و`136 − 118 = 18` — وهو **تطابق مُغرٍ لكنه قرينة لا إثبات**.
- التفسير الأرجح: مشروع Supabase يثبّت `vector` (وقد أكّد (1) `has_pgvector = true`) في مخطط `public`، ودوال الامتدادات تأخذ `EXECUTE` لـ`PUBLIC` **من PostgreSQL نفسه**، لا من ترحيلاتنا. ودوال `vector` وحدها بالعشرات.
- لذلك حكم `ACTION-REVOKE-EXECUTE` هنا **قد يكون إنذارًا كاذبًا**، أو قد يخفي دالتنا وسط 118 اسمًا — وكلاهما سبب كافٍ لعدم اعتماد الرقم.

**ما عُدِّل في الحزمة بسبب هذا القياس (بلا لمس الإنتاج):**
1. **(9-ج) صار يفصل الامتداد عن كودنا**: `app_functions_total` · `extension_functions_total` · `app_executable_by_browser` · `extension_executable_by_browser`، والحكم:
   - دالة **من ترحيلاتنا** مكشوفة ⇒ `ACTION-REVOKE-EXECUTE` (خطر حقيقي)
   - دوال **امتدادات** مكشوفة وحدها ⇒ `REVIEW-EXTENSION-PUBLIC-EXECUTE` (موروث، وقرار تقييده مشروع مستقل)
2. **(9-د) جديد: جرد بالاسم** لكل دالة يستطيع `anon`/`authenticated` تنفيذها، مع عمود `extension` و`owner_role`، ودوالنا تُرتَّب أولًا، ودوال الامتدادات تُعلَّم `EXTENSION-INHERITED`. صفر صفوف بـ`ACTION-REVOKE-EXECUTE` = لا دالة لنا مكشوفة.

**الحالة:** الرقم 118 **مفتوح** حتى يُشغَّل (9-ج) المعدَّل و(9-د) على `fjv`. لا أستنتج «سليم» ولا «تسرّب» من 136−118.

## تصحيحات وصفيّة معلّقة (بانتظار قرار، لم تُنفَّذ)

جمل في المصدر والوثائق الحيّة صارت مكذوبة بالقياس أعلاه. **لا تُعدَّل ملفات الترحيلات التاريخية** — التصحيح في الأوصاف الحيّة فقط:

| الموضع | النص القائم | القياس الذي يخالفه |
|---|---|---|
| `src/data/systemArchitecture.ts:498` | «و`quota_policy` بلا صفّ ⇒ البذر خامل والفشل المغلق P0011 قائم» | صفّ واحد بسقف 50 (2026-12-26 09:35:38Z) ⇒ البذر **نشط** |
| `src/lib/agentQuota.ts:34` | «مشروع الإنتاج لا يملك كل ترحيلات الحصص بحسب `docs/ENV-MATRIX.md`» | 24/24 ترحيلًا مسجّلة ومطابقة |
| `docs/ENV-MATRIX.md:335` | «لا صفّ بعد ⇒ البذر خامل» | صفّ موجود منذ 09:35:38Z من اليوم نفسه |
| `src/lib/workspaceQuotas.ts:4,18-21` | «independent, unwired» · «live wiring is deliberately still off: no code provisions quota rows or limits yet» | الوحدة موصولة في `agentQuota.ts` ومسار `/api/agent`، والبذر التلقائي مُنفَّذ في ترحيل 20261226، وصفّ السياسة مبذور |

## ما زال غير مقيس

(4-ب) صلاحيات `authenticated` · (9) قائمة الثلاث عشرة · **(9-ج) المعدَّل و(9-د)** لفصل دوال الامتدادات عن دوالنا · (10) اللوحة · حالة `AGENT_QUOTA_ENFORCEMENT` (ليست في أي مسار قراءة).

## الخطوة التالية بالترتيب المتفق عليه

(2) جرد الكائنات → (3) RLS والسياسات → (4) و(4-ب) و(4-ج) و**(4-د)** — وفي (4-د) صفّا التتابعين بأعمدتهما، وهما الفاصل في مسألة صلاحية الكتابة — ثم (5) و(6) و(7) و(8) و(9) و(10).

**لا منح، ولا ترحيل، ولا تغيير إنتاج أو Vercel أو Supabase بناءً على هذا القياس.**
