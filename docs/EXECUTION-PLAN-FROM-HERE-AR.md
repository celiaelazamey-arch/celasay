# خطة تنفيذية موحّدة: تطوير وتحسين Celasay من هذه البيئة «بلا أخطاء»

- **التاريخ:** 2026-12-16 (UTC)
- **الفرع:** `arena/0e567545-celasay` · **الأساس:** `69945477018b1eca850c79bcdabc81cb8297e4e5`
- **المستودع:** `celiaelazamey-arch/celasay` (خاصّ · All Rights Reserved)
- **الغرض:** خطة واحدة تُشغَّل **من هنا** — من هذه النسخة/هذه البيئة — لتطوير النظام وتحسينه على موجات صغيرة قابلة للإيقاف، مع معالجة أمر `gh repo clone public-apis/public-apis` الذي ورد في الطلب.
- **المرجع الحاكم:** [`AGENTS.md`](../AGENTS.md) · [`docs/SAFE-COMPLETION-PLAN-AR.md`](SAFE-COMPLETION-PLAN-AR.md) · [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md) · [`docs/EXECUTION-PLAN.md`](EXECUTION-PLAN.md).

> **صدق أولًا:** لا توجد طريقة هندسية تضمن «صفر خطأ إلى الأبد». التعريف التنفيذي المعتمد هنا (من `SAFE-COMPLETION-PLAN-AR.md` §2): **صفر بوابة فاشلة · صفر خطأ معروف مؤجَّل بلا حدّ مكتوب · صفر تغيير هدّام بلا رجوع · صفر ادعاء بلا دليل · صفر تغيير إنتاج بلا إذن صريح**. كل موجة تنتهي بأمر يعيد إنتاج نتيجتها، لا بجملة «تمّ».

---

## 0) الخريطة في جدول واحد

| الموجة | الهدف | من ينفّذها | بوابة الخروج | الحالة اليوم |
|---|---|---|---|---|
| **0** | تهيئة البيئة، استنساخ آمن، خط أساس مقاس | الوكيل هنا | `git status` نظيف + بوابات خضراء | ✅ **منفَّذة في هذه الجلسة** (§1، §4.0) |
| **1** | تجميد الأساس: SHA، عدّادات، أدلة، سجلّ قرار | الوكيل هنا | `npm run gate` كامل + `artefacts:check` | 🟨 البوابة الكاملة خضراء بالفعل؛ يبقى تقرير الأساس |
| **2** | سدّ الفجوات **المقيسة** (7 بنود مرتّبة) | الوكيل + المالك لبعضها | لكل بند: اختبار + حدّ مكتوب + دليل | ⬜ |
| **3** | مرجع `public-apis/public-apis` + تدقيق Skills المرفقة قانونيًا | الوكيل | سجلّ 11 مصدرًا + THIRD_PARTY_NOTICES + بوابة ترخيص | ✅ **سُجّل المصدر فقط**؛ لا Skill مثبّت ولا كتالوج منتج (§4.3، §4.3-أ) |
| **4** | الانضباط: بوابات كاملة، شحن، PR، CI على Node 24/26 | الوكيل | `SHIP_RECEIPT` + CI أخضر | ⬜ |
| **5** | Canary إنتاجي ومراقبة ورجوع | **بإذن المالك فقط** | `--require-sha` + نافذة مراقبة | 🔒 محجوبة بقرار |

**قاعدة الترتيب:** لا موجة تبدأ قبل خروج سابقتها؛ لا بند يُغلق بـ«عمل جزئي»؛ كل بند = PR مستقل على **الفرع الحالي فقط**.

---

## 0-أ) الترتيب بالقيمة الفعلية قبل 31 ديسمبر 2026 — **المرجع المُحدَّث**

> أُضيف هذا القسم يوم 2026-12-16 استجابةً لطلب «بالترتيب لما يفيد نظامي 2026». **يُقدَّم على ترتيب §4.2.** لم يبقَ من السنة إلا 15 يومًا، فوحدة الترتيب ليست «أكبر ميزة» بل **أعلى أثر مُثبَت يُمكن إغلاقه من هذه البيئة بلا مالك ولا إنتاج ولا حصّة**.

**معيار الفرز (من [`CONSTRUCTIVE-CRITIQUE-PROTOCOL.md`](CONSTRUCTIVE-CRITIQUE-PROTOCOL.md) §2):** حرج → هيكلي → تحسيني، مضروبًا في (يُغلق فجوة موثّقة × قابلية الإنجاز قبل 31/12 × صفر تغيير هدّام)، مع خصم كل بند يحتاج مفتاحًا أو نشرًا أو فرعًا آخر. «صدق الادعاء الموجَّه للخارج» يُقدَّم على «ميزة جديدة» عند التعارض (قاعدة الحسم بالأثر).

