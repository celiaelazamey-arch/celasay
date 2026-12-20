# خطة تنفيذية — نطاق `drive.metadata.readonly` في موصّل Google Drive بـ`celasay`

- **التاريخ:** 2026-12-20 (UTC)
- **الفرع المرجعي:** `arena/8ce2f36d-celasay` · **الأساس:** `486ba5ad07a1f7d03600128e463d53bbef81885c` (`origin/main`)
- **المصدر المطلوب ترجمته:** صفحة مشاركة Gemini «Google Drive Metadata Scopes» (`https://share.gemini.google/lhJGZsOTqvCz`) — قُرئت للمعلومات فقط، ولم يُنقل منها أي اسم ملف أو API أو رقم غير مُتحقَّق منه في هذه الشجرة.
- **مرجع Google الرسمي:** [Choose Google Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [changes.list](https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list) · [files.list](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list)
- **المرجع الحاكم في المستودع:** [`AGENTS.md`](../AGENTS.md) · [`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md) · [`CONTRIBUTING.md`](../CONTRIBUTING.md) · [`docs/OWNERSHIP-AND-COMMERCIAL-USE-AR.md`](OWNERSHIP-AND-COMMERCIAL-USE-AR.md)

> **صدق أولًا — ما تعنيه «0% خطأ» هنا:** لا توجد طريقة هندسية تضمن صفر خطأ أبديًا. التعريف التنفيذي المعتمد (نفس تعريف [`docs/EXECUTION-PLAN-FROM-HERE-AR.md`](EXECUTION-PLAN-FROM-HERE-AR.md) §0): **صفر بوابة فاشلة · صفر اسم مُختلق · صفر تغيير إنتاج بلا إذن المالك · صفر ادعاء بلا أمر يعيد قياسه**. كل بند أدناه مُتحقَّق منه بـ`grep`/قراءة فعلية في هذه الشجرة بتاريخ أعلاه، وكل اختبار مذكور يجب أن **يفشل قبل التغيير** ثم يمرّ بعده.

---

## 0) الخلاصة في جدول واحد

| الموجة | الهدف | يغيّر سلوك الإنتاج؟ | تحتاج ترحيلًا؟ | بوابة الخروج |
|---|---|---|---|---|
| **0** | تصحيح ادعاءات النطاق المتقادمة + إصلاح تحذير lint الوحيد | لا (نصوص + سطر اختبار) | لا | `npm run gate -- --fast` + `npm run lint` بلا تحذيرات |
| **1** | **بوابة نطاق fail-closed**: فعل `index-drive` يرفض منحة `drive.file` وحدها بـ`409` صريح | نعم (رفض بدل نجاح صامت) | لا | اختبار يفشل قبل ثم يمرّ + `npm run gate` |
| **2** | معالجة `invalid_grant` كطلب إعادة موافقة صريح (`409`) بدل `502` مبهم | نعم (رمز خطأ أوضح) | لا | اختبار يحاكي `400 invalid_grant` |
| **3** | ترقيم صفحات فعلي لقائمة مجلد Drive (بدل صفحة واحدة 30 أو 1000) | نعم (تغطية أشمل) | لا | اختبار `nextPageToken` بصفحتين |
| **4** | حارس ساكن يمنع مسارات المحتوى/التصدير/تسريب التوكن للعميل | لا (بوابة CI) | لا | `node tools/driveScopeGuard.mjs` يفشل عند حقن `alt=media` |
| **5** | (مؤجَّلة — قرار مالك) مزامنة تفاضلية `changes.list` + تخزين المؤشر + التحقق من Google للتطبيق | نعم | **نعم** | لا تُنفَّذ إلا بإذن المالك (§6) |

**قاعدة الترتيب:** كل موجة PR مستقل على الفرع الحالي فقط، ولا تبدأ موجة قبل خروج سابقتها (`npm run gate` كامل أخضر). الموجات 0–4 لا تضيف ترحيلًا ولا تمسّ قاعدة الإنتاج.

---

## 1) الحقائق المُتحقَّقة في الشجرة اليوم (لا تُخترع أسماء غيرها)

### 1.1 النطاقات — `src/lib/googleDriveConnector.ts`

| الثابت | السطر | القيمة | ملاحظة |
|---|---:|---|---|
| `GOOGLE_DRIVE_SCOPE` | 27 | `https://www.googleapis.com/auth/drive.file` | غير حسّاس (Non-sensitive) حسب Google |
| `GOOGLE_DRIVE_METADATA_SCOPE` | 35–36 | `https://www.googleapis.com/auth/drive.metadata.readonly` | **Restricted** حسب جدول Google الرسمي — يستلزم تحقّق التطبيق، ولا يمنح محتوى أي ملف |
| `GOOGLE_USERINFO_EMAIL_SCOPE` | 37 | `https://www.googleapis.com/auth/userinfo.email` | لربط الحساب |
| `GOOGLE_DRIVE_OAUTH_SCOPES` | 38 | الثلاثة مجمّعة بمسافة | الافتراضي في `buildGoogleDriveAuthUrl` (السطر 149) |
| `GOOGLE_WORKSPACE_OAUTH_SCOPES` | 66–72 | الثلاثة + Gmail/Calendar/Docs/Sheets/Slides | ترقية اختيارية عبر `?workspace=1` |
| `GOOGLE_DRIVE_WORKSPACE_FOLDER` | 73 | `Celasay Arena Workspace` | المجلد الافتراضي |

### 1.2 تدفّق OAuth والتخزين (مُثبت بالكود)

- `createPkceAndState()` (سطر ~124): `state` 24 بايت و`codeVerifier` 32 بايت بـ`base64url`، وتحدٍّ `S256`.
- `buildGoogleDriveAuthUrl` (سطر ~137–159): `prompt=consent`, `access_type=offline`, `include_granted_scopes=true`؛ و`scope` إمّا `GOOGLE_DRIVE_OAUTH_SCOPES` أو ما يمرّره `?workspace=1`.
- `connect/route.ts`: `redirectUri = ${req.nextUrl.origin}/api/connectors/google-drive/callback`، كوكي `celasay_gdrive_oauth` بختم `sealOAuthState` وصلاحية `exp: Date.now() + 10 * 60_000` و`maxAge: 600`، تحديد معدّل `15/60s`.
- `callback/route.ts`: يتحقق من الختم (`openSealedOAuthState` مع `requireCodeVerifier: true`)، حرس تغيير الحساب یقارن `account_email` (السطور 83–85)، ويدمج النطاق `existing.scope ∪ tokens.scope` (السطور 95–97).
- `exchangeGoogleDriveCode` (سطر ~199) و`refreshGoogleDriveToken` (سطر ~233): كلاهما `fetch` خام إلى `https://oauth2.googleapis.com/token` بـ`AbortSignal.timeout(8000)` و`redirect:'error'`، ويرميان عند الفشل: `data?.error_description || data?.error || token-{exchange|refresh}-${res.status}` (السطران 194 و228).
- `upsertDriveConnectorRecord` (سطر 295): يخزّن `scope` النصّي كما أعادته Google، وصلاحية الوصول تنتهي عند `now + max(60, expiresIn − 60)` ثانية، والرموز تُشفَّر بـAES-256-GCM (`v1:<iv>:<tag>:<ct>`) عبر `tokenEncryption.ts` (`TOKEN_ENCRYPTION_KEY` + `TOKEN_ENCRYPTION_KEY_PREVIOUS` أثناء التدوير).
- `resolveValidDriveAccessToken` (سطر 384): يعيد استخدام توكن صالح إن بقي أكثر من 60 ثانية، وإلا يجدّد ويكتب الصفّ مجددًا.

### 1.3 الأسطح الحسّاسة (موجودة فعلًا — لا يُضاف مسار API جديد)

| المسار/الدالة | السلوك اليوم | الدليل |
|---|---|---|
| `GET /api/connectors/google-drive` | حالة + `?listFiles=1` + `?indexSearch=` | `src/app/api/connectors/google-drive/route.ts` |
| `GET .../status` | `{ok, configured, connected, scope, accountEmail, updatedAt}` — **بلا أي توكن**، `503 status-unavailable` عند تعذّر المتجر | `status/route.ts` (السطور 60 و70) |
| `POST ...` `sync` / `disconnect` / `sync-project` / `index-drive` | CSRF `checkCookieSameOrigin`، تحديد `20/60s`، جسم ≤1MiB عدا `sync` 10MiB، رموز 400/403/404/429/502/503 | `route.ts` (السطور 160–196، 210، 229، 388، 442) |
| `listDriveWorkspaceFiles` | `files(id,name,mimeType,modifiedTime,webViewLink)`، `orderBy=modifiedTime desc&pageSize=30` — **صفحة واحدة بلا `pageToken`** | `googleDriveConnector.ts` سطر 580 |
| `existingIdsByName` | `fields=files(id,name)&pageSize=1000` — **بلا `pageToken`** | `driveProjectSync.ts` سطر 222 |
| `syncWorkspaceFilesToDrive` | حتى 50 ملفًا × 300,000 حرف، رفع multipart | `googleDriveConnector.ts` سطر ~672 |
| `driveProjectSync.ts` | `MAX_PROJECT_FILES = 200` (سطر 21) · `MAX_PROJECT_FILE_CHARS = 1_000_000` (سطر 25) | — |
| `driveIndex.ts` | جدول `drive_file_index`، `DRIVE_INDEX_SIMILARITY_THRESHOLD = 0.35`، مقتطف `''` لمصدر `'drive-metadata'`، `indexAvailable:false` بصدق إن غاب الجدول | `src/lib/driveIndex.ts` |
| مسار المحتوى | **غائب تمامًا**: `grep` في `src/` عن `alt=media|files.export|webContentLink` = لا نتائج | تحقُّق 2026-12-20 |

### 1.4 حالة النشر الحيّ

- `origin/main` عند `486ba5a` **يحتوي أصلًا** `GOOGLE_DRIVE_METADATA_SCOPE` (تحقّق: `git show origin/main:src/lib/googleDriveConnector.ts | grep METADATA`).
- أيّ ربط جديد يستلم النطاقين؛ **الروابط القائمة تبقى بلا النطاق الوصفي حتى إعادة موافقة واحدة** — وهذا مكتوب في تعليق الكود نفسه (السطور 29–34).
- الترحيلات: 20 في المستودع / 16 مطبَّق حيًّا، والمعلّقة معلنة في `tools/evidence/real-verification-2026-12-06.json` تحت `pending_repo_migrations` (ومنها `20261217000000_drive_file_index.sql`).

---

## 2) مطابقة صفحة Gemini مع الواقع — ما يُؤخذ وما يُرفض

| ما تقترحه الصفحة | حالته في `celasay` | القرار |
|---|---|---|
| `drive.metadata.readonly` لا يمنح محتوى أيّ ملف؛ المحتوى يحتاج `drive.readonly` أو `drive.file`+Picker | مطابق لجدول Google الرسمي | ✅ نبقى على البيانات الوصفية فقط — بلا `drive.readonly` |
| تغيير النطاق في الكود لا يوسّع رموزًا قائمة — يلزم re-consent | مطبَّق أصلًا في `GOOGLE_DRIVE_OAUTH_SCOPES` + `prompt=consent` | ✅ مغطّى؛ يبقى إبراز الحالة للمستخدم (§الموجة 1) |
| `fields` صريحة، وتفضيل `capabilities`، ومفاتيح `resourceKey`، وتخزين `granted_scopes` لكل توكن | `fields=` صريحة في 10 مواضع؛ `record.scope` يخزّن ما منحته Google فعلًا | ✅ جزئيًا موجود، يبقى حرس الفشل الصريح |
| `oauth_connections` / `oauth_connections_safe` / `token-vault.ts` / `DRIVE_TOKEN_KEYS` / `scripts/check-drive-connector.mjs` / `src/lib/drive/drive-policy.ts` | **أسماء غير موجودة في المستودع** | ❌ لا تُنشأ بهذه الأسماء؛ التخزين القائم `user_connectors` + `tokenEncryption.ts` + `tools/` |
| Zod لتحقق البيئة | `zod` غير مُدرَج في `package.json`، والتحقق القائم `tools/env_matrix_audit.py` + `docs/ENV-MATRIX.md` | ❌ لا اعتماد جديد؛ أي `process.env.X` جديد يحتاج صفًّا في `docs/ENV-MATRIX.md` |
| `changes.list` + `startPageToken` + `410 Gone` + قفل تزامن | **غير موجود**: لا `changes`/`startPageToken` في `src/` | ⏸ موجَّل للموجة 5 لأنه يحتاج عمود مؤشر (ترحيل + تحديث نسبة الترحيلات في التقرير) |
| فحص مضادّ (negative probe) وإعادة رفض المحتوى تحت `metadata_only` | لا مسار محتوى أصلًا | ✅ يُثبَّت بحارس ساكن (الموجة 4) + اختبارات 403/409 |
| مقارنة `sub` بدل بريد الحساب في callback | الـcallback اليوم يقارن `account_email` ولا يخزّن `sub` | ⚠️ يحتاج عمودًا — يبقى البريد (fail-closed اليوم) ويُسجَّل بندًا للموجة 5 |
| حارس CI ساكن يمنع `alt=media`/`files.export`/`NEXT_PUBLIC_DRIVE_TOKEN` | غير موجود | ✅ يُنفَّذ في `tools/driveScopeGuard.mjs` ويُسجَّل في `CHECKS` داخل `tools/precommit.mjs` |
| قفل تعارض `409 SYNC_IN_PROGRESS` وبصمة `event_batch_hash` | لا حاجة قبل المزامنة التفاضلية | ⏸ مع الموجة 5 |

---

## 3) الفجوات المؤكَّدة (هذه هي بنود العمل الفعلية)

1. **`record.scope` معروض لا مُنفَّذ.** يظهر في 4 مواضع عرض/دمج فقط: `googleDriveConnector.ts:418`، `callback/route.ts:96`، `google-drive/route.ts:131`، `status/route.ts:60`. لا دالة تفويض مثل «عملية البيانات الوصفية تتطلب نطاق البيانات الوصفية». النتيجة اليوم: منحة `drive.file` فقط تستدعي `index-drive` وتنجح بصفوف فارغة/جزئية بصمت (`ensureWorkspaceFolder`+`listDriveWorkspaceFiles` على المجلد المثبّت لا تعيد إلا ملفات التطبيق تحت `drive.file`).
2. **`invalid_grant` غير معالَج في أي مكان في `src/`** (`grep -rn "invalid_grant|reconsent|needs_reconsent"` = لا نتائج). التجديد الفاشل يرمي نصًّا عامًّا يصل إلى المستخدم كـ`502 google-drive-*-failed` بلا وضوح أنه يحتاج إعادة ربط.
3. **قائمة المجلد صفحة واحدة.** `listDriveWorkspaceFiles` بـ`pageSize=30` بلا `pageToken`؛ و`existingIdsByName` بـ`pageSize=1000` بلا `pageToken`. مجلد أكبر من 30 ملفًا يُفهرس جزئيًا بصمت.
4. **لا مزامنة تفاضلية** (`changes.list`/`startPageToken` غائبة تمامًا).
5. **نصوص وادعاءات متقادمة** تخالف الكود بعد توسيع النطاق:
   - `.env.example:153` — «The first Drive connection requests ONLY `drive.file` + account email.»
   - `README.md:138` — صف Google Drive يذكر `drive.file` + `userinfo.email` فقط.
   - `docs/google-drive-oauth-setup.md:27` — جدول النطاقات يذكر نطاقين فقط، والسطر ~31 يقول «الـ scopes المستخدمة غير حساسة — لا حاجة لمراجعة Google» (صحيح لـ`drive.file` و**خاطئ** لـ`drive.metadata.readonly` التي هي Restricted).
   - `src/data/arenaData.ts:86` — «(`drive.file` scope only)».
   - `src/components/ConnectorsModal.tsx:890-894` — وسم «متصل (صلاحية drive.file فقط)» ثابت لا يقرأ `driveData.scope`.
   - `docs/google-workspace-oauth-setup.md:9` و`:33` — «Drive: `drive.file` — only files created/opened» وتَقييد Google verification بـ«restricted Gmail scopes» وحده (أُضيفا في 2026-12-20 بعد جرد ثانٍ).
   - ⛔ **`.env.example:153` محجوب عن الشحن:** `tools/auto_ship.py::scan_files` يرفض أي ملف يبدأ بـ`.env` («environment file is not shippable»، مثبَّت بـ`tests/test_auto_ship.py::test_environment_file_is_blocked_by_name`) — تعديل التعليق فيه يتطلب قرار مالك صريح بتغيير الماسح في شقّ مستقل؛ لا يُتجاوز. التفصيل والخياران في `docs/GOOGLE-DRIVE-WAVE0-CHECKLIST-AR.md` §1.2.
6. **تحذير lint الوحيد على الفرع:** `tests/googleDriveConnector.test.ts:9` — `GOOGLE_DRIVE_METADATA_SCOPE` مستورد ولا يُستخدم (`eslint` يخرجه تحذيرًا واحدًا).

---

## 4) الخطة التنفيذية — الموجات 0–4 (قابلة للتنفيذ الآن، بلا ترحيل وبلا لمس الإنتاج)

### قواعد ثابتة لكل موجة (تُقرأ قبل التنفيذ)

- **لا `it()` جديد دون تحديث التقرير المؤرَّخ.** كل `it(` مضاف يرفع عدّاد `readinessScore` `tests` فوق **2189**، ويسقط `tests/test_verification_report_guard.py` إن لم يُحدَّث `docs/VERIFICATION-REPORT-2026-12-12-AR.md` السطر 347: يُضاف إلى الخلية قيد مؤرَّخ بصيغة السجل القائم («وكان **2189** قبل … في جلسة 2026-12-20: +N تصريحات في …») ويُستبدل الرقم الغامق الحالي بالجديد. **لا يُحذف ولا يُعاد كتابة أي رقم تاريخي سابق.**
- **أي تعديل على ملف نصّي متتبَّع يُغيّر `corpus.sha256` في `docs/evidence/retrieval-eval-2026-12-16.json`.** بعد آخر تعديل في الموجة وقبل `ship`: `npm run eval:retrieval` داخل نفس الشجرة، ثم أضِف الـJSON المحدَّث إلى الالتزام. لا تُحرَّر البصمة يدويًا.
- **حقول مولَّدة:** لا تُحرَّر يدويًا؛ شغّل `node tools/precommit.mjs` ثم راجع الفرق (README readiness + `docs/STATE-DOSSIER-AR.md` + `src/data/nexusMap.json` + `docs/assets/nation-map.svg`). إضافة مستند جديد إلى `docs/` تزيد عدّ المستندات في كتلة README وفي ملف الدولة — تُعاد التوليد تلقائيًا.
- **لا قيم شبيهة بأسرار في الاختبارات الجديدة.** الماسح `tools/auto_ship.py` (`ASSIGNMENT`) يمسك أي `name = 'literal'` حيث الاسم يحوي `token|secret|api_key|password|credential` والقيمة ≥8 أحرف — حتى لو كانت fixture. لذلك في الاختبارات الجديدة استعمل أسماء حقول لا تطابق النمط (`error`, `scope`, `message`) أو ثوابت موجودة (`encryptSecret('real-refresh-token')` نداء دالة لا مطابقة إسناد)، **وإلا** سقط `secret_waiver_audit.py` ووجب صف تنازل جديد يرفع العدد 124 ويستلزم قيدًا مؤرَّخًا في التقرير أيضًا. تفادَ ذلك كليًا أفضل.
- **مراجعة `tools/env_matrix_audit.py`:** لا تقرأ الموجات 0–4 أي `process.env.X` جديد في `src/` (كل الدوال الجديدة نقية تأخذ `scope` وسيطًا) — فلا حاجة لتعديل `docs/ENV-MATRIX.md`.
- **رسائل الالتزام** تطابق `^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?: .{3,100}$` — `deps(...)` مرفوضة. الشحن عبر `npm run ship -- --msg "…"` فقط، على الفرع `arena/8ce2f36d-celasay` وحده.

---

### الموجة 0 — صدق النصوص + إصلاح تحذير lint (بلا تغيير سلوك)

**الملفات والتعديل الدقيق:**

1. `tests/googleDriveConnector.test.ts` (السطر 68–83، الاختبار `builds OAuth URL requesting only drive.file incremental scope + PKCE S256`):
   - أضف بعد سطر فحص `GOOGLE_DRIVE_SCOPE`:
     ```ts
     expect(scope.split(' ')).toContain(GOOGLE_DRIVE_METADATA_SCOPE);
     ```
     هذا يُستخدم الاستيراد غير المستخدم في السطر 9 فيختفي التحذير الوحيد، **ويحوّل الاختبار إلى تثبيت التوسيع بدل ادعاء «drive.file فقط»**. عدّل عنوان الاختبار إلى: `builds OAuth URL requesting drive.file + metadata.readonly + PKCE S256`. (لا يزيد عدد `it(` — 12 كما هي.)
2. `.env.example` سطر 153: استبدل جملة «ONLY `drive.file` + account email» بـ: الطلب الافتراضي `drive.file` + `drive.metadata.readonly` + `userinfo.email`، وملاحظة أن الروابط القائمة تحتاج إعادة موافقة واحدة لالتقاط النطاق الوصفي، وأن `drive.metadata.readonly` نطاق Restricted يستلزم تحقّق Google قبل مستخدمين غير test users.
3. `README.md` سطر 138 (خلية التفاصيل فقط): أضف `drive.metadata.readonly (بيانات وصفية فقط — بلا محتوى)` وجملة إعادة الموافقة. **لا تلمس أي عدد في README** (يحرسه `tests/repoConsistency.test.ts` و`tests/claimHonesty.test.ts`).
4. `docs/google-drive-oauth-setup.md`: أضف صفًّا في جدول §2 للنطاق `https://www.googleapis.com/auth/drive.metadata.readonly` بوصفه **Restricted** بحسب توثيق Google، واستبدل عبارة «الـ scopes المستخدمة غير حساسة — لا حاجة لمراجعة Google» بعبارة صحيحة: `drive.file` غير حسّاس، أما `drive.metadata.readonly` فمُقيَّد ويستلزم OAuth verification لمستخدمين خارج قائمة Test users؛ وأبقِ تحذير رموز Testing (7 أيام) كما هو.
5. `src/data/arenaData.ts` سطرا 86–87: بدّل «(`drive.file` scope only)» إلى «(`drive.file` + `drive.metadata.readonly` metadata only)» وما يقابلها بالعربية. (لا اختبار يثبّت هذه العبارة — تحقّق: `grep -rn "scope only" tests/` = لا نتائج.)

**اختبار يفشل قبل الإصلاح؟** لا اختبار جديد في هذه الموجة؛ الفشل قبل الإصلاح يظهر في `npm run lint` (تحذير واحد) وفي قراءة النصوص. إن أردت حارسًا للسطور الثابتة أضِفه في الموجة 4 ضمن توسعة الحارس لا هنا.

**بوابة الخروج:**
```sh
npm run lint          # 0 errors, 0 warnings
npm run gate -- --fast
```
الالتزام: `docs(google-drive): align scope docs with drive.metadata.readonly and use metadata constant in test`

---

### الموجة 1 — بوابة نطاق fail-closed (الفرق الحقيقي بين «معروض» و«مُنفَّذ»)

**الفكرة:** دالة نقية صغيرة تقرأ نص `record.scope` وتُقرّر أي عملية بيانات وصفية مسموحة. **بلا `process.env`** حتى لا تلمس مصفوفة البيئة.

**ملف جديد:** `src/lib/driveScopePolicy.ts`
```ts
import { GOOGLE_DRIVE_METADATA_SCOPE, GOOGLE_DRIVE_SCOPE } from '@/lib/googleDriveConnector';

/** يفصل النطاقات بمسافة كما تُخزَّن في user_connectors.scope (نفس شكل Google). */
export function splitGrantedScopes(scope: string): Set<string> { … }

export type DriveScopeMode = 'metadata' | 'file-only' | 'none';

/** 'metadata' فقط إن مُنح drive.metadata.readonly فعلًا؛ drive.file وحده = 'file-only'. */
export function driveScopeMode(scope: string): DriveScopeMode { … }

/** تفويض صريح لعملية قراءة البيانات الوصفية؛ المفتاح الافتراضي رفض. */
export function allowsDriveMetadataRead(scope: string): boolean {
  return driveScopeMode(scope) === 'metadata';
}
export function driveMetadataRequired(scope: string): boolean { … }
```
(الاستيرادان `GOOGLE_DRIVE_SCOPE`/`GOOGLE_DRIVE_METADATA_SCOPE` يجب أن يُستخدما فعلًا وإلا تحذير lint — استخدمهما في `driveScopeMode`، أو اكتفِ بالنطاق الوصفي فقط.)

**تعديل `src/app/api/connectors/google-drive/route.ts` في `action === 'index-drive'` (بعد السطر 390 حيث يُستدعى `resolveValidDriveAccessToken`):**
```ts
if (!allowsDriveMetadataRead(resolved.record.scope)) {
  operationalAudit({ component: 'google-drive', action: 'drive-indexed', outcome: 'failed' });
  return finish(
    NextResponse.json(
      {
        ok: false,
        connected: true,
        error: 'drive-metadata-scope-required',
        reconnectUrl: '/api/connectors/google-drive/connect',
      },
      { status: 409 }
    )
  );
}
```
هذا يوازي نمط `google-workspace/route.ts` القائم (رمز `409` مع `reconnectUrl` — السطور 144–152 هناك). **لا تغيّر مفاتيح `/status`** (يقفلها `tests/googleDriveStatus.test.ts:191-193` على `accountEmail, configured, connected, ok, scope, updatedAt`).

**تعديل `GET /api/connectors/google-drive` (اختياري لكنه ضروري لصدق الواجهة):** بعد جلب `record`، أضف في جسم الاستجابة **حقلًا إضافيًا** `requiresReconsent: Boolean(record && !allowsDriveMetadataRead(record.scope))` (حقل جديد فقط؛ لا اختبار حاليًا يقفل مفاتيح هذا المسار). احرص ألّا يظهر في مسار `?indexSearch=` ولا في مسار `!configured` إن أردت أدنى أثر — الأبسط إضافته في استجابة `record` الموجودة فقط.

**واجهة `ConnectorsModal.tsx` (السطور 77–86 و890–894):**
- أضف `requiresReconsent?: boolean` و`scope?: string` إلى `interface GoogleDriveData` (موجود `scope?` أصلًا سطر 82).
- استعمل التحقق التالي كي لا تنكسر اختبارات المكوّن التي تُرجع `{ok, configured, connected}` بلا `scope`:
  ```ts
  const driveNeedsReconsent = Boolean(driveData?.connected && driveData?.requiresReconsent);
  ```
  واعرض بدلًا من الوسم الثابت «متصل (صلاحية drive.file فقط)»:
  - إن `driveNeedsReconsent`: «Google Drive — متصل (نطاق وصفي ناقص؛ أعد الربط مرة واحدة)» / بالإنجليزية المقابل.
  - وإلا: «Google Drive — متصل (drive.file + metadata.readonly)» / «Connected (drive.file + metadata.readonly)».
  هذا يزيل الادعاء الثابت المتقادم دون كسر أي اختبار mock (الحقل غير موجود = falsy).

**الاختبارات (تُضاف — ترفع العدّاد، طبّق قاعدة التقرير):**
في `tests/driveIndexRoute.test.ts`:
- **أولًا حدّث الـstub** (السطر 38): `scope: 'drive.file'` → `scope: \`${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE}\`` (استورد الثابتين من `@/lib/googleDriveConnector`) — وإلا انكسرت الاختبارات القائمة الثلاثة بعد البوابة، لأن `drive.file` المختصر ليس الـURI الكامل الذي تعيده Google ولا يقارنه `splitGrantedScopes`. هذا تحديث stub مشروع وليس تغيير عقد.
- اختبار جديد: `index-drive refuses a drive.file-only grant with 409 drive-metadata-scope-required` — stub بصفّ `scope: GOOGLE_DRIVE_SCOPE` فقط؛ يتوقع `409`، `error: 'drive-metadata-scope-required'`، `reconnectUrl`، **وأنه لم يُستدعَ أي `fetch` إلى `drive/v3/files`**.
- اختبار جديد للدالة النقية في ملف جديد `tests/driveScopePolicy.test.ts`: `metadata` عند النطاقين، `file-only` عند `drive.file` وحده، `none` عند `''` أو نص عشوائي، ورفض المفتاح الافتراضي.

في `tests/connectorsModal.test.tsx` (إن أضفت الحالة في الواجهة): اختبار أن `requiresReconsent:true` يُظهر نص إعادة الربط، و`false` لا يُظهره. (يقرأ الاختبار القائم الـmock الافتراضي بلا الحقل فلا يتأثر.)

**تدقيق عدم المساس بمسارات أخرى:** `sync-project` و`sync` **لا يُبوَّبان** على النطاق الوصفي — كلاهما يعمل بـ`drive.file` وحده وهذا سلوكهما المشروع (رفع ملفات أنشأها التطبيق). `listDriveWorkspaceFiles` الداخلي داخل `syncWorkspaceFilesToDrive` يبقى مسموحًا تحت `drive.file` لأنه يخصّ مجلد التطبيق نفسه. البوابة الجديدة تخصّ **الفهرسة الوصفية** وحدها.

**بوابة الخروج:**
```sh
npx vitest run tests/driveScopePolicy.test.ts tests/driveIndexRoute.test.ts tests/googleDriveConnector.test.ts tests/connectorsModal.test.tsx
npm run lint && npm run typecheck
```
الالتزام: `fix(google-drive): fail closed when indexing without metadata scope`

---

### الموجة 2 — `invalid_grant` = إعادة موافقة صريحة (`409`) لا `502` مبهم

**الدليل أن الثغرة قائمة:** السطر 228 في `googleDriveConnector.ts` يرمي `data?.error || token-refresh-${res.status}`؛ لا مسار يميّز `invalid_grant` (رفض المستخدم أو إبطال التوكن أو انتهاء صلاحية رموز Testing بعد 7 أيام).

**التعديل الدقيق:**
1. في `src/lib/googleDriveConnector.ts` صدِّر صنف خطأ صريحًا:
   ```ts
   export class DriveReconsentRequiredError extends Error {
     constructor() { super('drive-reconsent-required'); this.name = 'DriveReconsentRequiredError'; }
   }
   ```
   وفي `refreshGoogleDriveTokenUnobserved` (السطور 211–230) قبل `throw new Error(...)`:
   ```ts
   if (data?.error === 'invalid_grant') throw new DriveReconsentRequiredError();
   ```
   لا تلمس `observeConnectorOperation` — سيبقى يسجّل `refresh-failed` كما هو (`classifyConnectorFailure` يطابق `operation === 'refresh'`)، فلا تتغيّر عدّادات القياس.
2. في `resolveValidDriveAccessToken` (السطور 384–427): اترك `refreshGoogleDriveToken` يرمي؛ لا تحذف صفّ الموصل تلقائيًا هنا (حذف التوكن الأعمى يمحو `drive_folder_id` بلا ضرورة). الحذف يبقى مقصورًا على `disconnect` بفعل المستخدم.
3. في `src/app/api/connectors/google-drive/route.ts`:
   - في `catch` الخاصّ بـ`sync-project` (السطور 377–381)، و`index-drive` (435–439)، و`sync` (520–524)، استبدل الكتلة بـ:
     ```ts
     } catch (error) {
       if (error instanceof DriveReconsentRequiredError) {
         return finish(NextResponse.json(
           { ok: false, error: 'drive-reconsent-required', reconnectUrl: '/api/connectors/google-drive/connect' },
           { status: 409 }
         ));
       }
       return finish(NextResponse.json({ ok: false, error: 'google-drive-sync-failed' }, { status: 502 }));
     }
     ```
     (بنفس النمط لكل فعلٍ برمزه الحالي: `google-drive-index-failed` لـ`index-drive`، و`google-drive-sync-failed` للاثنين الآخرين.)
   - في `GET` عند `?listFiles=1`: إن رمى `resolveValidDriveAccessToken` خطأ إعادة الموافقة فاجعل الاستجابة الحالية ترجع `files: []` مع `requiresReconsent: true` بدل أن تسقط إلى `502 google-drive-status-failed` — مع بقاء مفاتيح الردّ الأخرى كما هي (هذا المسار لا يقفل مفاتيحه اختبار).
   - اختبار انحدار إضافي إن رغبت: رسالة `drive-reconsent-required` عبر **نداء دالة نقية** أو عبر استيراد الصنف — لا تكتب `token: '…'` ولا `refresh_token: '…'` نصًّا حرفيًّا في الاختبار (قاعدة الماسح أعلاه).

**الاختبار الذي يفشل قبل الإصلاح:** في `tests/googleDriveConnector.test.ts` أضف اختبارًا يحاكي: صف موصل صالح بصلاحية منتهية (`access_token_expires_at` في الماضي) + `fetch` إلى `https://oauth2.googleapis.com/token` يعيد `new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })`، ثم `POST … { action: 'index-drive' }` → يتوقع `409` و`error: 'drive-reconsent-required'` (قبل الإصلاح يعطي `502 google-drive-index-failed`). أعد استخدام نمط stub القائم في `driveIndexRoute.test.ts` (`stubDrive`).

**بوابة الخروج:** `npx vitest run tests/googleDriveConnector.test.ts tests/driveIndexRoute.test.ts tests/driveProjectRoute.test.ts` ثم `npm run gate -- --fast`.
الالتزام: `fix(google-drive): surface invalid_grant as 409 reconsent instead of 502`

---

### الموجة 3 — ترقيم صفحات فعلي لقائمة المجلد

**المشكلة:** `listDriveWorkspaceFilesUnobserved` (السطور 569–587) يستدعي مرة واحدة `pageSize=30` بلا `pageToken`؛ ومجلد `celasay` المثبّت يحمل 50+ ملف Markdown فعليًا (مذكور في `docs/KNOWN-LIMITS.md` ملحق 2026-12-20) — فالفهرسة اليوم تُسقط البقية صامتة. و`existingIdsByName` في `driveProjectSync.ts` (السطور 216–233) يطلب `pageSize=1000` مرة واحدة ويرجع خريطة فارغة عند أي فشل (`if (!res.ok) return new Map()` — سلوك صامت مقصود للتحديث لا للإنشاء؛ لا تغيّره).

**التعديل الدقيق:**
1. `src/lib/googleDriveConnector.ts`:
   ```ts
   const DRIVE_LIST_MAX_PAGES = 10; // 10 × 100 = 1000 ملف كسقف صريح
   ```
   في `listDriveWorkspaceFilesUnobserved`:
   - غيّر الاستعلام إلى `fields=nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=100` (Google يقبل حتى 1000، لكن 100 مع ميزانية Vercel أخفّ؛ إن أردت الأقل تغييرًا أبقِ 30 وكرّرها — القرار موثَّق في الكود).
   - حلقات على `pageToken` حتى `DRIVE_LIST_MAX_PAGES` أو غياب `nextPageToken`:
     ```ts
     let pageToken: string | undefined;
     const files: DriveFileSummary[] = [];
     for (let page = 0; page < DRIVE_LIST_MAX_PAGES; page += 1) {
       const url = `${GOOGLE_DRIVE_API}/files?q=…&fields=nextPageToken,files(...)&orderBy=…&pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
       const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), redirect: 'error' });
       if (!res.ok) throw new Error(`drive-list-${res.status}`);
       const data = (await res.json()) as { files?: DriveFileSummary[]; nextPageToken?: string };
       if (Array.isArray(data.files)) files.push(...data.files);
       if (!data.nextPageToken) break;
       pageToken = data.nextPageToken;
     }
     return files;
     ```
   (كل `fetch` جديد يحتفظ بـ`redirect: 'error'` و`AbortSignal.timeout` — يفحصهما `tools/verify_real.py` في `unsafe_fetch` لملفات المسارات فقط، لكن الالتزام بالعقد موحّد.)
2. `src/lib/driveProjectSync.ts`: في `existingIdsByName` غيّر `fields=files(id,name)` إلى `fields=nextPageToken,files(id,name)` وكرّر الحلقة بحد `DRIVE_LIST_MAX_PAGES` مماثل (يمكن استيراد ثابت من `googleDriveConnector` أو تعريف ثابت محلي معلَّق عليه؛ الأفضل مشاركة الثابت عبر تصديره من `googleDriveConnector.ts` لتفادي رقمين يتقادمان).

**الاختبارات:**
- في `tests/driveIndexRoute.test.ts`: اختبار `index-drive follows nextPageToken across pages` — الـstub يعيد الصفحة الأولى `{files:[d1], nextPageToken:'p2'}` عند غياب `pageToken`، والثانية `{files:[d2]}` عند `pageToken=p2`؛ يتوقع `listedCount: 2` و`upserted` يحمل المعرّفين. (قبل التغيير لا تُقرأ الصفحة الثانية → يفشل.)
- في `tests/googleDriveConnector.test.ts` أو `tests/driveProjectSync.test.ts`: اختبار أن `existingIdsByName` يمرّ على صفحتين (عبر `syncProjectFiles` بوجود ملفين على صفحتين وتحقّق أن الـPATCH/الرفع استُخدم في الثاني بدل إنشاء مكرّر).
- تأكيد عدم الانحدار: كل الـstubs القائمة تعيد `{files:[…]}` بلا `nextPageToken` فلا تتغير سلوكياتها.

**بوابة الخروج:** `npx vitest run tests/driveIndexRoute.test.ts tests/driveProjectSync.test.ts tests/googleDriveConnector.test.ts` ثم `npm run gate -- --fast`.
الالتزام: `fix(google-drive): paginate folder listing with explicit page cap`

---

### الموجة 4 — حارس ساكن لسطح النطاق (negative probe دائم)

**ملف جديد:** `tools/driveScopeGuard.mjs` (Node، بلا اعتماديات)
- **النطاق الممسوح (مسارات Connector فقط، وليس الاختبارات):**
  `src/lib/googleDriveConnector.ts` · `src/lib/driveProjectSync.ts` · `src/lib/driveIndex.ts` · `src/lib/driveScopePolicy.ts` · `src/app/api/connectors/google-drive/` (كل `route.ts` تحته).
- **الأنماط المحظورة:** `/alt=media/i` · `/files\.export\b/i` · `/webContentLink\b/` · `/NEXT_PUBLIC_[A-Z0-9_]*DRIVE[A-Z0-9_]*TOKEN/` · `/drive\.readonly\b/` (إضافة هذا الأخير مقصودة: سطر تعليقي واحد في `driveIndex.ts:17` يذكر `drive.readonly` كنصّ تفسيري — فإمّا يُستثنى بالتعليقات (تجريد `//` و`/* */` قبل الفحص) أو يُعاد صياغته «نطاق قراءة المحتوى الكامل»؛ الأنظف: **جرّد التعليقات قبل الفحص** ليبقى الحرس على الكود لا على الشرح).
- **العقد:** يُصدَّر `scanSource(text)` (نقي) و`main()` يعيد `0/1` ويطبع المسار والسطر. الفشل عند أول مخالفة.
- **التسجيل في البوابات:** أضف مدخلًا في `CHECKS` داخل `tools/precommit.mjs`:
  `{ label: 'drive scope guard', cmd: ['node', 'tools/driveScopeGuard.mjs'] }`
  فيعمل تلقائيًا تحت CI (`node tools/precommit.mjs --check`) وعبر `npm run ship` (`[3/4] precommit --check`) بلا خطوة CI جديدة (لا يتأثر `tests/gateCoverage.test.ts` الذي يقارن خطوات CI بخطوات `tools/gate.mjs`). راجع `tests/precommit.test.mjs` — يشترط ألّا يحمل مدخل `CHECKS` مفتاح `watch` (لا تحطه).

