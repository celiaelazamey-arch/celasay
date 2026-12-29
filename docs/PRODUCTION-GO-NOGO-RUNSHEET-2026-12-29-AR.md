# نموذج تعبئة Go / No-Go — `fjvwinhmqrgpegcpkwwb` (2026-12-29)

**الهدف:** سجل تعبئة لمرة واحدة أثناء الجلسة الحية، يُلحَظ فيه **القيمة
المكتُوبة** مباشرةً من مخرجات SQL Editor وبيئة Vercel، ويُربَط كل `NOT RUN`
**بسببّه الدقيق** ومرجع الفحص. هذا **ملحق** للقاعدة المرجعية، وليس بديلًا
عنها:

- القواعد والمنطق: `docs/PRODUCTION-GO-NOGO-CHECKLIST-2026-12-29-AR.md`.
- التنفيذ التفصيلي للاستعلامات:
  `docs/PRODUCTION-READONLY-PROMPT-fjvwinhmqrgpegcpkwwb.md`.

**قواعد التعبئة:**
- سجّل **الأعداد، والحالات المنطقية، وأسماء الكائنات، ونصوص الإصدار** فقط.
- **لا تلصق** أي مفتاح أو رابط سريّ أو طول مفتاح أو بادئة في خانة الملحوظ.
- ملء خانة القرار: **`GO`** / **`NO-GO`** / **`NOT RUN`**.
- **كل `NOT RUN` يلزمه سبب** في العمود الأخير (إن وُجد). لا تُحوّل `NOT RUN`
  إلى `GO` سهوًا، ولا تُترك خانة السبب فارغة عند `NOT RUN`.
- **لا تستنتج GO من `healthy` alone** — فحص الصحة لا يغطي القوائم ولا
  المتغيرات.

**رموز السبب الموحّدة** (استعملها لتوحيد السجل وسهولة المراجعة):

| الرمز | المعنى |
|---|---|
| `403` | رفض التوكن/الصلاحية (مثل Supabase project غير قابل للوصول) |
| `404` | الهدف غير موجود (مثل متغير بيئة أو مشروع Vercel) |
| `no_org_access` | الحساب الموصول لا ينتمي لمنظمة المشروع |
| `token_scope` | نطاق التوكن لا يسمح بالقراءة |
| `missing_env` | المتغير غير موجود في Production scope |
| `dashboard_pending` | يحتاج فتح اللوحة وتعيين القيمة يدويًا |
| `manual_pending` | ينتظر فعل المالك (تطبيق ترحيل، تعيين متغير) |
| `sandbox_blocked` | الصندوق لا يملك مسارًا للقراءة (شبكة/صلاحية) |
| `awaiting_merge_and_migration` | يتحقق فقط بعد الدمج وتطبيق الترحيل |
| `admin_session_unavailable` | لا توجد جلسة في `ADMIN_USER_IDS` |

**قبل البدء:** تأكد أن عنوان محرّر SQL يُظهر `fjvwinhmqrgpegcpkwwb`.
التشغيل على `yqzhgogmtscoqejuxplv` يُنتج نتائج تبدو سليمة وتجيب عن سؤال
آخر — تلك النسخة لا تحتوي كائنات الحصص أصلًا.

---

## الجزء السريع (للنسخ واللصق — ملخص سداسي)

| البند / § | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار (`GO` / `NO-GO` / `NOT RUN`) | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §1 السجل | 24 مطبّق / 1 ناقص (`20261229000000_purge_retention_tombstone`) | `applied=__, missing=___` | \_\_\_\_\_\_ | `403` / `no_org_access` / `manual_pending` |
| §2 RLS والصلاحيات | `rls=true`، `policies=0` على الحصص، لا `EXECUTE` لـ `anon`/`authenticated` | `rls=__, policies=__, anon_exec=__` | \_\_\_\_\_\_ | — |
| §3 pgvector | الإضافة موجودة + الجداول/الدوال المتوقعة حاضرة | `ext=__, objects=__` | \_\_\_\_\_\_ | — |
| §4 Vercel | `CELASAY_APPROVED_PROJECT_REF=fjv…` + تطابق الحصص والـ URLs | `pin=__, quota=__, url_match=__` | \_\_\_\_\_\_ | `404` / `token_scope` / `dashboard_pending` |
| §5 السطح الحي | `commitSha=033cce7` (وليس أحد تراكمات المراجعة) | `commitSha=__, health=__` | \_\_\_\_\_\_ | — |
| §7 بعد الدمج (PR4) | `purge_tombstones` + RLS + `service_role (select, insert)` + الدوال الـ 5 | `table=__, grants=__, fns=__` | \_\_\_\_\_\_ | `awaiting_merge_and_migration` |

> خانة السبب تملأ **فقط** عند `NOT RUN`. عند `GO` أو `NO-GO` تترك «—».

---

## التعبئة التفصيلية (لكل استعلام — دقة أعلى)

### §1 تطابق سجل الترحيل