| # | البند (مصدر الفجوة) | الأثر على 2026 | لماذا هذا الترتيب | الحالة |
|---|---|---|---|---|
| **1** | **م٢** — أرقام اختبارات متقادمة في 5 وثائق حيّة ([`RABBANI-LAWS-CRITIQUE-AR.md`](RABBANI-LAWS-CRITIQUE-AR.md) §4) | حرج على الصدق: أمر يُنسخ في حزمة المشتري كان يتوقّع 1594/1594 بينما الشجرة 2862؛ تشغيل صحيح يبدو فاشلًا | أعلى أثر ÷ أقل تكلفة؛ صفر اعتماد على المالك/الإنتاج | ✅ **أُغلق 2026-12-16**: [`tests/liveDocNumbers.test.ts`](../tests/liveDocNumbers.test.ts) فشل قبل الإصلاح (4 حالات) ثم أخضر |
| **2** | **م٨** — «البوابة التي لا تستطيع أن تفشل» سرد بلا قائمة فحص | يحمي كل بوابة قادمة، ومنها حارس البند 1 نفسه | يُحوّل درسًا مكتوبًا إلى قاعدة ملزمة، بلا كود | ✅ **أُغلق**: 5 بنود في البروتوكول + اختبار في `tests/claimHonesty.test.ts` |
| **3** | **م٧** — لا فهرس حالة، وتكلفة إضافة مستند غير موثّقة | يخفض زمن دخول قارئ/مساهم إلى دقيقة، ويمنع انحراف المصنوعات | توثيق فقط؛ يُغلق فجوة مقيسة في النقد نفسه | ✅ **أُغلق**: [`docs/STATUS-INDEX.md`](STATUS-INDEX.md) + قسم في `CONTRIBUTING.md` |
| **4** | تقرير الأساس الحتمي (الموجة 1) | يجعل كل ادعاء لاحق قابلًا لإعادة الإنتاج بـ`--check` | بعد إغلاق الصدق، قبل أي ميزة | ✅ **أُغلق 2026-12-16**: [`plan-baseline-2026-12-16.json`](evidence/plan-baseline-2026-12-16.json) · SHA `ddeb4ae` · 29/29 |
| **5** | **G2** — قياس الاسترجاع المعجمي بـ30 سؤالًا معياريًا (`KNOWN-LIMITS §4`) | يختبر تحسينًا محليًا بلا مفاتيح أو بيانات مستخدم | ✅ أُنجزت المرحلة المحلية: 29/30 hit@12، وإخفاق واحد؛ median 185–187 ms وp95 206–210 ms (تشغيلان) | ✅ بوابة المرحلة الأولى متحققة (<3 إخفاقات، median/p95 ≤300 ms). عُرضت النتائج؛ Full Gate ينتظر موافقة منفصلة؛ لا خدمة أو تفعيل؛ [التقرير](evidence/retrieval-eval-2026-12-16.json) |
| **6** | **PR #232** — تقدير كلفة قبل التشغيل + سقف لكل مهمة + دفتر إنفاق | أعلى قيمة ميزة جاهزة: CI أخضر على Node 24/26 وe2e وCodeQL | **محجوب**: `mergeable: CONFLICTING`، على فرع `arena/a284c7b8-celasay` (لا تبديل فروع في هذه الجلسة)، والدمج رهن موافقة المالك | 🔒 قرار مالك + حل تعارضات على فرعه |
| **7** | تسجيل `public-apis/public-apis` (MIT) + تدقيق Skills الثمانية في سجلّ المصادر | يُوثّق لقطة `public-apis` السابقة ويصحّح تراخيص الأدوات قبل أي قرار | صفر كود منقول؛ `CLI-Anything` Apache و`easy-vibe` بلا ترخيص | ✅ السجلّ والإشعارات مكتملة؛ التثبيت/التكامل محجوبان بقرار مالك (§4.3، §4.3-أ) |
| **8** | **م٤** — استكمال 100 حالة لـ`planVerifierShadow` | يمنع تفعيل إنفاذ بلا بيّنة | يحتاج 100 خطة ممثّلة ومراجعة مستقلة = عمل بشري | 🔒 2027 |
| **9** | **G1 / G3 / G5 / G6 / G7** | e2e console، إثبات Redis، ترحيلان، مطابقة الإنتاج، مفاتيح الموصلات | كلها محجوبة ببيئة العمل (سجلات Actions/Chromium) أو بأسرار/نشر بيد المالك | 🔒 بحدود معلنة في §4.2 |

**ما أُنجز في الجولات المتتابعة:** 1 ← 2 ← 3 (م٢/م٨/م٧، حارس يفشل قبل الإصلاح) ← تدقيق المصادر الثمانية الواردة في طلب المالك + `public-apis` (مصدران سابقان محفوظان) ← خط أساس الموجة 1 ← G2 (خط أساس 12/30 ثم تحسين محلي: 29/30 hit@12 وmedian/p95 دون 300 ms). عُرضت نتائج المرحلة المحلية؛ لا يبدأ Full Gate قبل موافقة منفصلة. لا تثبيت Plugin ولا خدمة أو نقل أصول؛ **البند التالي PR #232 ما زال محجوبًا** بقرار المالك وحل التعارض على فرعه؛ ترتيب الخطة لم يتغير.

---

## 1) خط الأساس المُقاس فعليًا (هذه الجلسة)