**الاختبارات:** `tests/driveScopeGuard.test.ts`
- `scanSource` يعيد مخالفة على نصّ تجريبي فيه `?alt=media` وآخر فيه `files.export` و`webContentLink=` وصيغة `NEXT_PUBLIC_DRIVE_TOKEN`.
- تمرير المصادر الحقيقية في الشجرة يعيد `[]` (الحالي نظيف — تحقّق 2026-12-20).
- استدعاء الأداة عبر `spawnSync(process.execPath, ['tools/driveScopeGuard.mjs'])` يعيد `0`.
- اختبار «يفشل قبل الإصلاح»: إن أضفت النمط المحظور إلى ملف مؤقّت لا يمكن للحارس رؤيته (النطاق ثابت) — بدلًا منه اختبار وحدة `scanSource` هو الفشل-قبل-الإصلاح الصادق (نفس منهج `tests/precommit.test.mjs`).

**بوابة الخروج:** `node tools/driveScopeGuard.mjs && npx vitest run tests/driveScopeGuard.test.ts && node tools/precommit.mjs --check && npm run gate -- --fast`.
الالتزام: `ci(google-drive): add static scope guard against content paths and token leaks`

**بعد الموجات 1–4 — إقفال واحد للتقرير والدليل:**
```sh
node tools/precommit.mjs            # يعيد توليد README/STATE-DOSSIER/nexusMap/nation-map
npm run eval:retrieval              # يحدّث docs/evidence/retrieval-eval-2026-12-16.json
npm run gate                        # 29 خطوة كاملة، آخر خطوة repository consistency
npm run ship -- --msg "fix(google-drive): enforce, explain and guard metadata-only scope"
```
وحدِّث خلية التقرير `docs/VERIFICATION-REPORT-2026-12-12-AR.md` سطر 347 بالعدد الجديد + قيد مؤرَّخ واحد يجمع تصريحات الموجات (مثال الصياغة، بعد حساب العدد الفعلي من `node tools/readinessScore.mjs --json`): «وكان **2189** قبل حزمة نطاق Drive الوصفي في جلسة 2026-12-20: +N تصريحًا — … في `tests/driveIndexRoute.test.ts` و… في `tests/driveScopePolicy.test.ts` و… في `tests/driveScopeGuard.test.ts` و… في `tests/googleDriveConnector.test.ts`».

