# قائمة تحقق تنفيذ الموجة 0 والتراجع عنها — صدق نطاق Drive

- **التاريخ:** 2026-12-20 (UTC)
- **الفرع:** `arena/8ce2f36d-celasay` · **نقطة الانطلاق:** `7fc69fe` (يتضمّن [`docs/GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md`](GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md))
- **المرجع:** الموجة 0 في الخطة (§4 الموجة 0).
- **الطبيعة:** تعديل نصوص + سطر اختبار واحد. **بلا تغيير سلوك الإنتاج، بلا ترحيل، بلا اعتماد جديد، بلا مسار API جديد، بلا `process.env` جديد.**

> **قيد فرع الجلسة:** الجلسة تعمل على `arena/8ce2f36d-celasay` فقط ولا يجوز إنشاء فروع أخرى. لذلك كل موجة = **التزام (ship) مستقل** على هذا الفرع، وليست PR مستقلًا — قرار فصلها أو دمجها بعد #264 للمالك. إن أراد المالك PR مستقلًا لكل موجة فالوسيلة المتاحة: دمج #264 أولًا ثم طلب موجة تالية على PR جديد من هذا الفرع (أو فتح فرع بيد المالك).

---

## 0) قبل أن تبدأ — شروط مسبقة (كلها قابلة للتحقق بأمر)

```sh
git status --porcelain          # يجب أن يكون فارغًا
git rev-parse --abbrev-ref HEAD # arena/8ce2f36d-celasay
git rev-parse HEAD              # 7fc69fe (أو أحدث على نفس الفرع)
```

| الشرط | الفحص | النتيجة المتوقعة |
|---|---|---|
| الشجرة نظيفة | `git status --porcelain` | فارغ |
| لا توجد بوابات حمراء أصلًا | `npm run gate -- --fast` | `gate: 4/4 steps passed` |
| تحذير lint الوحيد هو المستهدف | `npx eslint tests/googleDriveConnector.test.ts` | تحذير واحد `GOOGLE_DRIVE_METADATA_SCOPE is defined but never used` |
| النصوص المتقادمة موجودة فعلًا | `grep -n "scope only" src/data/arenaData.ts` و`grep -n "ONLY .drive.file." .env.example` و`grep -n "غير حساسة" docs/google-drive-oauth-setup.md` | ثلاثة مطابقات (سطر لكل ملف) |

إن اختلف أي شرط عمّا فوق: **توقّف** وأعد قراءة الخطة §3 (الفجوات) — قد تكون الشجرة تغيّرت.

---

## 1) التعديلات الخمسة الأساسية + اختياريان — قبل/بعد حرفيًا

### 1.1 `tests/googleDriveConnector.test.ts` (السطور 9 و68–82)

**قبل:** الاستيراد سطر 9 `GOOGLE_DRIVE_METADATA_SCOPE,` غير مستخدم (واختبار السطر 68 عنوانه «requesting only drive.file»).

**بعد — التغيير الحرفي:**
```diff
-  it('builds OAuth URL requesting only drive.file incremental scope + PKCE S256', () => {
+  it('builds OAuth URL requesting drive.file + metadata.readonly incremental scope + PKCE S256', () => {
     ...
     const scope = authUrl.searchParams.get('scope') || '';
     expect(scope).toContain(GOOGLE_DRIVE_SCOPE);
+    expect(scope.split(' ')).toContain(GOOGLE_DRIVE_METADATA_SCOPE);
     expect(scope.split(' ')).not.toContain('https://www.googleapis.com/auth/drive');
```
- سطر واحد مضاف + عنوان معدَّل. **عدد `it(` يبقى 12** (لا يتحرك عدّاد التقرير 2189).
- الاستيراد في السطر 9 يُستخدم الآن → التحذير الوحيد يختفي.
- الفحص المضاف يثبّت أن النطاق الوصفي **داخل** طلب OAuth الافتراضي (`GOOGLE_DRIVE_OAUTH_SCOPES`، سطر 38)، بينما السطر التالي يبقي نفي `/auth/drive` الكامل.