| # | الأمر | النتيجة المقيسة | الحكم |
|---|---|---|---|
| 1 | `gh --version` / `gh auth status` | `2.23.0` · مسجَّل الدخول `celiaelazamey-arch` · بروتوكول `https` | ✅ |
| 2 | `gh repo clone public-apis/public-apis -- --depth 1` (في `/tmp`) | نجح: `b1ac4b9` · 925 KB · `LICENSE` = **MIT** | ✅ لا خطأ في الأمر نفسه هنا |
| 3 | `node -v` / `npm -v` / `.nvmrc` | `v22.22.3` · `10.9.8` · المشروع يطلب `24` | ⚠️ تحذير `EBADENGINE` فقط |
| 4 | `npm ci --no-audit --no-fund` | `added 493 packages` · **exit 0** في 23s (تحذيرات peer لـ ESLint 10 غير قاتلة) | ✅ |
| 5 | `npm run gate -- --fast` | **4/4** في 56.8s: lint 23.8s · typecheck 14.9s · artefacts 16.8s · README guard 1.3s (قياس الجلسة السابقة) | ✅ |
| 6 | `npm test` | **198 ملفًا · 2862 اختبارًا · كلها ناجحة** في 132.9s — بعد إضافة 4 حراس (كانت 197/2858 قبل جولة §0-أ) | ✅ |
| 7 | `npm run python:check` | exit 0 (وحدة `unittest` + `verify_real --static-only`) | ✅ |
| 8 | `python3 tools/externalSourceGuard.py --check` | `PASS` · 11 مصدرًا مسجّلًا · `codeCopiedSources: []` · صفر marker في شجرة المنتج | ✅ |
| 9 | `git status -sb` قبل لقطة خط الأساس | الفرع `arena/0e567545-celasay` على SHA `ddeb4ae85f5f3b1338cbb54797cf764d913264f6`؛ الشجرة نظيفة وقت الالتقاط (أُضيفت ملفات التقرير بعده) | ✅ |
| 10 | `npm run gate` الكامل على SHA خط الأساس | **29/29 خطوة** في 431.7s؛ شمل `npm test` بـ2862 اختبارًا والبناء بـ47 صفحة؛ ثم نجح `npm run build` الصريح | ✅ |
| 10-أ | تحقق بعد آخر تعديل (إضافة حقلي `repoSpdx` و`packageLicenseAtSnapshot` واختباريهما) | `gate --fast` **4/4** · Python **541 OK/1 skip** · `python:check` exit 0 · `artefacts:check` exit 0 | ✅ |
| 11 | `npm run artefacts:check` | `generated artefacts are current` | ✅ |
| 12 | `python3 -m unittest discover -s tests -p 'test_*.py'` | **541 OK · تخطٍّ واحد معلن** في 25.7s | ✅ |
| 13 | `npm run python:check` | exit 0 (`unittest` + `verify_real --static-only`) | ✅ |
| 14 | `python3 tools/nation_builder.py --check` | «مطابق للشجرة — 137 مسارًا مُتحقَّقًا» | ✅ |
| 15 | `npm ci` في بداية كل جلسة جديدة | `node_modules` **غير محفوظ بين الجولات** في هذه البيئة؛ بدونه يفشل `npx vitest` بـ`Cannot find package 'vitest'` | ⚠️ درس مُثبَت |
| 16 | `node tools/planBaseline.mjs --check` / `npm run plan-baseline:check` | PASS · لقطة البايتات مطابقة · test counts 2862 runtime و2080 static غير متطابقة عمدًا | ✅ |
| 17 | `python3 tools/nation_builder.py --stats` / `npm run capabilities:check` | 806 ملفًا · 41 API route، منها 34 محميًا · capability table 14 صفًا | ✅ |

**ما لم يُشغَّل في هذه الجلسة (لا يُدعّى نجاحه):** `npm run ship` (لا شحن بلا طلب صريح)، `npm run test:e2e` (Chromium غير قابل للتثبيت هنا — `KNOWN-LIMITS §2`)، أي نشر أو تغيير إنتاج، وأي بند بيد المالك. هذه مذكورة في الموجتين 4 و5 بأوامرها.

> **درس تشغيلي مقاس (2026-12-16):** في جولة جديدة اختفت `node_modules`، فأعاد `npx` تنزيل Vitest وفشل تحميل `vitest.config.mts`. لذلك يبدأ **كل** تنفيذ بـ`npm ci` قبل أي `npx`/بوابة؛ هذه هي الخطوة الأولى في نسخة الموجة 0 بـ§4.0. التحذير `EBADENGINE` على Node 22 لا يمنع التثبيت (exit 0)، لكنه لا يُسقط شرط CI على Node 24/26.

> **مفارقة مقاسة تستحق الانتباه:** البيئة تعمل على Node 22 بينما `package.json` يشترط `^24 || >=26` وCI يعمل على **24 و26**. البوابات مرّت هنا، لكن **المرجع هو CI**؛ أي تحسين يُشحن يجب أن يُعاد التحقق منه على Node 24 قبل الاعتداد به. لا تخفض `engines` لإسكات التحذير.

---

## 2) أمر الاستنساخ: لماذا يظهر «خطأ»، والشكل الآمن

الأمر كما ورد يعمل في هذه البيئة، لكن **مكانه** هو مصدر الخطأ الشائع، لا الأمر ذاته.

### 2.1 الشكل المعتمد (مُجرَّب)

```bash
# خارج شجرة celasay دائمًا — لا تُضِف مستودعًا داخل مستودع
mkdir -p ~/external && cd ~/external
gh repo clone public-apis/public-apis -- --depth 1
git -C ~/external/public-apis rev-parse HEAD      # b1ac4b9 عند القياس
sed -n '1,3p' ~/external/public-apis/LICENSE       # MIT License
```