---

## 5) مصفوفة التحقق النهائية (كيف نعرف أن الموجات 0–4 نجحت)

| الفحص | الأمر | النتيجة المتوقعة | إن فشل |
|---|---|---|---|
| lint بلا تحذير | `npm run lint` | 0 errors / 0 warnings (اختفى تحذير السطر 9) | راجع استيرادات الاختبار |
| الأنواع | `npm run typecheck` | 0 | — |
| وحدة الموجات | `npx vitest run tests/driveScopePolicy.test.ts tests/driveIndexRoute.test.ts tests/googleDriveConnector.test.ts tests/driveProjectRoute.test.ts tests/driveProjectSync.test.ts tests/googleDriveStatus.test.ts tests/connectorsModal.test.tsx tests/driveScopeGuard.test.ts` | كلها خضراء | — |
| البوابات كاملة | `npm run gate` | 29/29 | توقّف عند أول فاشل وأصلحه |
| الحارس الساكن | `node tools/driveScopeGuard.mjs` | «Drive metadata-only guard passed» | احذف النمط المحظور |
| عقود الحالة | `npx vitest run tests/googleDriveStatus.test.ts` | مفاتيح `/status` كما هي | لا تُضف مفتاحًا إلى `/status` |
| الترحيلات | `python3 tools/verify_real.py --static-only --no-write` | أخضر (لا ترحيل جديد) | — |
| الأسرار | `python3 tools/secret_waiver_audit.py` | `124 waivers … ledger is current` | لا تضف قيمًا شبيهة بأسرار؛ أو وثّقها وأضف القيد المؤرَّخ |
| التقرير | `python3 -m unittest tests.test_verification_report_guard` | أخضر بعد تحديث العدّاد | — |
| الاسترجاع | `npm run eval:retrieval:check` | أخضر | شغّل `npm run eval:retrieval` في نفس الشجرة |
| المصنوعات | `node tools/precommit.mjs --check` | `generated artefacts are current` | `node tools/precommit.mjs` ثم راجع الفرق |

