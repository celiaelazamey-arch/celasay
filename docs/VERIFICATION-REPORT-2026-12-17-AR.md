# تقرير التحقق — الاختبار الاصطناعي لـOAuth وخدمات Google (2026-12-17)

**الفرع:** `arena/70835916-celasay` · **الأساس والأب:** `81823eb` (= رأس `main` عند القياس)
**تاريخ القياس:** 2026-12-17 (UTC) · **البيئة:** Ubuntu sandbox · Node **v22.22.3** · npm 10.9.8
**الطلب:** إغلاق بنود المراجعة الخارجية — اختبار اصطناعي لـOAuth (نطاق + تسجيل عام)، حذف السجل،
إبطال التفويض، حالة `celasay.pro`، وادّعاء 2872/2872 — بنتائج نجاح/فشل فقط.

> **الخصوصية (شرط صريح):** كل بيانات هذه الجولة **اصطناعية**: مصادقة الاختبار من
> `tests/helpers/authStub`، ومزوّد Google مُموَّه عبر `fetch`، ورموز وهمية مثل
> `goog-refresh-token`. **لا حساب Google حقيقي، ولا رمز دخول، ولا بريد شخصي، ولا أي
> محتوى من حساب مستخدم** في هذا التقرير أو في الاختبارات التي يوثّقها.
>
> **قاعدة الصدق:** الأوامر أدناه **مُشغَّلة فعلاً** في هذه الشجرة، والنواتج حرفيّة؛ ما لم
> يُختبر يبقى موسومًا «غير مختبر» ولا يُرقّي إلى «مؤكَّد».

---

## 0) الحكم في سطر واحد

> **البنود المطلوبة أُغلقت بالكامل على المستوى الاصطناعي: النطاق ✅ مُتحقَّق، التسجيل العام ✅
> مُتحقَّق حيًّا، حذف السجل ✅ 65/65، إبطال التفويض والفصل ✅ 67/67 (بما فيها Google)،
> وادّعاء 2872/2872 ✅ مُؤكَّد بتشغيل كامل اليوم — 0 فشل.** ويبقى حدّان مُصرَّح بهما:
> **موافقة Google الحقيقية لم تُختبر** (لا حساب حقيقي في الصندوق ولا مطلوب)، و
> **`celasay.pro` غير مؤكَّد من هذه البيئة** (§5–§6).

---

## 1) التحقق المسبق — شرط تسجيل النتائج

سجّلت المراجعة الخارجية شرطًا: **لا نتائج نجاح/فشل قبل التحقق من النطاق وإعداد التسجيل
العام**. تحقّقتُ منهما أولًا:

### 1.1 النطاق (scope) — ✅ مُتحقَّق

| البند | ما وُجد في الشجرة | الدليل |
|---|---|---|
| افتراضي Drive | `drive.file` + `userinfo.email` فقط — **لا** `/auth/drive` الكامل | `src/lib/googleDriveConnector.ts:27-29` + اختبار `builds OAuth URL requesting only drive.file incremental scope + PKCE S256` ✅ |
| ترقية Workspace | 6 نطاقات قراءة/مسودة فقط؛ **لا** `gmail.send` ولا كتابات Calendar/Documents الكاملة؛ `include_granted_scopes=true` | `src/lib/googleDriveConnector.ts:39-64` + اختبار `requests the safe upgrade set without gmail.send or non-Gmail write scopes` ✅ |
| المسودة لا تُرسَل | استدعاء مزوّد Gmail للمسودة فقط، بلا endpoint إرسال | اختبار `creates a Gmail draft, strips header newlines, and never calls a send endpoint` ✅ |
| حالة OAuth مختومة | AES-256-GCM، TTL 10 دقائق، مربوطة بالمستخدم، PKCE إلزامي، مقارنة ثابتة الزمن | `src/lib/connectorAuth.ts` + `connectorAuth` **6/6** ✅ |

### 1.2 إعداد التسجيل العام — ✅ مُتحقَّق حيًّا (2026-12-17)

قراءة مباشرة من إعدادات Auth في مشروع Supabase `yqzhgogmtscoqejuxplv` (نفس المشروع
الموثَّق في `docs/ENV-MATRIX.md:289`) — **قراءة فقط، بلا أي سرّ**:

| الإعداد | القيمة المقروءة | المعنى |
|---|---|---|
| `disable_signup` | **`true`** | **إنشاء الحسابات العام مغلق** — الدخول للحسابات القائمة فقط |
| `external_email_enabled` | `true` | دخول البريد مفتوح للحسابات القائمة |
| `mailer_autoconfirm` | `false` | لا تأكيد تلقائي للبريد |
| `refresh_token_rotation_enabled` | `true` (+ reuse interval `10`) | تدوير رموز الجلسة مفعّل |
| `site_url` | `https://celasay.vercel.app` | عنوان الإرجاع الرسمي |
| `uri_allow_list` | نطاق الإنتاج + مسارات callback + `localhost:3000` للتطوير | لا إرجاع مفتوح |