البديل بلا `gh` (نفس النتيجة، يُستخدم إن تعذّر `gh`):

```bash
git clone --depth 1 https://github.com/public-apis/public-apis.git ~/external/public-apis
```

### 2.2 جدول الأخطاء ↔ الإصلاح

| العَرَض | السبب | الإصلاح |
|---|---|---|
| `gh: command not found` | gh غير مثبَّت | `git clone --depth 1 https://github.com/...` |
| `authentication failed` / 401 | توكن منتهٍ أو صلاحية ناقصة | `gh auth status` ثم إعادة الاتصال من إعدادات Arena؛ لا تطلب أسرارًا في المحادثة |
| ظهور `public-apis/` كملف غير متتبَّع داخل `celasay`، وانزعاج `git status` وماسح `auto_ship.py` | الاستنساخ **داخل** الشجرة: مستودع متداخل بـ`.git` خاصّه | `rm -rf` للمجلد المنسوخ بعد التأكد، ثم الاستنساخ في `~/external` أو `/tmp` |
| فشل الشبكة / `EOF` | مضيف خارج نطاق الوصول المسموح | الاستنساخ من `github.com` فقط؛ لا `raw.githubusercontent.com` ولا روابط CDN في هذه البيئة |
| استنساخ بطيء/ضخم | بلا `--depth 1` | `-- --depth 1` (لقطة 925 KB بدل التاريخ الكامل) |
| `destination path already exists` | مجلد متبقٍّ من محاولة سابقة | `git -C <path> rev-parse HEAD` للتحقق، أو استنساخ في مسار جديد؛ لا تحذف blindly |
| قلق ترخيصي | `celasay` خاصّ و`public-apis` MIT | MIT يسمح، لكن **التسجيل إلزامي** قبل أي نقل: §4.3 |

### 2.3 القاعدة

**الاستنساخ للقراءة فقط، خارج الشجرة، بلقطة مثبَّتة بـSHA.** لا يُنسخ كود إلى `src/`، ولا تُضاف اعتمادية، ولا يُفتح اتصال حيّ بأي API من القائمة قبل قرار المالك. هذه هي الطريقة التي اتُّبعت مع `langcore-live2d-studio` في [`docs/EXTERNAL-SOURCE-REGISTER-AR.md`](EXTERNAL-SOURCE-REGISTER-AR.md).

> **حالة محدَّثة 2026-12-16:** أُضيف `public-apis/public-apis` إلى سجلّ المصادر (11 مصدرًا إجمالًا)؛ `externalSourceGuard --check` يخرجه ضمن `watchedSources` مع `codeCopied: false`. هذا **تسجيل للقراءة فقط** لا تبنٍّ للتكامل: كتالوج المنتج لا يزال اختياريًا وبلا كود أو بيانات منسوخة.

---

## 3) تعريف «تمّ» لكل موجة (Fail-Closed)

كل بند يُغلق بالخمسة معًا، وإلا يبقى مفتوحًا وموسومًا بسببه:

1. **بوابات محلية:** `npm run lint` · `npm run typecheck` · `npm test` · `npm run artefacts:check` · `npm run python:check` — كلها exit 0.
2. **لا انحراف مصنوعات:** `npm run precommit` يعيد توليد `README.md`، `docs/STATE-DOSSIER-AR.md`، `docs/AI-THEORY-TO-SYSTEM-AR.md`، تقارير `docs/evidence/*.json`. **أي ملف جديد (ومنه هذه الخطة) يغيّر أرقام ملف الدولة** → إعادة التوليد واجبة قبل الشحن.
3. **دليل قابل لإعادة التشغيل:** أمر واحد مكتوب في المستند الذي يحمل الادعاء + مخرَجه المتوقع.
4. **حدّ معلن:** ما لا يثبته الاختبار يُكتب في `docs/KNOWN-LIMITS.md` أو في قسم «الحدود» بالبند نفسه. لا «Demo» بلا وسم، ولا «real» بلا قياس.
5. **شحن آمن:** `npm run ship -- --msg "type(scope): وصف"` — يفحص الأسرار، يشغّل بوابات مرآة CI، ثم يدفع **الفرع المتحقق منه فقط**. لا `--no-verify`، لا force-push، لا استهداف `main` من فرع عمل، لا دمج تلقائي.

**المحظورات الثابتة (من `SAFE-COMPLETION-PLAN-AR.md` §1):** لا ترحيل هدّام · لا `child_process`/shell حرّ · لا إرسال بريد · لا كتابة في Google Workspace · لا عرض موصل كـ`connected` قبل فحص حقيقي · لا تغيير أسرار أو إعدادات إنتاج آليًا · لا `PURGE_OPS_ENABLED=true` · لا تفعيل علم إنتاج.

---

## 4) الموجات التنفيذية

### 4.0 الموجة 0 — منفَّذة بالفعل (هذه الجلسة)