**الفحص المضادّ اليدوي (يُسجَّل في وصف PR، بلا كود إنتاج):** بعد نشر ربطٍ بحساب اختبار: `index-drive` يعيد `409 drive-metadata-scope-required` قبل إعادة الموافقة؛ وبعدها `200` مع `indexAvailable` صادق؛ وتجربة طلب `GET https://www.googleapis.com/drive/v3/files/<id>?alt=media` بتوكن النطاق الوصفي تُرفض من Google (`403`) — لا يُضاف هذا الطلب إلى الكود أبدًا (الحارس يمنعه).

---

## 6) الموجة 5 — مؤجَّلة بقرار المالك (لا تُنفَّذ في هذه الحزمة)

| البند | لماذا مؤجَّل | ما يتطلبه بالضبط |
|---|---|---|
| مزامنة تفاضلية `changes.list` + `startPageToken`/`newStartPageToken` + `410 Gone` → إعادة تعيين + حدّ صفحات/زمن | يحتاج مكانًا دائمًا للمؤشر: عمود جديد (أو جدول) في `user_connectors` | ترحيل جديد `supabase/migrations/YYYYMMDDHHMMSS_drive_changes_cursor.sql` **+** إضافة اسمه إلى `pending_repo_migrations` في `tools/evidence/real-verification-2026-12-06.json` **+** تحديث نسبة الترحيلات في `docs/VERIFICATION-REPORT-2026-12-12-AR.md` بـ`16/21` وقيد مؤرَّخ (يفرضه `tests/test_verification_report_guard.py:101-113`) **+** تطبيقه على Supabase بإذن المالك |
| تخزين `sub` (معرّف Google الثابت) بجانب البريد وحرس تغيير الحساب عليه | يحتاج عمودًا (نفس مسار الترحيل أعلاه)؛ اليوم المقارنة بالبريد fail-closed ومقبولة | عمود `google_sub` + تحديث `fetchGoogleUserEmail` لقراءة `id` من `https://www.googleapis.com/oauth2/v2/userinfo` + تحديث `callback/route.ts:83-85` |
| قفل تزامن `409 SYNC_IN_PROGRESS` | لا معنى له قبل وجود مزامنة تفاضلية قابلة للتشغيل المتزامن | عمود `sync_lock_until` + تحديث شرطي في Supabase REST |
| تدوير مفاتيح بمخطط `v1:/v2:` من الصفحة | المستودع يملك تدويرًا قائمًا ومُختبَرًا (`TOKEN_ENCRYPTION_KEY` + `TOKEN_ENCRYPTION_KEY_PREVIOUS` + `rotateConnectorRecordSnapshot` CAS) | **مرفوض** — لا يُستبدل نظام قائم بحارس (اختبار `tests/cryptoInventoryAndRotation.test.ts`) |
| تحقق Google (OAuth verification) للنطاق المُقيَّد `drive.metadata.readonly` | إجراء لوحة Google Cloud بيد المالك، خارج المستودع | تحديث شاشة الموافقة في Google Cloud لتطابق `GOOGLE_DRIVE_OAUTH_SCOPES` حرفيًا، ثم تقديم التحقق إن أُتيح مستخدمون خارج Test users؛ يبقى `prompt=consent` و`include_granted_scopes=true` كما هما |
| توسيع إلى `drive.readonly` (محتوى الملفات) | قرار مالك منفصل صريحًا في `docs/OWNERSHIP-AND-COMMERCIAL-USE-AR.md:36-45` | لا يُتخذ هنا؛ يتطلب تحديث الإقرار وموافقة المستخدم على نطاق أوسع |
| قفل `409` لباقي أفعال `sync`/`sync-project` على النطاق الوصفي | سلوكها المشروع بـ`drive.file` وحده | لا تغيير |

