# تقرير الإغلاق الإنتاجي المستقل — Celasay (2026-12-27)

- **التاريخ:** 2026-12-27 (UTC) · **الفرع:** `arena/5490b059-celasay` · **الأساس:** `a1ccc9e05260b81e5faef0a3a14758656ce1d8b8` (رأس `main` المنشور)
- **نوع المستند:** تدقيق قراءة فقط (read-only audit) + خطة إغلاق + قرار **GO/NO-GO** موثّق.
- **سياسة التنفيذ في هذه الجلسة:** **صفر تعديل** على الكود، صفر ترحيل، صفر متغيّر بيئة، صفر دمج، صفر نشر. كل ما هنا **قياس** أُجري اليوم، أو قياس سابق مُشار إليه بملفّه.
- **المرجع الحاكم:** [`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md) · [`PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md`](PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md) · [`ENV-MATRIX.md`](ENV-MATRIX.md) §12-ب · [`KNOWN-LIMITS.md`](KNOWN-LIMITS.md) · [`OWNER-SETTINGS.md`](OWNER-SETTINGS.md)

> **ما يجيب عنه هذا المستند:** ليس «هل بُني النظام؟» (بُني ونُشر)، بل **«هل كل ما نسمّيه إنتاجًا مقيسٌ على الإنتاج الصحيح، وكل فجوة لها قرار مكتوب؟»**.

---

## 0) الحكم التنفيذي — بجملتين

**GO** للإبقاء على `Private Production Alpha` يعمل كما هو الآن (لا تراجع، لا إيقاف).
**NO-GO** لأي إعلان «Production-Ready» أو «إطلاق عام»، إلى أن تُغلق **سبع** فجوات P0 أدناه — أهمها ثلاث لم تكن محسومة في تقييمك: **هوية قاعدة الإنتاج** (حُسمت اليوم على `fjv` لا `yqzh`)، و**تجاوز المشرف لقاعدة التوقيعات**، و**المستودع عام** (`visibility:public`).

| السؤال | الجواب اليوم | الدليل |
|---|---|---|
| هل الإنتاج يخدم رأس `main`؟ | **نعم** ✅ | `/api/health` ← `commitSha=a1ccc9e0…` في `2026-12-27T08:44:08Z` |
| هل سلسلة النشر مثبتة (لا مُدّعاة)؟ | **نعم** ✅ | تشغيل `51994817279` (نجاح، وظيفتان) + `51994817327` |
| هل هوية قاعدة بيانات الإنتاج محسومة؟ | **نعم: `fjv…`** ✅ | `redirect_uri` في M4 |
| هل مخطط قاعدة الإنتاج (RLS/منح/حصص) مقيس؟ | **لا** ⛔ | الموصل يرى مشروعًا واحدًا لا يخدم الإنتاج (§2) |
| هل الأعلام الخمسة محسومة؟ | **لا** ⚠️ | كلها `false` حيًّا، وبلا قرار مكتوب لكل واحد |
| هل فرض التوقيعات فعلي؟ | **جزئيًا** ⚠️ | القاعدة نشطة + `bypass: always` للمشرف + 4 رؤوس من 8 غير موقّعة |
| هل «صفر سياسات RLS» عيب؟ | **لا** ✅ | الشجرة تحوي **صفر** `CREATE POLICY`، والمنح `service_role` وحده (§4-أ) |
| هل تنبيهات الأمان مقروءة؟ | **لا** ⛔ | `403` على CodeQL وSecret Scanning وDependabot |
| هل وكيل التنفيذ المستقل جاهز؟ | **لا** ❌ | `ADR-0001 = NO-GO`، و`agent.ask` في مسودة #321 |

---

## 1) القياسات الحيّة لهذه الجلسة (كل رقم قابل لإعادة الإنتاج)

| # | القياس | الطريقة | النتيجة الحيّة | الحكم |
|---|---|---|---|---|
| M1 | عقد الصحة الإنتاجي | `GET https://celasay.vercel.app/api/health` @ `2026-12-27T08:44:08Z` | `ok:true` · `status:healthy` · `commitSha=a1ccc9e05260b81e5faef0a3a14758656ce1d8b8` · `metrics:redis` · `makerCheckerEnabled:true` · `liveLlmProviders:["openai","gemini","openrouter"]` | ✅ |
| M2 | الأعلام الثمانية الناجحة | نفس النداء | `authConfigured` · `supabaseSyncConfigured` · `distributedRateLimit` · `vercelApiConfigured` · `googleDriveConnectorConfigured` · `googleDrivePinnedFolder` (`digest=53c02e3ac03c`) · `googleWorkspaceConnectorConfigured` · `githubConnectorConfigured` = كلها `true` | ✅ |
| M3 | الأعلام الخمسة الفاشلة | نفس النداء | `notionConnectorConfigured:false` · `linearConnectorConfigured:false` · `dropboxConnectorConfigured:false` · `battleLeaderboardSigningConfigured:false` · `planCardEnabled:false` | ⚠️ |
| M4 | **هوية مشروع قاعدة الإنتاج** | `GET /api/auth/oauth?provider=google` (قراءة، بلا تسجيل دخول) | التحويل انتهى إلى شاشة Google، وفي `redirect_uri` الخاصة به: `https://fjvwinhmqrgpegcpkwwb.supabase.co/auth/v1/callback` | ✅ **حاسم** |
| M5 | ما يراه موصل Supabase | `list_projects` | مشروع واحد فقط: `yqzhgogmtscoqejuxplv` (ACTIVE_HEALTHY · Postgres 17.6) — و`fjvwinhmqrgpegcpkwwb` **غير مرئي** | ⛔ |
| M6 | ما يراه موصل Vercel | `list_projects` · `list_teams` | `projects: []` · `list_teams: 403` · `defaultTeamId` موجود لكنه بلا مشاريع مرئية | ⛔ |
| M7 | سجل الترحيلات على `yqzh…` | `list_migrations` | **22** صفًّا (آخرها `20261217000000_drive_file_index`) مقابل **24** ملفًا في `supabase/migrations/` | ⚠️ |
| M8 | كائنات ترحيلات الحصص على `yqzh…` | `pg_class` | `account_entitlements` · `workspace_quotas` · `workspace_quota_reservations` · `quota_policy` = **كلها غائبة** | ⚠️ |
| M9 | RLS والمنح على `yqzh…` | `pg_class` · `pg_policies` · `role_table_grants` | **9/9** جدولًا عليها RLS · **0** سياسة في `public` (وسياسيتان في مخططات أخرى) · المنح: `service_role` = 70، و`anon`/`authenticated` = **0** | ✅ (تصميم) |
| M10 | بيانات `yqzh…` | `count(*)` على 9 جداول | **صفر صف** في كل الجداول التسعة، ومنها `drive_file_index` و`agent_sessions` و`user_connectors` | ✅ دليل نفي |
| M11 | التهيئة على `yqzh…` | `get_auth_config` | `disable_signup:true` · `external_google_enabled:false` · `jwt_exp:3600` · `refresh_token_rotation:true` · `captcha:false` · `password_min_length:6` · `hibp:false` · `site_url=celasay.vercel.app` | ⚠️ (بيئة تطوير، **ليست** تهيئة الإنتاج) |
| M12 | تشغيلات `a1ccc9e` | Actions API | `CI` ✅ · `CodeQL` ✅ · `Deploy production` ✅ · `Post-deploy verify` ✅ (كلها `push`) | ✅ |
| M13 | وظائف التحقق بعد النشر | `gh run view 51994817327` | `verify /api/health contract` = **success** · `Production identity and simulated account isolation` = **skipped** | ⚠️ |
| M14 | قواعد حماية `main` | Rulesets API | 5 قواعد: **3 نشطة** (`Protect Main Branch` · `main-protection` · `required-ci-no-bypass`) و**2 معطّلتان** (`Production` · `Allow administrators to bypass…`) | ✅/⚠️ |
| M15 | فرض التوقيعات | Ruleset `29571261` | قاعدة `required_signatures` **موجودة** · لكن `bypass_actors = RepositoryRole admin, always` | ⚠️ |
| M16 | توقيع الالتزامات فعليًا | Commits API (آخر 8) | `a1ccc9e` = `verified:true` (توقيع GitHub لالتزام الدمج) · **4 من 8 رؤوس غير موقّعة** (`c9752b1` · `4e90ed0` · `0e95dfb` · `1cd0ee7`) | ⚠️ |
| M17 | تنبيهات الأمان | `code-scanning` · `secret-scanning` · `dependabot` | **403** في الثلاثة · وكذلك `branches/main/protection` و`actions/secrets` و`actions/variables` | ⛔ |
| M18 | طلبات الدمج المفتوحة | `gh pr list` | **16**؛ منها `#325 MERGEABLE/BLOCKED` (كل فحوصه خضراء) · `#321` و`#317` = `CONFLICTING/DIRTY` + `DRAFT` | ⚠️ |
| M19 | خصوصية المستودع | Repo API | `private:false` · `visibility:public` · `allow_auto_merge:false` | ⚠️ |
| M20 | **جدولان يُقرآن من قاعدة الإنتاج** | M1 (`subsystems`) + `src/lib/subsystemStatus.ts:36-41` | `semanticMemory:"active"` و`offlineQueue:"active"` — والحالة `pending-migration` تُعلن حصرًا عند غياب الجدول/تعذّر قراءته (`src/lib/postgrestProbe.ts:169-198`) ⇒ **قاعدة الإنتاج تحوي `response_cache` و`offline_agent_queue` وتقرأهما** | ✅ (قياس غير مباشر لكنه محكم) |

**قيود أدوات هذه الجلسة (تُعلن لا تُخفى):** مخرج الشبكة من الـsandbox محصور، فاستُخدم جالب الصفحات للقراءة الحيّة (M1، M4) لا `curl`؛ والموصلات تحجب ما تحجب (M5، M6، M17). ما لم أستطع قياسه مكتوب في §8 باسمه، ولم أستنتجه.

---

## 2) أهم تصحيح بنيوي: **قياسك يقيس قاعدة بيانات أخرى**

تقييمك بدأ بـ«أهم نقطة تحتاج حسمًا: أي قاعدة بيانات يستخدمها الإنتاج فعلًا؟». **هذا حُسم اليوم بالقياس، لكن ليس في الاتجاه الذي يفترضه التقرير.**

**الدليل (M4):** زر الدخول في الإنتاج يوجّه المتصفح إلى مزوّد Google بعنوان عودة:

```
https://fjvwinhmqrgpegcpkwwb.supabase.co/auth/v1/callback
```

هذا المضيف **يُبنى من متغيّر `NEXT_PUBLIC_SUPABASE_URL` في بيئة الإنتاج** (`src/lib/supabaseBrowserAuth.ts` → `getPublicSupabaseConfig()`، والافتراضي فيه `yqzh…`)، فوصوله إلى Google **يثبت** أن إنتاج Vercel يعمل على `fjvwinhmqrgpegcpkwwb`.

**ما يثبته هذا القياس وما لا يثبته — بحدّ صريح:**

- **يثبت:** مشروع **المصادقة** (وبالتالي مشروع البيانات، فالعميل واحد) في الإنتاج هو `fjv…`.
- **لا يثبت:** قيمة `CELASAY_APPROVED_PROJECT_REF`. تجاوز المسار للبوابة `blockProjectTraffic()` متوافق مع حالتين: (`approved` و`fjv == fjv`) **أو** (`unapproved` أي المتغيّر غائب، مع عدم ضبط `CELASAY_PROVISIONING`). التمييز بينهما يحتاج `/api/health` العميق بصلاحية مسؤول، أو قراءة متغيّرات Vercel — وكلاهما محجوب هنا (§8). **يُضاف كبند P0-2-ب: قياس `tenant.project`.**

**النتيجة:**

| العنصر | ما يقيسه | هل هو الإنتاج؟ |
|---|---|---|
| `fjvwinhmqrgpegcpkwwb` | المصادقة والبيانات الفعلية | **نعم** — لكن الموصل لا يراه (403) |
| `yqzhgogmtscoqejuxplv` | كل ما في §1 (M7–M11) + كل جدول في PR #325 | **لا** — بيئة تطوير/احتياط بصفر صفوف وGoogle معطّل |

**الأثر المباشر على تقييمك — ثلاثة أرقام تنقلب:**

1. «**4 مكونات مفقودة**» (`account_entitlements` … `quota_policy`) — **صحيحة على `yqzh` فقط**. وقياس المالك من محرر SQL على `fjv` (`docs/ENV-MATRIX.md` §قياس الحصص، 2026-12-26) يقول العكس: `workspace_quotas` · `workspace_quota_reservations` · `quota_policy` · `ensure_workspace_quota` **موجودة** والترحيلات 22/24/25 مسجّلة. أي أن **الفجوة ليست في البنية، بل في بذر السياسة والفرض**.
2. «**`policies=0` علامة على عدم اكتمال**» — **تصحيح:** الشجرة كلها (24 ملفًا) لا تحوي **ولا** `CREATE POLICY` واحدًا؛ التصميم هو **RLS مُفعّل + منع افتراضي + `service_role` وحده**، وكل القراءات تمرّ عبر `/api/*` على الخادم. القياس M9 يطابق التصميم حرفًا. صفر سياسات هنا **هو** الصواب، لا نقصه. (يبقى أن حالة RLS على `fjv` نفسها **غير مقيسة** — وهذا هو النقص الحقيقي.)
3. «**`drive_file_index = 0`**» — صحيح على `yqzh`، و**بلا معنى** للإنتاج: الفهرس لم يُفهرس هناك لأن لا مستخدمين ولا موصلات. أما `fjv` فحالته غير مقيسة، والاعتماد على «وجود موصل Drive» لإثبات الفهرسة خطأ منهجي — وهذا الجزء من تقييمك **صائب تمامًا**.

**وهذا يفسّر أيضًا لماذا `semanticMemory` و`offlineQueue` يعملان في `/api/health` اليوم** — وهذا **قياس لا استنتاج**: الحالة `pending-migration` تُعلن في `src/lib/subsystemStatus.ts:36-41` حصرًا عندما يكون الجدول غائبًا أو غير مقروء، فكونهما `active` (M20) يعني أن قاعدة الإنتاج **تحوي** `response_cache` و`offline_agent_queue` وتقرأهما بنجاح — أي أن حزمة التوحيد على `fjv` أنجزت هذين الجدولين، وهو ما لم يُقَس من قبل إلا في `yqzh`.

> **خطأ مستندي قائم على `main` (يُغلق بقرار، لا بكود):** جدول W1 في [`PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md`](PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md) ما زال يسمّي مفتاح Battle توقيعًا «ECDSA P-256/Ed25519» ويكتب `PLAN_CARD`، بينما الشيفرة تقرأ `BATTLE_VOTE_SECRET` (≥32 حرفًا، `src/lib/battleReceipt.ts:24-26`) و`CELASAY_PLAN_CARD=on`. التصحيح موجود في PR #325 — **وهو عالق `BLOCKED` بسبب التوقيع لا بسبب الفحوص** (M18).

---

## 3) المحور A — قاعدة البيانات: ما يُغلق، وبأي أمر

| البند | الحالة | الدليل | شرط الإغلاق (قابل للقياس) | المالك |
|---|---|---|---|---|
| A1 · هوية مشروع الإنتاج | ✅ محسوم | M4 | توثيق `fjv` كمشروع الإنتاج في `OWNER-SETTINGS.md` + تثبيت `CELASAY_APPROVED_PROJECT_REF` كـ Variable | الوكيل/المالك |
| A2 · الافتراضي في الشيفرة يشير إلى مشروع آخر | ⚠️ خطر صامت | `src/lib/supabaseConfig.ts` → `DEFAULT_SUPABASE_PROJECT_REF='yqzh…'` | قرار: إبقاء الافتراضي (مع تعليق صريح) أو إزالته ليصبح غياب المتغيّر **فشلًا مغلقًا** | المالك |
| A3 · حالة `fjv` الكاملة (هوية · ترحيلات · RLS · منح · حصص · بذر · Drive · دوال) | ⛔ غير مقيسة — **الحزمة جاهزة** | M5 · `supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql` | تنفيذ الحزمة استعلامًا استعلامًا على `fjv` وإرسال **قالب الأرقام** المرفق بآخرها | المالك |
| A4 · بذر سياسة الحصص | ⚠️ خامل | `docs/ENV-MATRIX.md` §قياس الحصص: `quota_policy` بلا صفّ | `insert into public.quota_policy (id, default_limit) values (true, 50)` ثم تحقق `supabase/checks/PROD-QUOTA-VERIFY-2026-12-26.sql` | المالك |
| A5 · فرض الحصص | ❓ غير مقيس | `/api/health` لا يعرض `AGENT_QUOTA_ENFORCEMENT`؛ القرينة: `quota_rows = 0` بعد بذر 2026-12-26 (قرينة لا إثبات) | `AGENT_QUOTA_ENFORCEMENT=1` **بعد** A4 فقط، ثم نداء واحد ⇒ خصم 1 · فشل ⇒ استرداد · بلا صفّ ⇒ 503 | المالك |
| A6 · فهرس Drive على الإنتاج | ⏳ غير مقيس | `docs/AGENT-SYSTEM-REVIEW-2027.md` (نصّ صريح: ينتظر اللصق على `fjv`) | `20261217000000` مسجّل على `fjv` + فهرسة ملف واحد + `select count(*) from drive_file_index > 0` | المالك |
| A7 · انحراف سجل الترحيلات | ⚠️ معروف | `ENV-MATRIX.md` §انحراف الإصدار (`20261208000328` حيًّا مقابل `20261213000001` في الشجرة) | `supabase migration repair` في نافذة صيانة، أو توثيق دائم مقبول | المالك |

**قاعدة صارمة تُقترح:** لا يُطبَّق أي ترحيل على `fjv` من محرر SQL بلا إدراج صفّه في `supabase_migrations.schema_migrations` في نفس الجلسة — وإلا صار سجل الإنتاج كاذبًا (وهذا مذكور بخطورته في `ENV-MATRIX.md`).

### A0 · حزمة القياس الجاهزة (P0-2)

`supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql` — **قراءة فقط**، عشرة أقسام تغطي الفحوص السبعة المطلوبة:

| القسم | ما يُثبته | كيف يُقرأ |
|---|---|---|
| (1) البصمة | هل هذا `fjv` فعلًا؟ | `LIKELY-PRODUCTION-FJV` وإلا **توقف** |
| (2) الجرد | جداول/views/sequences في `public` | أعداد وأسماء |
| (3) RLS | الحالة لكل جدول | `rls_enabled` + `policies` + `verdict` |
| (4) + (4-ب) | الجداول لـ`anon` ثم `authenticated`: **ثماني صلاحيات** لكل دور — SELECT · INSERT · UPDATE · DELETE · TRUNCATE · REFERENCES · TRIGGER · MAINTAIN (محروسة بإصدار الخادم) + منح `PUBLIC` | `privileges_granted` + `ACTION-REVOKE` |
| (4-ج) | الجداول لـ`service_role` | `REVIEW-SERVICE-CANNOT-READ` · `REVIEW-DELETE-NOT-REVOKED` |
| (4-د) | التتابعات: **USAGE · SELECT · UPDATE** لثلاثة أدوار — وعمود صريح لكل صلاحية لـ`service_role`. المسار المقيس قائم: `POST /api/supabase` ← `sync_owned_session` (`SECURITY INVOKER`) ← `insert into workspace_files` بلا `id` (`bigserial`) ⇒ `nextval` بصلاحية `service_role` | `ACTION-REVOKE` للتسرّب · `REVIEW-SERVICE-CANNOT-USE-SEQUENCE` للتعطّل (مفصولان) |
| (4-هـ) | صلاحية المخطط | معلوماتي بلا verdict — لتجنّب إنذار كاذب |
| (5) الترحيلات | السجل + المكرر + الأربعة الحصصية | `registered` لكل نسخة |
| (6) الحصص | الجداول والدوال الخمس وتوقيعاتها | `MISSING-MIGRATION` بالنص |
| (7) البذر | `quota_policy` + عدد الحصص + من بلا صفّ | `PENDING-OWNER-SEED` أو `OK` |
| (8) Drive | الوجود + العدد + امتداد `vector` | `NO-INDEX-YET` أو `INDEXING-ACTIVE` |
| (9) | 13 دالة متوقعة: وجودًا وصلاحية تنفيذ | `MISSING-MIGRATION` / `ACTION-REVOKE-EXECUTE` |
| (9-ب) + (9-ج) | **جرد شامل لكل الأنواع الأربعة** في `pg_proc`: `f` function · `p` procedure · `a` aggregate · `w` window + ملخص أعداد + **منح `PUBLIC` صراحةً** | `anon_executable = 0` · `auth_executable = 0` · `public_executable = 0` |
| (10) اللوحة | **ثلاثة عشر صفًا** في استعلام واحد، **بلا قراءة مباشرة لسجل الترحيلات** (فلا تنهار إن غاب: `to_regclass` + إحصاء الكتالوج) | كل صف يحمل `measured` و`expected` و`verdict` · و`drive_file_index` بأربع حالات مفصولة |

**كيف أُثبت أن الحزمة سليمة بلا تشغيلها على `fjv`:** نُفِّذت كل استعلاماتها فعليًا على PostgreSQL (PGlite) بعد تطبيق **24/24** ترحيلًا من الشجرة مع نموذج أدوار Supabase؛ ويحرسها `tests/prodClosureAuditSql.test.ts` (10 اختبارات) الذي يُسقط الحزمة إن تسرّبت كلمة كتابة أو استُدعيت دالة من `public` — **وأُسقط عمدًا مرتين**: بإضافة `insert` (سقط: «تحوي insert») وبإضافة `select public.ensure_workspace_quota(...)` (سقط: «استدعاء دالة من public»)، ثم أُعيد فنجح.

**حدود الإحصاء التقديري — تصحيح بعد مراجعة:** `pg_stat_user_tables` تعرض صفًّا لكل جدول **بمجرد إنشائه**، فوجود الصف لا يدلّ على `ANALYZE`؛ و`n_live_tup` تقدير لا عدد. لذلك انتقل القياس إلى `pg_class.reltuples` لأن `-1` فيها تعني «لم تُجمَع إحصاءات» صراحةً، وصارت الحالات الأربع مفصولة ومُثبتة كل واحدة على حدة: غائب ⇒ `MISSING-MIGRATION` · `reltuples = -1` ⇒ `INFO-STATS-NOT-COLLECTED-YET` · `reltuples = 0` ⇒ `INFO-CHECK-EXACT-8B` · `reltuples > 0` ⇒ `ESTIMATE-POSITIVE-CHECK-8B` (وسمٌ يمنع قراءته كإثبات فهرسة). و(8-أ) صارت إشارة تقديرية بنصّها، والحكم العددي في (8-ب) عبر `count(*)`.

**وفي التتابعات فُصل التسرّب عن التعطّل:** `ACTION-REVOKE` مقابل `REVIEW-SERVICE-CANNOT-USE-SEQUENCE`. والثاني ليس احتمالًا نظريًا: الترحيل `20261206000002` يسحب صلاحيات `workspace_files_id_seq` من `public` و`anon` و`authenticated` ولا يمنح `service_role` شيئًا، والمسار `sync_owned_session` يُدرج بلا `id`؛ والاختبار يُثبت الآلية فعليًا — نفس الإدراج يفشل بـ`permission denied for sequence` ثم ينجح بعد `grant usage`. **لكن لا يُستنتج منه حال `fjv`:** مشاريع Supabase تُنشأ بمنح افتراضي لـ`service_role` قد يجعل القيمة `true` هناك، ولهذا يبقى صفّ (4-د) على الإنتاج هو الفاصل.

**اختبارات الأنواع الأربعة:** تُنشأ `aggregate` و`window function` و`procedure` حقيقية في قاعدة الاختبار؛ `aggregate`/`window` يأخذان `PUBLIC EXECUTE` **افتراضيًا** فيُكشفان قبل أي منح يدوي، و`GRANT EXECUTE ON ALL FUNCTIONS` يغطيهما **ولا يغطي الإجراء** (يحتاج `ALL PROCEDURES`) — وهذا مُثبت في اختبار مستقل، لا مستنتج من التوثيق.

**والأهم — أن `OK` ليست نتيجة غياب فحص:** يمنح الاختبار السلبي صلاحيات خطرة **فعلًا** على قاعدة الاختبار ثم يسحبها: `grant truncate` لـanon ⇒ (4) تصير `ACTION-REVOKE` و`privileges_granted > 0`؛ `grant usage, select` على تتابع ⇒ (4-د) تصير `ACTION-REVOKE` (ولو فُحص USAGE وحدها لبقي `OK`)؛ `grant execute on all functions` ⇒ (9-ب) و(9-ج) و(10) تصير `ACTION-REVOKE-EXECUTE`؛ ومثلها `grant execute … to public` وحدها بلا منحٍ لأي دور (يُقاس عمود `public_exec`/`public_executable`)؛ وبعد السحب تعود `OK`. ويُثبت اختبار آخر أن اللوحة (10) تعرض `REVIEW-NO-HISTORY-TABLE` عند غياب جدول السجل بدل أن تنهار.

---

### A4 · أول قياس فعلي على `fjv` (يد المالك، 2026-12-27)

المخرج الخام محفوظ حرفيًا في `docs/evidence/PROD-FJV-AUDIT-2026-12-27-IDENTITY-AR.md`. ما قيس حتى الآن أربعة استعلامات:

| الفحص | المخرج | الحكم |
|---|---|---|
| (1) الهوية | `LIKELY-PRODUCTION-FJV` · `pg_version = 17.12` · `13` جدولًا · `1` عرض · `2` تتابع · كائنات الحصص الأربعة `true` · `pgvector` `true` | الهوية مؤكدة بالبصمة، والشاهد الحاكم اسم المشروع في الواجهة |
| (2) الكائنات | 13 اسمًا؛ واستخراج أسماء جداول الترحيلات يعطي 13 اسمًا و`diff` **فارغ**؛ والعرض `semantic_probe_daily` وحده | لا جدول ناقص ولا زائد (يثبت الأسماء، لا التسجيل) |
| (3) RLS | 13/13: `rls = true` · `forced = false` · `policies = 0` · `OK` | «المنع الافتراضي» قائم على الإنتاج |
| (4-د) التتابعات | التتابعان: `anon/auth` = `false` في USAGE/SELECT/UPDATE · `service_role` = `true` في الثلاثة · `OK` | لا تسرّب، والمسار يعمل |
| (5) سجل الترحيلات | `history_table_exists = true` · 24 صفًّا · `duplicate_names = 0` · الترحيلات الأربعة `registered` | **تطابق تام**: `diff` بين أسماء ملفات الشجرة و24 صفًّا **فارغ** (version + name) |
| (6) كائنات الحصص وتواقيعها | الخمس دوال تُحلّ بتواقيعها بلا `null`؛ والثلاثة جداول: `rls = true` · `policies = 0` · `service_select = true` · `service_delete = false` | التواقيع **مقيسة** ومطابقة لتعريفات الشجرة؛ وسحب `delete` من `service_role` نُفِّذ على الإنتاج |
| (7) بذر الحصص | `policy_rows = 1` بسقف **50** · `updated_at = 2026-12-26 09:35:38Z` · `quota_rows = 0` · `users_without_quota_row = 3/3` | البذر **أُنجز**؛ والفهرس البذري قائم فأول نداء لكل مستخدم يُنشئ صفّه تلقائيًا (لا 503) |
| (4) صلاحيات `anon` | 13 صفًّا: الثماني `false` · `privileges_granted = 0` · `public_grants = 0` · `OK` | لا تسرّب لصلاحيات المتصفح المجهول، ولا منح `PUBLIC` |
| (4-ج) صلاحيات `service_role` | `select/insert/update = true` على 13؛ `delete/truncate = false` على `account_entitlements` و`quota_policy` و`workspace_quota_reservations` و`workspace_quotas` | الخادم يعمل، و«لا تصفير للحصص بالحذف» **مقيس** لا مفترض |
| (8) فهرس Drive | `table_exists = true` · 42 صفًّا · مستخدم واحد · 2026-12-20 01:36→01:55Z · `INDEXING-ACTIVE` | الفهرسة **جرت** لمستخدم واحد؛ تطابق التقدير مع العدّ مصادفة لا قاعدة |
| (9-ج) تنفيذ الدوال | 136 دالة · 118 مكشوفة لـ`anon`/`authenticated` · `ACTION-REVOKE-EXECUTE` | **مفتوح**: الشجرة تعرّف 18 دالة و`136−118 = 18` قرينة لا إثبات؛ الحزمة صارت تفصل الامتداد عن كودنا في (9-ج) وتسمّي المكشوف في (9-د) |

**الاستنتاجان المصحّحان لهذه الجولة:**

1. **مسار الكتابة سليم على `fjv` اليوم.** وجود 44 صفًّا في `workspace_files` (تقدير `reltuples`) كان ملتبسًا وحده؛ و(4-د) حسمه: `service_usage = true` ⇒ `nextval` يعمل بـ`service_role`. لا عطل قائم.
2. **الترحيل غير مكتفٍ ذاتيًا.** `20261206000002` يسحب ولا يمنح، ومع ذلك الصلاحية موجودة على الإنتاج ⇒ مصدرها خارج ملفات الترحيل (منح إنشاء المشروع أو منح يدوي سابق — **لم يُقَس أيّهما**). الأثر مستقبلي: مشروع يُبنى من الشجرة وحدها قد لا يحصل عليها. الإصلاح سطر `grant usage, select … to service_role` في ترحيل جديد — **مقترح، غير منفَّذ، ينتظر قرارًا منفصلًا.**

**وأثر جانبي على القسم (8):** `drive_file_index` يعطي `reltuples = 42` ⇒ الفهرسة **جرت**، وسطر «المتوقع 0 حتى أول فهرسة» لا يصف `fjv`؛ العدد الدقيق يبقى في (8-ب).

**حدّ صريح على (5):** السجل يُثبت أن (version, name) سُجّلا، **لا أن نصّ SQL المطبَّق يطابق نصّ الملف**. المطابقة النصّية لا تُقاس بهذه الحزمة؛ القرائن المؤيدة هي (2) و(3) و(4-د)، وهي «توافق» لا «تطابق نصّي».

**ما زال غير مقيس على `fjv`:** (4-ب) صلاحيات `authenticated` · (9) قائمة الثلاث عشرة · (9-ج) المعدَّل و(9-د) لفصل الامتدادات · (10) اللوحة · حالة `AGENT_QUOTA_ENFORCEMENT`.

## 4) المحور B — التوقيعات والحوكمة

| البند | الحالة | القياس | التعليق |
|---|---|---|---|
| B1 · قاعدة `required_signatures` على `main` | ✅ نشطة | M15 | لكنها في ruleset `Protect Main Branch` وحده |
| B2 · تجاوز المشرف | ⚠️ | `bypass_actors: [{RepositoryRole: admin, bypass_mode: always}]` في القواعد الثلاث النشطة | القاعدة **تُلزِم غير المشرف**؛ المالك يعبرها بصلاحيته — وهذا مسجّل في `docs/REVERSE-ENGINEERING-REPORT-2026-12-24-AR.md` (دمج #296 بـSquash متجاوزًا القاعدة) |
| B3 · رؤوس غير موقّعة على `main` | ⚠️ | M16: 4 من 8 | التزامات الدمج نفسها **موقّعة من GitHub** (`verified:true`) — فالادعاء «5 رؤوس غير موقّعة» صحيح، و«الرؤوس المدموجة غير موقّعة» غير دقيق |
| B4 · #325 عالق | ⚠️ | M18: `BLOCKED` مع خضراء كاملة | هذا **سلوك صحيح** للقاعدة، ودليل حيّ على أنها تُفرَض — لا على أنها معطّلة |
| B5 · سلسلة الوكلاء المفتوحة | ⚠️ | M18: 16 PR · 11 `UNKNOWN` · 2 `CONFLICTING` · 1 `BLOCKED` · 2 `CLEAN` | دين هندسي حقيقي: عمل مُنجَز لا يصل |

**شرط إغلاق B:** قرار مكتوب واحد من اثنين — (1) إلزام `git commit -S` على كل رأس (مع مفتاح توقيع للمالك/الوكلاء)، أو (2) توثيق استثناء صريح: «التوقيع مطلوب لغير المشرف، والمشرف يعبر موثّقًا». الاختيار قرار مالك، ولا يُتخذ هنا.

---

## 5) المحور C — إعدادات Vercel (المحور الأضعف في القياس)

| البند | الحالة | لماذا |
|---|---|---|
| C1 · جرد المتغيّرات في `Production` | ⛔ محجوب | الموصل لا يرى أي مشروع (M6) و`actions/variables` = 403 (M17) → لا أستطيع قول «موجود/غائب» لأي متغيّر |
| C2 · الأعلام الخمسة | ⚠️ مقيسة حيًّا كـ`false` | M3 — القياس صحيح، والقرار غائب |
| C3 · إعادة النشر بعد أي متغيّر | ⚠️ | المتغيّرات لا تؤثر قبل Redeploy (`docs/SUPABASE-UNIFY-KIT-AR.md`) |

**جدول القرار المطلوب — صفّ واحد لكل علم، ولا فراغ:**

| العلم | المتغيّر الحقيقي (من الشيفرة) | قرار مقبول واحد فقط | أمر التحقق |
|---|---|---|---|
| `notionConnectorConfigured` | `NOTION_CLIENT_ID` + `NOTION_CLIENT_SECRET` | تفعيل (مع ربط/قراءة/فصل حقيقي) **أو** تعطيل دائم موثّق | `/api/health` ⇒ `true` + `npm run verify:owner-settings` |
| `linearConnectorConfigured` | `LINEAR_CLIENT_ID` + `LINEAR_CLIENT_SECRET` | نفسه | نفسه |
| `dropboxConnectorConfigured` | `DROPBOX_CLIENT_ID` + `DROPBOX_CLIENT_SECRET` | نفسه | نفسه |
| `battleLeaderboardSigningConfigured` | `BATTLE_VOTE_SECRET` (≥32 حرفًا) | تفعيل بمفتاح عشوائي مستقل **أو** إبقاء لوحة المتصدرين بلا توقيع معلن | `GET /api/leaderboard` يعيد توقيعًا يُتحقَّق منه باختبار |
| `planCardEnabled` | `CELASAY_PLAN_CARD=on` | تفعيل بعد قراءة حالات `planVerifierShadow` **أو** إبقاء المسار القديم | `/api/health` يعكس العلامة |

> **تحذير منهجي:** نجاح `Deploy production` لا يعني أن الإنتاج «مهيّأ»، لأن `postDeployVerify` يسجّل `configured:false` **ملاحظةً لا فشلًا** (`docs/ENV-MATRIX.md` §شفافية البتّات). أخضر ≠ مكتمل.

---

## 6) المحور D — الأمان

| البند | الحالة | القياس | ملاحظة |
|---|---|---|---|
| D1 · تنبيهات CodeQL | ⛔ | 403 (M17) | **نجاح تشغيل CodeQL لا يثبت غياب التنبيهات** — تقييمك صحيح. لكن قاعدة `code_scanning` **مفعّلة** على `main` (`security_alerts_threshold: high_or_higher`)، أي أن تنبيهًا عاليًا جديدًا يحجب الدمج — حماية موجودة، ورؤية غائبة |
| D2 · Secret Scanning | ⛔ | 403 | المستودع **عام** (M19)، فالتنبيهات مُفعّلة من GitHub تلقائيًا في الخلف — لكن قراءتها ليست متاحة لهذه الجلسة |
| D3 · Dependabot | ⛔ | 403 | توجد PRs آلية (#326، #327) ⇒ التحديثات تعمل؛ عدّ التنبيهات غير مقروء |
| D4 · مستوى منح القاعدة | ✅ (على `yqzh`) | M9: `anon`/`authenticated` = 0 منح | تصحيح لتقييمك: هذا **تصلّب** لا فجوة |
| D5 · عزل هوية الإنتاج | ⚠️ | M13: الوظيفة `skipped` | السبب **تصميمي**: `if: github.event_name == 'workflow_dispatch'` في `post-deploy-verify.yml` — فلم تُشغَّل على دفع `main` **قط**. ليست عطلًا، بل **إثباتًا غائبًا** |
| D6 · خصوصية المستودع | ⚠️ جديد | M19: `public` | وصف المنتج «مساحة خاصة» يخصّ **البيانات**، لا الشيفرة. لكن يجب أن يكون هذا قرارًا مكتوبًا: الشيفرة عامة والبيانات خاصة |

**شرط إغلاق D:** قراءة واحدة موثّقة لعدّ التنبيهات المفتوحة (بصلاحية `security_events` للمالك أو عبر الواجهة) + تشغيل `account-check` مرة واحدة يدويًا مع أرشفة خرجه في `docs/evidence/`.

---

## 7) المحور E — الموصلات والوكيل (القدرات لا الأعلام)

| البند | الحالة | الدليل |
|---|---|---|
| E1 · موصلات مسجّلة تعمل | ✅ 5/5 بعقد `status` موحّد | `README.md` كتلة القدرات · `src/app/api/connectors/*/status/route.ts` |
| E2 · أربعة موصلات بلا مفاتيح | ⚠️ | M3 — ثلاثة OAuth (Notion/Linear/Dropbox) + توقيع Battle |
| E3 · فهرس Drive | ⛔/⏳ | §3-A6 |
| E4 · PCP (روابط الوكيل) | ❌ مطفأ افتراضيًا | `PCP_ENABLED=false` (`.env.example` · `src/lib/pcp/grants.ts`) |
| E5 · `agent.ask` | ⏳ مسودة | PR #321 (`DRAFT` + `CONFLICTING`) |
| E6 · Maker–Checker | ✅ مفعّل | `makerCheckerEnabled:true` حيًّا (M1) |
| E7 · Runner مستقل | ❌ **NO-GO** | `docs/adr/0001-local-execution-isolation-ar.md` — Bubblewrap/Podman غائبان، cgroup غير مفوَّض، Seccomp غائب |
| E8 · سؤال «يتفوق على Manus؟» | ❌ لا | `docs/CELIA-MANUS-2027-RELEASE-READINESS-AR.md:67` — «NO-GO لإطلاق وكيل مستقل عام» |

**هذا يطابق حكمك:** نواة منتج ذكي حقيقية، لا وكيل تنفيذ عام متكامل. لا ميزة جديدة تُبنى قبل إغلاق §3.

---

## 8) ما لم يُقس في هذه الجلسة — ولماذا (لا استنتاج بديلًا عن قياس)

| البند | سبب الحجب | كيف يُقاس (خطوة واحدة) |
|---|---|---|
| مخطط `fjvwinhmqrgpegcpkwwb` كاملًا | الموصل لا يراه (403) | `supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql` — عشرة أقسام، استعلام كل مرة، وأولها بصمة تمييزية ترفض المتابعة إن لم يكن المشروع `fjv` |
| `tenant.project` (هل البوابة `approved`؟) | `/api/health` العميق يتطلب `ADMIN_USER_IDS` | تسجيل دخول المالك ثم `GET /api/health` (العميق) وقراءة `tenant.project` = `approved` |
| `quota_policy` والفرض | نفسه | `supabase/checks/PROD-QUOTA-VERIFY-2026-12-26.sql` (7 استعلامات) |
| متغيّرات Vercel في `Production` | الموصل يرى `projects: []` | الجهة الوحيدة: Settings → Environment Variables (لقطة شاشة أو عدّ أسماء) |
| أسرار/متغيّرات GitHub | 403 | Settings → Secrets and variables → Actions |
| تنبيهات CodeQL/Secret/Dependabot | 403 | Security → Code scanning / Secret scanning / Dependabot |
| `disable_signup` على `fjv` | لا موصل | Authentication → Sign Up/Providers (كما في حزمة التوحيد) |
| تشغيل عزل الهوية على الإنتاج | مهارة الوظيفة `workflow_dispatch` فقط | `gh workflow run post-deploy-verify.yml -f expected_sha=a1ccc9e0…` ثم أرشفة الخرج |

---

## 9) خطة الإغلاق — بترتيب لا يُخالَف

### P0 · أسابيع الصفر (كلها بيد المالك أو بموافقته)

| # | المهمة | شرط الإغلاق | من يملكها | الأثر إن لم تُغلق |
|---|---|---|---|---|
| **P0-1** | تثبيت هوية الإنتاج في المستودع: `fjv` = الإنتاج، وتوثيق مصير الافتراضي `yqzh` في `supabaseConfig.ts` | نصّ صريح في `OWNER-SETTINGS.md` + قرار A2 (إبقاء/إزالة) | المالك يقرر · الوكيل ينفّذ | كل تدقيق قادم يقيس القاعدة الخطأ |
| **P0-2** | تدقيق `fjv` للقراءة فقط (A3 + A4) + قراءة `tenant.project` | مخرج `PROD-READONLY-AUDIT.sql` + `PROD-QUOTA-VERIFY` مؤرشفًا في `docs/evidence/` + `tenant.project=approved` | المالك (SQL Editor) | «RLS/منح/حصص/بوابة المشروع» على `fjv` تبقى مجهولة |
| **P0-3** | قرار لكل علم من الخمسة (تفعيل أو تعطيل دائم) | جدول §5 مكتمل بلا فراغ + `/api/health` يعكس النتيجة بعد Redeploy | المالك | «اكتمال الإنتاج» بلا معنى مع 5 أعلام مجهولة |
| **P0-4** | حسم التوقيعات (B): إلزام أو استثناء موثّق | `git log --show-signature` على `main` لا يعرض رأسًا غير موقّع بلا سبب مسجّل | المالك | خمسة رؤوس غير موقّعة على `main` تضعف سلسلة الإثبات |
| **P0-5** | رؤية أمنية واحدة | عدّ التنبيهات المفتوحة (CodeQL · Secret · Dependabot) موثّقًا بالتاريخ | المالك | «CodeQL نجح» يظل ادعاءً لا إثباتًا |
| **P0-6** | تشغيل `account-check` مرة واحدة على الإنتاج | تشغيل `workflow_dispatch` أخضر + خرجه مؤرشفًا | المالك/الوكيل بأمره | عزل الإنتاج يبقى غير مُثبت |
| **P0-7** | بذر سياسة الحصص ثم الفرض (A4 → A5 بالترتيب) — **الشطر الأول مُنجز ومقيس: صفّ واحد بسقف 50 (2026-12-26 09:35:38Z)** | المتبقي: `AGENT_QUOTA_ENFORCEMENT=1` ثم 3 قياسات (خصم/استرداد/503) | المالك | الوكيل بلا سقف، أو معطّل للجميع إن عُكس الترتيب |

### P1 · بعد إغلاق P0 كاملًا

| # | المهمة | شرط الإغلاق |
|---|---|---|
| P1-1 | اختبار الموصلات الثلاثة Connect/Read/Disconnect بحساب اختبار | خرج مؤرشف في `docs/evidence/` + صف `true` في `/api/health` |
| P1-2 | فهرسة Drive على `fjv` (A6) | `drive_file_index > 0` + `indexAvailable:true` في الرد |
| P1-3 | تنظيف 16 PR: دمج #325/#326/#327، إعادة أساس أو إغلاق الباقي بسبب مكتوب | `gh pr list --state open` ≤ 4، وكل إغلاق بسببه |
| P1-4 | توحيد المستندات مع الشيفرة: W1 الصحيح، وحذف ادعاءات `policies=0` كفجوة | `npm run gate` خضراء + لا تعارض بين `docs/` و`src/` |

### P2 · لا يبدأ قبل P1

| # | المهمة | شرط الإغلاق |
|---|---|---|
| P2-1 | إعادة تأهيل Runner (ADR-0001) | هدف واحد يجتاز `ISOLATION-QUALIFICATION-V1` ثم ADR جديد **GO** |
| P2-2 | `agent.ask` (#321) خارج المسودة | PCP مفعّل + ميزانية + تحقق + تراجع، ومسار كامل من هدف إلى نتيجة |
| P2-3 | إثبات «وكيل متكامل» | مهمة واقعية من البداية للنهاية بلا تدخل، مع أثر قابل للمراجعة |

---

## 10) قرار GO/NO-GO الموثّق

```
القرار: NO-GO لإعلان Production-Ready / الإطلاق العام.
        GO   للإبقاء على Private Production Alpha قيد التشغيل.

السبب: قاعدة الإنتاج (fjv) لم تُقَس من هذه الجلسة (403)، والأعلام الخمسة
        بلا قرار، وفرض التوقيعات يتجاور مع تجاوز مشرف، والرؤية الأمنية صفر (403)،
        وعزل الإنتاج لم يُشغَّل قط. هذه فجوات إثبات، لا فجوات بناء.

التحوّل إلى GO مشروط بخمسة شروط مجتمعة:
  1. P0-1 + P0-2: هوية مثبّتة + تدقيق fjv مؤرشف.
  2. P0-3: خمسة أعلام، كل واحد بقرار مكتوب ينعكس في /api/health.
  3. P0-5 + P0-6: عدّ تنبيهات موثّق + account-check أخضر على الإنتاج.
  4. P0-4: التوقيعات إمّا مفروضة فعليًا أو مستثناة صراحةً.
  5. P0-7: الحصص مبذورة ومفروضة ومقيسة بثلاث حالات.

ما لا يشمله هذا القرار: النظام يعمل ويُخدم، والوصول إليه إجباري، والنشر مثبت.
```

**توقيع النطاق:** هذا المستند لا يغيّر سلوكًا. القرارات فيه **مقترحة**، وكل بند يبدأ بحرف `P0` لا يُنفَّذ إلا بموافقة صريحة من المالك.

---

## 11) ما لم يتغيّر في هذه الجلسة (إفصاح)

- **لم** يُنشأ أو يُعدَّل متغيّر بيئة في Vercel أو GitHub.
- **لم** يُنفَّذ أي SQL كتابةً من هذه الجلسة: كل استعلامات `yqzh` هنا `select` فقط، وحزمة `fjv` نفّذها المالك بنفسه قراءةً (مخرجاتها في `docs/evidence/`).
- **لم** يُدمج PR، ولم يُفتح PR، ولم يُشغَّل سير عمل.
- **لم** يُمسّ `supabase/migrations/` ولا `src/`.
- **الإضافات (ملفات فقط، لا سلوك):** هذا التقرير · `supabase/checks/PROD-FJV-CLOSURE-AUDIT-2026-12-27.sql` (تدقيق `fjv`، قراءة فقط) · `tests/prodClosureAuditSql.test.ts` (حارسه). **صفر تغيير في منطق `src/`** — الملف الوحيد المتغيّر تحت `src/` هو مولّد البيانات `src/data/nexusMap.json` (خريطة الشجرة)، وصفر SQL كتابة وصفر متغيّر بيئة.
- **مقيس على الإنتاج اليوم:** `/api/health` عند `2026-12-27T08:44:08Z` ← `a1ccc9e` · و`redirect_uri` ← `fjvwinhmqrgpegcpkwwb`.