| الخطوة | ما جرى | الدليل |
|---|---|---|
| فحص `gh` والفرع والشجرة | كانت نظيفة عند بدء الجلسة على الفرع الصحيح؛ التغييرات الحالية غير ملتزمة | §1 |
| استنساخ `public-apis` بلا خطأ | لقطة `--depth 1` خارج الشجرة، ترخيصها MIT | §2.1 |
| `npm ci` + البوابة السريعة | 4/4 خضراء | §1 |
| خط أساس الاختبارات | 197/2858 | §1 |
| بوابتا بايثون والمصادر الخارجية | exit 0 · `PASS` | §1 |
| كتابة هذه الخطة + إعادة توليد المصنوعات | `npm run precommit` ثم `npm run artefacts:check` | هذا الملف + `README.md` + `docs/STATE-DOSSIER-AR.md` + `src/data/nexusMap.json` |
| البوابة الكاملة (مرآة CI) | `npm run gate` ⇒ 29/29 + `npm run build` ⇒ 47 صفحة (قياس ما قبل تدقيق المصادر) | §1 |
| تدقيق المهارات/المشاريع وإشعارات الطرف الثالث | `registeredSources: 11` · `THIRD_PARTY_NOTICES.md` · `externalSourceGuard --check` + 25 اختبارًا | [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) · §0-أ

**نسخة تنفيذ واحدة للموجة 0** (لأي بيئة جديدة، من جذر المستودع):

```bash
set -euo pipefail
cd /home/user/celasay
git status --short
node -v; npm -v; gh auth status | head -5
npm ci
npm run gate -- --fast
npm test
npm run python:check
python3 tools/externalSourceGuard.py --check
npm run artefacts:check
echo "PHASE-0-BASELINE-OK $(git rev-parse --short HEAD)"
```

### 4.1 الموجة 1 — تجميد الأساس (نصف يوم، بلا إنتاج)

1. سجّل `git rev-parse HEAD` و`git status --porcelain` في أعلى تقرير الموجة.
2. شغّل **الباب الكامل محليًا**: `npm run gate` (قائمة CI بترتيبها، ~250s) ثم `npm run build`.
3. ثبّت الأرقام: `node tools/readinessScore.mjs --json` · `python3 tools/nation_builder.py --stats` · `npm run capabilities:check`.
4. أنشئ `docs/evidence/plan-baseline-2026-12-16.json` يحوي: SHA، نسخ Node، أرقام الاختبارات، أسماء البوابات ونتائجها، وتاريخًا — بمولّد صغير بـ`--check` يعيد إنتاج البايتات نفسها (نمط `tools/theories_gate.py`).
5. **بوابة الخروج:** `npm run gate` أخضر كامل + `git diff --exit-code` على كل مصنوع مولَّد + لا ملف غير مفهوم في الـdiff.

> **نتيجة الموجة 1 (2026-12-16):** أُنجزت على SHA `ddeb4ae85f5f3b1338cbb54797cf764d913264f6` والشجرة النظيفة قبل إنشاء التقرير. سجلّ القياس الحتمي: [`docs/evidence/plan-baseline-2026-12-16.json`](evidence/plan-baseline-2026-12-16.json). تحقق `npm run gate` = **29/29**، و`npm run plan-baseline:check` يعيد إنتاج اللقطة بايتًا ببايت. القيد: Node المحلي `22.22.3` أقل من هدف CI `24/26`؛ النجاح المحلي لا يحل محل CI.

### 4.2 الموجة 2 — سدّ الفجوات المقيسة (مرتّبة بالقيمة ÷ التكلفة)

كل سطر = بند مستقل باختبار وحدّ مكتوب. **المصدر:** [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md)، [`docs/STATUS-REPORT-AR.md`](STATUS-REPORT-AR.md)، `npm run verify:python`.

| # | الفجوة المقيسة | أول إجراء قابل للتنفيذ | شرط الانتقال / من يملك القرار | بوابة القبول |
|---|---|---|---|---|
| **G1** | `KNOWN-LIMITS §1`: اختبار console في e2e فشل 3 مرات؛ `§2`: Chromium لا يُثبَّت هنا | **لا تلمس الاختبار.** اقرأ سبب الفشل من سجلات CI في بيئة تملك صلاحية قراءتها، أو شغّل `npx playwright test` محليًا بعد `npx playwright install chromium` | سجلات Actions غير قابلة للقراءة من هذه البيئة ⇒ **CI فقط** | سبب فشل مقروء ومكتوب قبل أي تعديل؛ لا تخفيف للبوابة |
| **G2** | `§4`: حد المسح الأول 8,000 حرف وفجوة aliases | ✅ أُنجز: G2 اصطناعي محلي، aliases عربي/إنجليزي/مصطلحات كود مستقلة، وفهرسة رموز بعد النافذة | ✅ 29/30 hit@12، إخفاق واحد؛ median 185–187 ms وp95 206–210 ms (<300 ms، تشغيلان). لا full gate أو خدمة تلقائيًا | ✅ التقرير والحارس في `KNOWN-LIMITS §4` و`docs/evidence/retrieval-eval-2026-12-16.json`; `npm run eval:retrieval:check`. Full Gate ينتظر موافقة منفصلة |
| **G3** | `§5`: الحدّ الموزّع مُثبت من شبكة واحدة فقط | `tools/rateLimitBackendProbe.mjs --yes` يقرأ `celasay:rl:*` (`SCAN`+`PTTL`)؛ ثم تشغيلان من شبكتين في نافذة واحدة | يحتاج `UPSTASH_REDIS_REST_*` ⇒ **بيد المالك** | JSON: `backend: 'redis'` + حدّ «تشارك العدّاد بين النسخ لا يزال غير مثبت» |
| **G4** | `STATUS-REPORT-AR.md`: 23 بندًا جزئيًا، 13 لم تبدأ | اختر **أصغر مكوّن يُمكّن البقية** (نمط `intentContract` / `uncertainty` / `executionProof` في الظل)، بصفر اعتمادية وصفر علم إنتاج | `planVerifier` يبقى shadow بشروط الترقية المعلنة في `CELIA-ENGINEERING-LAWS-AR.md` | ≥ اختبارات رفض وسلبيات + وصف حدّ + تحديث قائمة المكوّنات |
| **G5** | ترحيلان في الشجرة غير مطبَّقين حيًا: `20261214000000_purge_preview.sql` · `20261215000000_personal_workspace.sql` | **لا ترحيل الآن.** اكتب خطة تطبيق إضافي متوافق خلفيًا + اختبار استعادة + خطة rollback | قرار المالك: `NO MIGRATION` سارٍ | موافقة صريحة + نسخة احتياط + ترحيل قابل للرجوع |
| **G6** | فارق الإنتاج عن `main` | `node tools/postDeployVerify.mjs --require-sha` بمطابقة `commitSha` مع رأس `main` | نافذة حصّة Vercel + إذن نشر | `Ready` + SHA مطابق + حدّ مكتوب إن تأخر |
| **G7** | مفاتيح الموصلات / Dependabot / HIBP / سجلّات CI | `npm run verify:owner-settings` و`gh api repos/:owner/:repo/dependabot/alerts` | **بيد المالك بالكامل** | `200` + `/api/health` صادق (`configured` لا `connected`) |