### 1.2 `.env.example` (السطر 153) — ⛔ محجوب بـ`auto_ship.py` (اكتُشف عند التنفيذ 2026-12-20)

**النص المطلوب يبقى كما يلي (تحضيرًا لليوم الذي يُسمح فيه بالملف):**

**قبل:**
```
# The first Drive connection requests ONLY `drive.file` + account email.
```
**بعد (استبدل السطر وأضف سطرين تحته):**
```
# The first Drive connection requests `drive.file` + `drive.metadata.readonly`
# (metadata only: names/types/links — never file content) + account email.
# Existing connections need one re-consent to pick the metadata scope up.
# `drive.metadata.readonly` is a Restricted scope: Google OAuth verification is
# required before non-test users can grant it.
```
- تحقّق ألّا يكسر `tests/repoConsistency.test.ts` («.env.example completeness») — الملف يبقى يحتوي `GOOGLE_CLIENT_ID=` و`GOOGLE_CLIENT_SECRET=` كما هما؛ لا مفاتيح جديدة.
- تحقّق ألّا يتأثر `env_keys` في `tools/nation_builder.py` — الأسماء المعرَّفة بـ`NAME=` لم تتغير (كلها تعليقات).

**⛔ الحاجز المقيس (محاولة ship فعلية في 2026-12-20):**
`npm run ship` أخفق عند البوابة 1:
```
AUTO_SHIP_ABORTED: Zero-Leak scanner blocked the ship:
  - .env.example: environment file is not shippable
```
- السبب: `tools/auto_ship.py` `scan_files()` يرفض **أي** ملف اسمه يبدأ بـ`.env` (السطر ~190: `if rel.name.startswith(".env"): findings.append(... "environment file is not shippable")`), بلا استثناء لـ`.env.example` وبلا waiver (`tools/secret-waivers.tsv` لا يغطي هذا الفحص — البند يُضاف قبل قراءة المحتوى).
- القاعدة مثبّتة باختبار: `tests/test_auto_ship.py::test_environment_file_is_blocked_by_name` — ليست عَرَضًا يمكن تجاوزه بـ`--no-verify` أو بتعديل السطر.
- **الالتزام الصادق:** لا تُعدّل `.env.example` ضمن شحن `npm run ship`؛ ولا تحاول تجاوز الماسح. الخيارات المطروحة على المالك: (أ) إبقاء التعليق كما هو (السلوك الفعلي لم يتغير — النطاقان كانا مطلوبَين قبل الموجة 0 في `googleDriveConnector.ts:38`) وترك الادعاء القديم موسومًا في الخطة §3؛ أو (ب) قرار مالك صريح بتوسيع استثناء الماسح لملف القالب `.env.example` **بشقّ مستقل** يعدّل `tools/auto_ship.py` + اختباره + `tools/secret-waivers.tsv` إن لزم — ليس ضمن موجة نصوص.
- **أثر ذلك على قبول الموجة 0:** كل التعديلات الأخرى (1.1، 1.3–1.7) تُشحن وتُختبر بلا حاجز. فحص §4 للادعاءات المتقادمة يبقى **مستثنيًا `.env.example:153`** حتى يُحسم الخيار (أ)/(ب).

### 1.3 `README.md` (السطر 138 — خلية التفاصيل فقط)

**قبل (الجزء المُعدَّل):** `… — نطاق drive.file (ملفات التطبيق فقط) + userinfo.email؛ الرموز تُخزَّن مشفَّرة …`

**بعد (استبدل عبارة النطاق داخل الخلية):**
`— نطاق drive.file (ملفات التطبيق فقط) + drive.metadata.readonly (بيانات وصفية فقط — أسماء/أنواع/روابط بلا محتوى) + userinfo.email، والروابط القائمة تحتاج إعادة موافقة واحدة لالتقاط النطاق الوصفي؛ الرموز تُخزَّن مشفَّرة …`