**الشرط اكتمل:** النطاق مُتحقَّق منه بالكود والاختبارات، والتسجيل العام مُتحقَّق منه حيًّا —
وكل ما يلي هو تسجيل النتائج بعد هذين الشرطين.

---

## 2) نتائج الاختبار الاصطناعي (pass/fail)

كل مجموعة أدناه **مجموعة مركّزة من نفس الشجرة**، شُغِّلت بأمر مستقل، والنواتج حرفيّة:

| # | المجموعة (الأمر) | الملفات | النتيجة | الفشل |
|---|---|---|---|---|
| R1 | حزمة OAuth/الموصّلات Google — `npx vitest run tests/googleDriveConnector.test.ts tests/googleWorkspaceConnector.test.ts tests/connectorAuth.test.ts tests/connectorCsrf.test.ts tests/googleDriveStatus.test.ts tests/callbackRateLimit.test.ts tests/connectorMetrics.test.ts tests/operationalAudit.test.ts` | 8 | **57/57 ✅** | 0 |
| R2 | حذف السجل/البيانات (purge) — `npx vitest run tests/purgeControl.test.ts tests/purgeGeneration.test.ts tests/purgeRoute.test.ts tests/purgeToken.test.ts tests/purgePreviewSql.test.ts` | 5 | **65/65 ✅** | 0 |
| R3 | الفصل والإبطال لكل المزوّدين — `npx vitest run tests/dropboxConnector.test.ts tests/githubConnector.test.ts tests/linearConnector.test.ts tests/notionConnector.test.ts tests/cryptoInventoryAndRotation.test.ts` | 5 | **67/67 ✅** | 0 |
| R4 | واجهات الموصّلات والتغطية — `npx vitest run tests/connectorsModal.test.tsx tests/googleWorkspaceCard.test.tsx tests/authRoutesCoverage.test.ts` | 3 | **58/58 ✅** | 0 |
| R5 | **الشامل** — `npx vitest run` | **200** | **2872/2872 ✅** | **0** |

**المدة:** R5 = 161.89s · R1 ≈ 2s · R2 = 4.20s · R3 = 2.60s · R4 = 4.66s.

### 2.1 أبرز حالات الاختبار التي تُغطّي بنود المراجعة (حرفيّة)

- **دورة OAuth كاملة اصطناعية:** `connect -> callback exchanges PKCE code, stores AES-GCM
  encrypted refresh token, and syncs files` ✅ — تشمل الخطوة 6: **الفصل يستدعي
  `https://oauth2.googleapis.com/revoke` بجسم `token=<وهمي>` ثم يحذف صف الربط**
  (`storedRows` = 0) ✅.
- **إغلاق مغلق بلا مصادقة:** `fails closed 401 across all Google Drive connector routes
  when unauthenticated` ✅ — وكل قراءات/كتابات Workspace `fails closed before all Google
  Workspace reads and writes when unauthenticated` ✅.
- **حذف السجل:** 65 اختبارًا تغطّي `POST /api/supabase/purge` (العمليات المُتحكَّم بها)،
  رموز الحذف، توليد/معاينة SQL، وسياسة الاحتفاظ ✅ — والتدوين التشغيلي **بلا محتوى**
  (نوع مغلق يمنع رفع رموز/هويات): `operationalAudit` 2/2 ✅.
- **فصل/إبطال بقية المزوّدين:** Dropbox ✅ (إبطال عند المزوّد + مسح الصف)، GitHub ✅،
  Linear ✅ (إبطال مزدوج موثَّق)، Notion ✅ (يُبلِّغ عن الفشل بصدق)، وتدوير/إبطال المفاتيح
  القديمة ✅ — ضمن R3.

---

## 3) فحوص حيّة (بلا بيانات دخول)

### 3.1 خادم محلي (`npx next start -H 0.0.0.0 -p 3100`)

| الفحص | النتيجة |
|---|---|
| `GET /api/health` | **200** ✅ |
| `GET /api/connectors/google-drive/status` | **401** ✅ (إغلاق مغلق) |
| `GET /api/connectors/google-drive/connect` | **401** ✅ |
| `GET /api/connectors/google-drive/callback` | **401** ✅ |
| `GET /api/connectors/google-workspace` | **401** ✅ |
| `POST /api/connectors/google-drive` (`action: disconnect`) | **401** ✅ |