**الحدّ المعلن للموجات 0–4:** لا تُغيّر ما يخزّنه المستخدم من ملفات في Drive، ولا ترفع طلبًا واحدًا جديدًا إلى Google (كلها حرس ورفض وترقيم للطلب القائم)، ولا تحتاج نشرًا من هذه الجلسة — النشر والدمج عبر `main` قرار مالك (`AGENT_CONSTITUTION` Art. 7.1). الإنتاج الحيّ `486ba5a` يبقى كما هو حتى الدمج والطلب التالي.

---

## 7) ما يجب على المالك فعله (خارج المستودع)

1. **شاشة موافقة Google Cloud:** تأكيد أن النطاقات المُعلنة تحوي `drive.file` و`drive.metadata.readonly` و`userinfo.email` — وإلا رفض Google طلب الربط بـ`invalid_scope` (يفشل الربط كله في `callback` بـ`connector_error=google_drive_connect_failed`).
2. **`redirect_uri`:** `https://celasay.vercel.app/api/connectors/google-drive/callback` حرفيًا (كما يبنيه `connect/route.ts` من `req.nextUrl.origin`).
3. **إعادة موافقة واحدة** لحساب Drive المربوط (زر «إعادة ربط» / `GET /api/connectors/google-drive/connect`) بعد نشر الموجات — لأن الرمز القائم لا يكتسب النطاق الوصفي تلقائيًا.
4. **قرار الدمج:** `arena/8ce2f36d-celasay` → `main` والموافقة على PR (الدمج ليس من صلاحية الوكيل).
5. **إن أرادت الموجة 5:** تطبيق ترحيل المؤشر على Supabase بعد مراجعة الاسم، والموافقة على تعديل نسبة الترحيلات في التقرير.