- **لا تلمس أي رقم** في README ولا وسوم `<!-- capabilities -->` ولا `<!-- readiness -->` (مولَّدة).
- الجدول الذي عدّلته أنت ليس الجدول المولَّد (`capabilities:begin` عند السطر 72)؛ هذا صفّ مكتوب بيد داخل «ما هو حقيقي وما هو توضيحي».

### 1.4 `docs/google-drive-oauth-setup.md` (السطور 23–31)

**قبل:** مرجع `googleDriveConnector.ts:13-14` (أرقام قديمة)، جدول بنطاقين، وعبارة «الـ scopes المستخدمة غير حساسة — لا حاجة لمراجعة Google».

**بعد:**
1. بدّل `googleDriveConnector.ts:13-14` بـ`googleDriveConnector.ts:27-38`.
2. أضف صفًّا ثالثًا في جدول §2:
   ```
   | `https://www.googleapis.com/auth/drive.metadata.readonly` | بيانات وصفية فقط (أسماء/أنواع/روابط) لمجلد العمل — **نطاق مقيَّد (Restricted)** بحسب جدول Google؛ بلا محتوى أي ملف |
   ```
3. استبدل العبارة الخاطئة بين القوسين بـ:
   `drive.file نطاق غير حسّاس، أما drive.metadata.readonly فنطاق **مقيَّد (Restricted)** ويتطلب OAuth verification من Google قبل أن يمنحه مستخدم خارج قائمة Test users.`
4. أضف بعدها سطرًا: `الروابط القائمة قبل التوسيع لا تكتسب النطاق الوصفي تلقائيًا — يلزم ربط/إعادة موافقة واحدة (`GET /api/connectors/google-drive/connect`).`
- **تحذير 7 أيام في وضع Testing يبقى كما هو** (صحيح).
- عنوان المستند سطر 3 صحيح أصلًا (`drive.file` + `drive.metadata.readonly`) فلا تُعدّله.

### 1.5 `src/data/arenaData.ts` (السطور 86–87)

**قبل:**
```ts
description: 'Incremental-consent Google Drive integration (`drive.file` scope only) for workspace file sync.',
descriptionAr: 'تكامل Google Drive بالموافقة التدريجية (صلاحية `drive.file` فقط) لمزامنة ملفات مساحة العمل.',
```
**بعد:**
```ts
description: 'Incremental-consent Google Drive integration (`drive.file` + `drive.metadata.readonly` metadata only) for workspace file sync.',
descriptionAr: 'تكامل Google Drive بالموافقة التدريجية (صلاحية `drive.file` + وصفية `drive.metadata.readonly` فقط) لمزامنة ملفات مساحة العمل.',
```
- راجع `tests/branding.test.ts` (يمرّر نصوص الوصف ضد `/arena/i`) — لا كلمة `arena` في البديل.
- سطر 93 `liveResourceLabel` صحيح أصلًا؛ لا تلمسه.

### 1.6 (لا شيء في `ConnectorsModal.tsx` ضمن الموجة 0)

وسم «متصل (صلاحية drive.file فقط)» في `ConnectorsModal.tsx:890–894` **لا يُصلَح هنا بالنصّ وحده** لأنه يفترض أن الواجهة تعرف النطاق. إصلاحه الصادق في الموجة 1 (حقل `requiresReconsent` من المسار القائم). في الموجة 0 نتركه — وإن أردت إزالة الادعاء الآن فاستبدل العبارة الثابتة بـ«Google Drive — متصل (drive.file + metadata.readonly)» في الموضعين:

```diff
- ? 'Google Drive — متصل (صلاحية drive.file فقط)'
- : 'Google Drive — Connected (drive.file scope only)'
+ ? 'Google Drive — متصل (drive.file + metadata.readonly)'
+ : 'Google Drive — Connected (drive.file + metadata.readonly)'
```
(اختياري في هذه الموجة؛ لا اختبار يثبّت هذه العبارة — تحقّق: `grep -rn "صلاحية drive.file\|scope only" tests/` = لا نتائج.)

### 1.7 `docs/google-workspace-oauth-setup.md` (السطران 9 و33) — أُضيف بعد إعادة الجرد

هذا الملف لم يكن في قائمة الخطة §3 البند 5، لكنه يحمل الادعاء نفسه بصيغة إنجليزية:

**قبل (سطر 9):** `- Drive: \`drive.file\` — only files created/opened through the app.`