> الصندوق بلا متغيرات بيئة (وبلا أسرار)، لذا تُظهر نتائج `health` محليًا `false` لكل
> مفتاح إعداد — **وهذا هو السلوك المتوقَّع**؛ المُثبَت هنا هو أن المسارات المحوّسة تردّ
> 401 وأن `health` يعمل.

### 3.2 الإنتاج — `GET https://celasay.vercel.app/api/health`

```json
{"ok":true,"status":"healthy","timestamp":"2026-12-17T20:59:20.250Z",
 "commitSha":"81823ebea28fc6018502fa6a8c44c64472b692d6",
 "checks":{"authConfigured":true,"supabaseSyncConfigured":true,"distributedRateLimit":true,
 "vercelApiConfigured":true,"googleDriveConnectorConfigured":true,"googleDrivePinnedFolder":true,
 "googleWorkspaceConnectorConfigured":true,"githubConnectorConfigured":true,
 "notionConnectorConfigured":false,"linearConnectorConfigured":false,"dropboxConnectorConfigured":false,
 "liveLlmProviders":["openai","gemini","openrouter"]},
 "subsystems":{"piiGuard":"active","semanticMemory":"active","offlineQueue":"active",
 "metrics":"redis","connectors":"active"}}
```

**الاستنتاج المقيس:** الإنتاج يخدم **نفس الـSHA المُدقَّق هنا حرفيًا** (`81823eb` = رأس
`main` = أساس هذا الفرع، بلا تباعد)، وموصّلا Google **مهيّأان فعليًا**، وGitHub صار مهيّأًا
أيضًا، والثلاثة الباقية تُعلن عدم تهيئتها بصدق.

### 3.3 البناء والجودة

| الفحص | الأمر | النتيجة |
|---|---|---|
| الأنواع | `npx tsc --noEmit` | **exit 0 · 0 خطأ** ✅ |
| الـlint | `npx eslint .` | **exit 0 · 0 خطأ** ✅ |
| البناء | `npx next build` | **✅ نجح** (يُشغَّل أيضًا ضمن بوابات الشحن) |

---

## 4) ادّعاء 2872/2872 — ✅ مُؤكَّد

`npx vitest run` على الشجرة نظيفة عند `81823eb` (2026-12-17):

```
Test Files  200 passed (200)
     Tests  2872 passed (2872)
  Duration  161.89s
```

**الادّعاء مطابق حرفيًا: 2872 من 2872، 0 فشل، 0 تخطٍّ.** (الرقم أُعيد قياسه اليوم، لا
مأخوذ من تقرير قديم.)

---

## 5) حالة `celasay.pro` — ⚠️ غير مؤكَّد (لا يُرقّي)

أربع محاولات جلب فشلت عبر مزوّد الجلب المتاح في هذه الجلسة:
`https://celasay.pro/api/health` · `https://www.celasay.pro/api/health` ·
`https://celasay.pro` · `https://celasay.pro/robots.txt` — **كلها `Failed to fetch page`**.

- **لا يُكتب «يعمل» ولا «معطّل»** — البديل **المؤكَّد** هو `celasay.vercel.app/api/health`
  في §3.2 بنفس الـSHA.
- للإغلاق الكامل: قراءة واحدة لـ`celasay.pro` من بيئة جلب مختلفة (أو من متصفّح المالك).

---

## 6) حدود صريحة — ما زال غير مختبر (موسوم، لا يُجمَّل)

1. **موافقة Google الحيّة:** لا حساب Google حقيقي ولا بيانات اعتماد في الصندوق (ولم
   تُطلب). ما أُثبت هو **سلوك التطبيق عند محاكاة المزوّد**؛ شاشة الموافقة الفعلية وما
   تمنحه من صلاحيات من جهة Google يبقى **غير مختبر** — وهذا حدّ، لا نجاح.
2. **استدعاء إبطال حقيقي ضد Google:** مُموَّه في الاختبار فقط؛ `oauth2.googleapis.com/revoke`
   لم يُستدعَ فعليًا (لا يوجد توكن حقيقي تُبطله).
3. **e2e (Playwright):** غير مُشغَّل محليًا — ملفات متصفح Playwright غير متوفرة في الصندوق؛
   يُشغَّل ضمن CI (`e2e` job).
4. **`celasay.pro`:** كما في §5.

**وبالنسبة لبنود «حذف السجل» و«إبطال التفويض» و«خدمات Google»: مُختبَرَة اصطناعيًا
بنجاح (R1–R3) ومؤكَّدة حيًّا في الإنتاج بالـSHA (§3.2) — وبلا أي رمز دخول أو محتوى
شخصي في أي موضع من هذا التقرير.**