| البند | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §1a السجل الكامل | صف لكل ترحيل مطبّق، `version`/`name` يطابق اسم الملف | `rows=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §1b الترحيلات 22/24/26 | 3 صفوف: `20261222000000`، `20261224000000`، `20261226000000` | `present=__/3` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §1c ترحيل الـ PR4 | **0 صفوف** (قبل الدمج) | `rows=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §1d التطابق المطلق | **24 مطبّق / 1 ناقص**، الناقص هو `20261229000000` فقط | `applied=__, missing=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |

### §2 RLS والصلاحيات

| البند | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §2a RLS على كل جدول | `rls=true` لكل صف، `anon_*` كلها `false` | `rls_false=__, anon_true=__` | \_\_\_\_\_\_ | `403` / `sandbox_blocked` |
| §2b جداول الحصص | `rls=true` و`policies=0` على الثلاثة | `policies=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §2c السياسات | صفر، أو لا تضم `anon`/`public` | `policies=__, anon_roles=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §2d وجود كائنات الحصص | الأربعة غير null | `null=__/4` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §2e `EXECUTE` على الدوال | `anon_exec=false`، `auth_exec=false` | `true_exec=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §2f حالة `quota_policy` | `0`+null **أو** `1`+50 | `rows=__, limit=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |
| §2g حسابات بلا حصص | `0` | `users_without=__` | \_\_\_\_\_\_ | `403` / `no_org_access` |

### §3 pgvector

| البند | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §3a الإضافة المثبّتة | صف `vector` | `ext=__` | \_\_\_\_\_\_ | `403` / `sandbox_blocked` |
| §3b نوع `vector` | `true` | `exists=__` | \_\_\_\_\_\_ | `403` / `sandbox_blocked` |
| §3c الجداول المعتمدة | `response_cache` و`offline_agent_queue` غير null | `null=__/2` | \_\_\_\_\_\_ | `403` / `sandbox_blocked` |
| §3d التغطية (التركيب) | pgvector موجود ⇔ الجداول موجودة | `coverage=__` | \_\_\_\_\_\_ | `403` / `sandbox_blocked` |

### §4 متغيرات بيئة Vercel (تُلحَظ يدويًا في Production scope)

| البند | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §4a `CELASAY_APPROVED_PROJECT_REF` | `fjvwinhmqrgpegcpkwwb` | `pin=__` | \_\_\_\_\_\_ | `404` / `token_scope` / `dashboard_pending` |
| §4b `AGENT_QUOTA_ENFORCEMENT` | `absent` أو ≠ `1` | `quota=__` | \_\_\_\_\_\_ | `404` / `token_scope` / `dashboard_pending` |
| §4c رابطان Supabase | كلاهما → `fjv…` (مرجع المشروع فقط) | `url_match=__` | \_\_\_\_\_\_ | `404` / `token_scope` / `dashboard_pending` |
| §4d مفتاح الخدمة | `SUPABASE_SERVICE_ROLE_KEY` موجود (وجود فقط) | `present=__` | \_\_\_\_\_\_ | `404` / `token_scope` / `dashboard_pending` |

### §5 السطح الحي (HTTP للقراءة)

| البند | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §5a عقدة الصحة | `ok:true`، `status:healthy`، `commitSha` ≠ تراكمات المراجعة | `commitSha=__, health=__` | \_\_\_\_\_\_ | — |
| §5b وتيرة المشروع (جلسة إدارية) | `tenant.project=approved`، `supabaseSyncConfigured=true` | `project=__, sync=__` | \_\_\_\_\_\_ | `admin_session_unavailable` |

### §7 تأكيد كائنات PR4 **بعد** الدمج

| البند | الشرط المطلوب | ملحوظ (القيمة المكتوبة) | القرار | سبب `NOT RUN` (إن وُجد) |
|---|---|---|---|---|
| §7a `purge_tombstones` | جدول موجود + RLS مُفعّل | `table=__, rls=__` | \_\_\_\_\_\_ | `awaiting_merge_and_migration` |
| §7b صلاحيات `purge_tombstones` | `service_role`: `select, insert` فقط (إضافي) | `grants=__` | \_\_\_\_\_\_ | `awaiting_merge_and_migration` |
| §7c الدوال الـ 5 (PR4 signatures) | `preview_user_data(uuid)`، `purge_user_data(uuid)`، `execute_previewed_purge(uuid,jsonb)`، `purge_expired_data(int,int)`، `sync_owned_session(...)` | `fns=__/5` | \_\_\_\_\_\_ | `awaiting_merge_and_migration` |

---

## تحديد النتيجة النهائية

**GO نهائي** ⇔ كل بنية علوية في القائمة التفصيلية **GO**، وكل عتبة حرجة
(§1، §2b، §2c، §2e، §3a–§3c، §4a–§4d، §5a–§5b) **GO** وليست `NOT RUN`، ولا
توجد حالة إيقاف واحدة.

**NO-GO** ⇔ أي حالة إيقاف، أو عتبة حرجة `NOT RUN`، أو نقص في السجل أكثر من
PR4، أو `AGENT_QUOTA_ENFORCEMENT=1` مع §2f/§2g غير المُرضِيَين، أو `commitSha`
يساري أحد تراكمات المراجعة.

> **قاعدة السجل:** لا تُحوّل `NOT RUN` إلى `GO` سهوًا. كل `NOT RUN` يحتفظ
> بسسبّه ورموزه ومرجع الفحص، حتى يُتخذ قرار الإيقاف أو التجاوز المدروس
> عند مراجعة الـ PR.

**النتيجة النهائية للمران:** \_\_\_\_\_\_  
**ملاحظات سببية (NOT RUN / حالات إيقاف):**  
\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_

**لا أسرار في هذا النموذج.** أسماء، وقيم منطقية، وأعداد، ونصوص إصدار فقط.