**بعد:**
```diff
- - Drive: `drive.file` — only files created/opened through the app.
+ - Drive: `drive.file` (files created/opened through the app) + `drive.metadata.readonly`
+   (metadata only: names/types/links — never file content). The metadata scope is **Restricted**.
```

**قبل (سطر 33):** `5. Complete Google verification for the restricted Gmail scopes before moving beyond test users.`

**بعد:**
```diff
- 5. Complete Google verification for the restricted Gmail scopes before moving beyond test users.
+ 5. Complete Google verification for the restricted scopes — the Gmail scopes and
+    `drive.metadata.readonly` — before moving beyond test users.
```
- **لماذا يلزم:** طلب Drive الافتراضي (`googleDriveConnector.ts:38`) يتضمّن `drive.metadata.readonly`، فجملة «restricted Gmail scopes» وحدها تجعل القارئ يظنّ أن Drive غير مقيَّد.
- لا اختبار يقرأ هذا الملف؛ لا عدّادات تتغيّر.

---

## 2) التنفيذ خطوة بخطوة (مع المخرجات المتوقعة)

```sh
# 1) عدّل الملفات القابلة للشحن أعلاه: 1.1، 1.3، 1.4، 1.5 (+ الاختياريان 1.6 و1.7).
#    لا تلمس 1.2 (.env.example) — محجوب بـauto_ship.py، انظر §1.2.
# 2) تحقّق موضعيًا قبل أي شيء:
npm run lint                         # 0 errors, 0 warnings (اختفى التحذير الوحيد)
npm run typecheck                    # 0
npx vitest run tests/googleDriveConnector.test.ts tests/arenaData.test.ts tests/branding.test.ts tests/connectorsModal.test.tsx
                                     # كلها خضراء؛ لا اختبارات جديدة → لا تغيير في العدّ 2189

# 3) المولَّدات: تعديلات النصوص تغيّر تعداد الأسطر → أعد التوليد
node tools/precommit.mjs             # يعيد كتابة README (المولَّد) + STATE-DOSSIER + nexusMap + nation-map
                                     # (تعديلاتك اليدوية في README ليست داخل الوسمين المولَّدين فلا تُمحى)

# 4) بصمة corpus: أي تعديل نصّي متتبَّع يغيّرها — شغّل داخل نفس الشجرة
npm run eval:retrieval               # 798 ملفًا (الموجة 0 لا تضيف ملفًا متتبَّعًا؛ لو أضفت فارفع العدد بحسب الناتج)، 29/30، بصمة جديدة في docs/evidence/retrieval-eval-2026-12-16.json

# 5) البوابات السريعة ثم الكاملة
npm run gate -- --fast               # 4/4
npm run gate                         # 29/29

# 6) الشحن المُلزم
npm run ship -- --msg "docs(google-drive): align scope claims with drive.metadata.readonly"
```

**رسالة الالتزام:** `docs(google-drive): align scope claims with drive.metadata.readonly` (تطابق نمط Conventional Commits المطلوب؛ `deps(...)` مرفوضة).

---

## 3) خريطة الفشل ← الإصلاح