**قاعدة موجة 2:** بند واحد في كل جولة. إن فشلت بوابة ⇒ أصلح السبب وأعد الموجة من أولها؛ لا تجاوز ولا `skip`.

### 4.3 الموجة 3 — كتالوج `public-apis/public-apis` (اختياري، MIT)

**الجزء القانوني/القرائي أُنجز في 2026-12-16:** مصدر مسجل في `externalSourceRegister.json` وبصمة اللقطة مثبتة في `thirdPartyLicenseAudit.json` و`THIRD_PARTY_NOTICES.md` (11 مصدرًا إجمالًا). ما يزال كتالوج المنتج اختياريًا؛ لا يُنشأ إلا إذا قدّم قيمة مقيسة، ولا يعني التسجيل إذنًا باستدعاء API حيّ.

الهدف ليس «إضافة 1400 API»، بل **مرجع بيانات حتمي وموسوم بلقطة** إن أُريد بناء كتالوج أدوات داخل `/tools`.

| الخطوة | الملف / الأمر | معيار القبول |
|---|---|---|
| 1. إبقاء اللقطة خارج الشجرة | `/tmp/celasay-probe/public-apis` · SHA `b1ac4b9bf2c238d90c75fd59a1967a019d92ea65` | لا `.git` متداخل داخل `celasay` |
| 2. تسجيل المصدر | **مكتمل:** [`docs/evidence/externalSourceRegister.json`](evidence/externalSourceRegister.json) + [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md)؛ `codeCopied/assetsCopied: false` | `python3 tools/externalSourceGuard.py --check` ⇒ `PASS` · `registeredSources: 11` |
| 3. توثيق الحدّ | **مكتمل:** §8 في [`docs/EXTERNAL-SOURCE-REGISTER-AR.md`](EXTERNAL-SOURCE-REGISTER-AR.md) | «مرجع للقراءة فقط، لا تكامل، لا اتصال حيّ، لا مفاتيح» |
| 4. لقطة بيانات حتمية (إن بُنيت ميزة) | مولّد بايثون بالمكتبة القياسية يقرأ `README.md` للقطة ويُخرج `src/data/publicApisCatalog.json` بحقول مغلقة: `category · name · auth · https · cors` | بوابة `--check` تعيد البناء **بايتًا ببايت**؛ صفر شبكة وقت البناء؛ اختبار يثبت الحتمية |
| 5. عرض صادق | بطاقة في `/system` أو `/tools` موسومة **«مرجع · لقطة 2026-12-16»** | لا وسم `connected`، لا استدعاء خارجي، لا ادعاء «متاح الآن» |
| 6. أي API حيّ لاحقًا | موصل جديد بالعقد الموحّد في [`docs/connector-expansion-plan.md`](connector-expansion-plan.md) | مفاتيح بيد المالك + اختبارات status/connect/callback/disconnect + `--require-configured` |

> **تحذير ترخيصي:** MIT يسمح بالنقل، لكن نقل **أي** ملف إلى شجرة خاصة يظل خاضعًا لسجلّ المصادر وبوابتها. والقائمة نفسها ليست دليل صلاحية: كثير من الروابط تتغير أو تتطلب مفاتيح. لذلك «المرجع» لا «التكامل» هو الافتراض الصادق.

### 4.3-أ تدقيق مشاريع Skills/Plugins الواردة في طلب المالك (مكتمل: توثيق فقط)