---

## 8) سجل القرارات (للرجوع)

- **لماذا لا مسار API جديد؟** كل الأفعال تُضاف داخل `/api/connectors/google-drive` القائم؛ مسار جديد يزيد عدّ المسارات (41 → 42) ويكسر `tests/test_verification_report_guard.py` وتقرير التحقق، بلا قيمة.
- **لماذا لا `zod`؟** غير مُثبَّت؛ حارس البيئة الحالي ثنائي الاتجاه يكفي، وإضافة اعتماد تغيير مالكي.
- **لماذا لا نحذف صفّ الموصل عند `invalid_grant`؟** الحذف يمحو `drive_folder_id` المخبّأ ويجبر إنشاء/بحث مجلد من جديد؛ الإعلان الصريح `409` مع `reconnectUrl` يكفي ويحفظ البيانات.
- **لماذا `reconnectUrl` نفسه `/api/connectors/google-drive/connect`؟** هو المسار الذي يبني نطاق `GOOGLE_DRIVE_OAUTH_SCOPES` كاملًا ويتطلب `prompt=consent` — نفس نمط `google-workspace` القائم.
- **لماذا لا نعدّل `/status`؟** عقده موحّد مع موصلات dropbox/github/linear/notion ومقفل باختبار (`tests/googleDriveStatus.test.ts:187-195`). الإشارة الجديدة تُقرأ من `GET /api/connectors/google-drive` القائم ومن حقل `scope` الموجود أصلًا.