| الفشل | السبب المحتمل | الإصلاح |
|---|---|---|
| `tests/retrievalEval.test.ts` يفشل «matches the frozen local hit@12 report» | شُغِّل قبل `npm run eval:retrieval` أو بعد تعديل لاحق بدونه | أعد تشغيل `npm run eval:retrieval` ثم `npm run gate: -- --fast` |
| `tests/repoConsistency.test.ts` يفشل في عدّ المستندات/الأسطر في README | عدّلت `README.md` يدويًا خارج الوسمين المولَّدين بعد التوليد | شغّل `node tools/precommit.mjs` ثم راجع الفرق؛ لا تعدّل كتلة `readiness` يدويًا |
| `eslint` ما زال يشتكي من السطر 9 | نسيت سطر `expect(scope.split(' ')).toContain(GOOGLE_DRIVE_METADATA_SCOPE);` | أضفه |
| `tests/branding.test.ts` يفشل على كلمة `arena` | استخدمت «أرينا»/`arena` في نصّ عدّلته | استبدلها بـ`Celasay` |
| `secret_waiver_audit.py` يرفض قيمة غير موثّقة | أدخلت في نصّ ما يشبه `key = 'literal'` | لا تضف قيمًا في نصوص الموجة 0 أصلًا؛ راجع `git diff` |
| `precommit --check` يفشل في CI بعد الدفع | شُحن قبل `node tools/precommit.mjs` | عدّل ثم أعد الشحن (لا تدفع بعد فشل) |
| فشل `verify (24)` فقط | فرق Node عن الصندوق (v22.22.3 مقابل 24/26) | أعد إنتاج الفشل: شغّل الأمر المذكور في job — إن كان خاصًّا بالبصمة فأعد التوليد |

---

## 4) قائمة تحقق القبول (تُملأ ✓ قبل الشحن)

- [ ] `npm run lint` — 0 error / 0 warning (اختفت التحذير الوحيد).
- [ ] `npm run typecheck` — 0.
- [ ] اختبار `builds OAuth URL requesting drive.file + metadata.readonly incremental scope + PKCE S256` يمرّ، والسطر `not.toContain('.../auth/drive')` ما زال موجودًا.
- [ ] لم يُضَف أي `it(` جديد (العدّ 2189 كما هو في `node tools/readinessScore.mjs --json`).
- [ ] `docs/VERIFICATION-REPORT-2026-12-12-AR.md` لم يُمسّ (لا تغيير في العدّ).
- [ ] `docs/evidence/retrieval-eval-2026-12-16.json` تحرّك **مرة واحدة فقط** بعد آخر تعديل نصّي، و`npm run eval:retrieval:check` أخضر.
- [ ] `node tools/precommit.mjs --check` يطبع «generated artefacts are current».
- [ ] `npm run gate` 29/29، ثم `SHIP_RECEIPT` من `npm run ship` بحالة `pushed`.
- [ ] CI على الالتزام الجديد: `verify (24)` و`verify (26)` و`e2e` و`Architecture evidence attestation` خضراء.
- [ ] `docs/GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md` §3 البند 5 (النصوص المتقادمة) لم يعد يصيب في الملفات القابلة للشحن — `grep -rn "غير حساسة — لا حاجة\|scope only\|only files created/opened" README.md docs/google-drive-oauth-setup.md docs/google-workspace-oauth-setup.md src/data/arenaData.ts src/components/ConnectorsModal.tsx` = لا نتائج. (`.env.example:153` **مستثنى** لأن تعديله محجوب بـ`auto_ship.py` — انظر §1.2؛ التطابق الوحيد المتبقي هناك هو `drive.file` ONLY حتى يُحسم الخيار (أ)/(ب).)

---

## 5) التراجع (Rollback)

### 5.1 قبل الدفع (الأشيع — أرخص)