| المشروع | الترخيص المُتحقَّق | ما يفيد Celasay دون نقل | القرار في هذه الجولة |
|---|---|---|---|
| `obra/superpowers` | MIT | منهج التخطيط والاختبارات قبل التنفيذ موجود في `AGENTS.md` و`CONTRIBUTING.md` | لا تثبيت؛ لا حاجة لتكرار القاعدة |
| `VoltAgent/awesome-design-md` | MIT (لا يغطي علامات الجهات التي يحللها) | قاموس Design Tokens | لا نسخ `DESIGN.md` أو شعارات؛ تصميم مستقل يحتاج طلبًا منفصلًا |
| `backnotprop/plannotator` | Apache-2.0 | موافقة بشرية قبل تنفيذ الخطة، موجودة في بروتوكول النقد وقائمة PR | لا تثبيت خادم ولا اعتماد |
| `HKUDS/CLI-Anything` | Apache-2.0، **لا MIT** | نمط عقد CLI ضيق | لا shell أو `child_process`؛ ADR-0001 = `NO-GO` |
| `mvanhorn/last30days-skill` | MIT | مراجع مؤرخة | لا بحث حي أو جدولة تلقائية |
| `kajisho5/ffmpeg-skill` | MIT لهذا المرشح فقط | الاسم ملتبس؛ توجد عدة مشاريع بهذا الاسم | لا تبنٍّ حتى يحدّد المالك المستودع الصحيح |
| `mksglu/context-mode` | ELv2 (SPDX `NOASSERTION`) | لا حاجة لنقل البرنامج؛ `repoRetrieval.ts` قائم بتنفيذ مستقل | مستبعد احترازيًا من التكامل المستضاف حتى مراجعة قانونية |
| `datawhalechina/easy-vibe` | `NO_LICENSE` | لا نقل مسموح افتراضيًا | مستبعد حتى يضيف upstream ترخيصًا |

**الدليل الكامل:** [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) + [`docs/evidence/thirdPartyLicenseAudit.json`](evidence/thirdPartyLicenseAudit.json) + سجل 11 مصدرًا في [`docs/evidence/externalSourceRegister.json`](evidence/externalSourceRegister.json). لا Skill مثبّت، لا كود أو أصول منقولة، لا dependency/npm ولا تغيير runtime. المخرج هنا **حوكمة ملكية فكرية فقط**؛ أي تثبيت dev-time يحتاج اختيار وكيل/مسار دائم، وأي تكامل منتج يحتاج موافقة ومراجعة مستقلة.

### 4.4 الموجة 4 — البوابات والشحن (كل بند)

```bash
cd /home/user/celasay
npm run precommit                 # يعيد توليد المصنوعات ويُدرجها
npm run artefacts:check           # لازم يطابق بايتًا ببايت
npm run gate                      # مرآة CI كاملة بترتيبها
npm run capabilities:check
npm run changelog:check
npm run ship -- --msg "docs(plan): خطة تنفيذية موحّدة من البيئة الحالية"
gh pr create --base main --head arena/0e567545-celasay --title "..." --body "..."
gh run list --branch arena/0e567545-celasay --limit 3
```

- `ship` **fail-closed**: ماسح أسرار → بوابات → فحص المصنوعات → شجرة نظيفة → `SHIP_RECEIPT`. أي فشل ⇒ إصلاح السبب ثم إعادة **الأمر كاملًا**، لا إعادة المحاولة بلا حدّ.
- الدفع **للفرع الحالي فقط**؛ الدمج رهن كلمة صريحة من المالك (كما في `docs/MERGE-PROTOCOL-AR.md`).
- CI هو المرجع على Node **24 و26**؛ النجاح على Node 22 محليًا لا يُغني عنه.

### 4.5 الموجة 5 — الإنتاج (محجوبة)

1. إذن منفصل صريح + تسجيل SHA السابق وخطوات الرجوع قبل أي نشر.
2. `node tools/postDeployVerify.mjs --require-sha --require-configured --expected-sha <sha>` (الخيار الثاني يفحص **الإعداد فقط**، لا صلاحية OAuth).
3. مراقبة 30–60 دقيقة: 5xx، 401/403 غير متوقعة، زمن الاستجابة، فشل refresh، حدود المعدّل.
4. **شروط الإيقاف الفوري** كما في `SAFE-COMPLETION-PLAN-AR.md` §الموجة 3؛ الرجوع إلى SHA المسجَّل لا «إصلاح سريع» فوق نشر فاشل.

---

## 5) جدول أخطاء متوقّعة ↔ إصلاح (من قياس هذه الجلسة)

| الخطأ | متى يظهر | الإصلاح |
|---|---|---|
| `EBADENGINE ... required node ^24 \|\| >=26` | `npm ci` على Node 22 هنا | تحذير غير قاتل (exit 0). استخدم Node 24 (`.nvmrc`) قبل الشحن؛ **لا تعدّل `engines`** |
| تحذيرات peer لـ `eslint-plugin-*` مع ESLint 10 | `npm ci` | معلومة فقط؛ `npm run lint` نجح (23.8s) |
| `Generated artefacts are stale` + exit 1 | بعد إضافة **أي** ملف جديد، ومنه هذه الخطة | `npm run precommit` أعاد التوليد وأدرج الملفات (exit 1 = «أعدّ المحاولة» لا «فشل»)، ثم إعادة الأمر ⇒ exit 0، ثم `npm run artefacts:check` |
| `review expired ... إعادة مراجعة واجبة` | `externalSourceGuard` بعد `2027-01-14` للمصادر الحالية | مراجعة بشرية وتحديث `reviewedAt/reviewBy`؛ لا تمديد صامت |
| `gate: GATE FAILED at step N` | أي بند | أصلح **السبب** في الملف، ثم أعد `npm run gate` كاملًا من أوله |
| `ship` يرفض ملفًا | ماسح الأسرار/البوابات | لا تنقل أسرارًا للمحادثة؛ صحّح الملف، لا تضف استثناءً بلا سبب موثّق |
| `playwright: Download failure` | محاولة e2e هنا | معروف في `KNOWN-LIMITS §2` ⇒ CI فقط |
| `gh run view --log-failed` ⇒ `EOF` | قراءة سجلات Actions من هنا | معروف في `KNOWN-LIMITS §1` ⇒ بيئة تملك صلاحية القراءة |
| `destination path already exists` | استنساخ مكرَّر | تحقق من المسار أولًا؛ لا تحذف مجلدًا قبل `git -C … rev-parse HEAD` |