```sh
# تراجع كامل عن التعديلات غير الملتزمة:
git checkout -- README.md .env.example docs/google-drive-oauth-setup.md src/data/arenaData.ts \
                docs/STATE-DOSSIER-AR.md docs/assets/nation-map.svg src/data/nexusMap.json \
                docs/evidence/retrieval-eval-2026-12-16.json tests/googleDriveConnector.test.ts
```
أو إن دُفعت قبل التأكد: لا `force-push` أبدًا (محظور). استخدم `revert`:

### 5.2 بعد الدفع (على الفرع — التزام تراجعي جديد ثم ship)

```sh
git revert --no-edit <wave0_sha>          # على الفرع الحالي فقط
npm run eval:retrieval                    # يعيد التوليد داخل الشجرة المعادة (لا تحرّر البصمة يدويًا)
node tools/precommit.mjs                  # المولَّدات تطابق النصوص المعادة
npm run ship -- --msg "revert: docs(google-drive) scope claims alignment"
```
**ملاحظة صدق (مقيسة):** البصمة `corpus.sha256` تُحسب على ملفات `git ls-files` النصّية **بعد استثناء** `docs/evidence/` و`tests/retrievalEval.test.ts` و`evals/` و`.env*` (انظر `tests/retrievalEval.test.ts` `EXCLUDED_EXACT_PATHS`/`EXCLUDED_PREFIXES`/`shouldIncludePath`). لذلك ملف التقرير نفسه **ليس** داخل البصمة، وبعد `git revert` تعود الشجرة النصّية مطابقةً لما قبل الموجة بايتًا → إعادة التوليد تُخرج **نفس البصمة القديمة** (`git diff` على ملف التقرير = فارغ). إن ظهر فرق بعد revert فمعناه أن شيئًا آخر في الشجرة تغيّر: **حقّق ولا تكتب بصمة قديمة بيدك** — البوابة `tests/retrievalEval.test.ts` تتحقق من أن الملف الملتزم يطابق إعادة الحساب الحالية.

### 5.3 بعد الدمج على `main` (بيد المالك فقط)

الوكيل لا يدمج ولا يعمل على `main` (AGENT_CONSTITUTION §7.1). إن ظهر أثر بعد الدمج:

1. **بلا أثر إنتاجي متوقّع:** الموجة 0 نصوص واختبار؛ لا سلوك يتغيّر. الأثر الوحيد المحتمل: نصّ في README أو مسار الإعداد.
2. **إن لزم التراجع بعد الدمج:** المالك يفتح PR بـ`git revert <merge_sha>` أو يعيد النصّ المطلوب؛ لا يُعاد لأي حقل إنتاج (Vercel/Google Cloud) لأن الموجة 0 لا تلمس إعدادًا.
3. **إعادة الموافقة ليست جزءًا من الموجة 0:** إعادة ربط الحساب خطوة نشر لاحقة (§7 من الخطة) — إن لم تُنفَّذ بعد التراجع فلا يحتاج المستخدم أي إجراء لأن طلب OAuth كما هو (النطاقان كانا مضافين قبل الموجة 0 في `googleDriveConnector.ts:38`).

---

## 6) ماذا بعد الموجة 0

- الموجة 1 في الخطة (`docs/GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md` §4 الموجة 1): `src/lib/driveScopePolicy.ts` + `409 drive-metadata-scope-required` + `requiresReconsent` في `GET` + إصلاح وسم `ConnectorsModal` مع اختبارات جديدة. **هناك** يُحدَّث التقرير المؤرَّخ (2189 → الجديد) بقيد مؤرَّخ واحد، وتُحدَّث `docs/GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md` إن تغيّرت أرقام.
- البنود الخارجية (#259 / #249 / #244 / #243 / #232) لا يدخل أيٌّ منها في هذه الموجة ولا في قرار دمج #264: تُراجَع منفصلة بترتيب المالك، و#264 هو أول من يُدمج (لأنه يحمل إصلاح CI الخاص بـ#263).