---

## 6) قرارات بيد المالك فقط (الوكيل لا ينفّذها)

| القرار | لماذا يتوقف عليه العمل | كيف يُغلق |
|---|---|---|
| مفاتيح الموصلات + `TOKEN_ENCRYPTION_KEY` + `BATTLE_VOTE_SECRET` | G3 وG7 واختبارات OAuth الحية | من لوحة Vercel/المزوّد، لا من المحادثة |
| تطبيق الترحيلين المعلّقين | G5 + `NO MIGRATION` الساري | موافقة + خطة rollback مُجرَّبة |
| نشر/دمج/تغيير إنتاج | الموجة 5 | كلمة صريحة + نافذة مراقبة |
| `pgvector` · Qwen · LoRA | `EXECUTION-PLAN.md` §3؛ وG2 في `KNOWN-LIMITS §4` | تحسين G2 المحلي حقق 29/30 وmedian/p95 <300 ms؛ **لا اعتماد أو تفعيل**. Full Gate يحتاج موافقة منفصلة؛ أي بحث سحابي يحتاج قرارًا ومراجعة سعر/ترخيص/خصوصية؛ Qwen/LoRA خارج G2 |
| بناء كتالوج `public-apis` أو استدعاء APIs حيّة | الموجة 3 | موافقة مالك + قرار منتج + مراجعة شروط كل API |

---

## 7) ترتيب زمني مقترح

| الأسبوع | العمل | المخرَج |
|---|---|---|
| 1 | الموجة 1 + G2 ✅ (30 سؤالًا معياريًا؛ 29/30 hit@12، median/p95 <300 ms) + G4 (مكوّن ظلّ واحد) | تقرير الأساس ونتيجة التحسين المحلي؛ Full Gate أو دراسة سحابية لا يبدآن دون موافقة منفصلة |
| 2 | G1 من سجلات CI + G3 بعد مفاتيح المالك + مراجعة دورية لسجلّ المصادر | حدود محدَّثة + بوابة ترخيص `PASS` |
| 3 | الموجة 3 كاملة (لقطة حتمية + عرض موسوم) + الموجة 4 لكل PR | كتالوج مرجعي بلا شبكة |
| 4 | G5/G6/G7 بعد موافقة + الموجة 5 canary | `SHIP_RECEIPT` + `--require-sha` أخضر |

لا أسبوع يُقفل بـ«نسبة إنجاز»؛ يُقفل بعدد البوابات الخضراء والحدود المكتوبة.

---

## 8) ما لا تفعله هذه الخطة (حدود صريحة)

- لا تُعيد كتابة النظام من الصفر، ولا تلمس `main` مباشرة، ولا تدمج تلقائيًا.
- لا تُضيف اعتمادية npm ولا خدمة خارجية قبل قياس يبرّرها.
- لا تُشغّل حذفًا حيًا، ولا تُفعّل `PURGE_OPS_ENABLED`، ولا تغيّر أسرارًا أو OAuth.
- لا تدّعي أن `public-apis` متكامل مع النظام: هو **مرجع مُستنسخ للقراءة** حتى تُستوفى الموجة 3.
- لا تعد بـ«صفر خطأ مطلق»؛ تعد بـ**صفر خطأ غير معلن** وصفر تجاوز لبوابة.
- لا تعتبر نجاح Node 22 المحلي بديلًا عن CI على 24/26.

---

## 9) البداية من هنا (أمر واحد)

```bash
cd /home/user/celasay && git status --short && npm run gate -- --fast && npm run artefacts:check
```

ثم: **الموجة 1** (`npm run gate` الكامل + تقرير الأساس)، وبعدها بند واحد فقط من الموجة 2. كل خطوة تنتهي بـ`npm run ship` على الفرع الحالي، وكل ادعاء يُرفق بأمر يعيد إنتاجه.

**المراجع:** [`AGENTS.md`](../AGENTS.md) · [`docs/SAFE-COMPLETION-PLAN-AR.md`](SAFE-COMPLETION-PLAN-AR.md) · [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md) · [`docs/EXTERNAL-SOURCE-REGISTER-AR.md`](EXTERNAL-SOURCE-REGISTER-AR.md) · [`docs/EXECUTION-PLAN.md`](EXECUTION-PLAN.md) · [`docs/STATUS-REPORT-AR.md`](STATUS-REPORT-AR.md) · [`tools/auto_ship.py`](../tools/auto_ship.py) · [`tools/gate.mjs`](../tools/gate.mjs).
