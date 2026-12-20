# مواصفة الموجة 1 وخطة اختباراتها — بوابة نطاق fail-closed لفهرسة Drive

- **التاريخ:** 2026-12-20 (UTC)
- **الفرع:** `arena/8ce2f36d-celasay` · **نقطة الانطلاق:** `c086e30` (يتضمّن الموجة 0 مُطبَّقة)
- **المرجع:** [`GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md`](GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md) §4 الموجة 1 · [`GOOGLE-DRIVE-WAVE0-CHECKLIST-AR.md`](GOOGLE-DRIVE-WAVE0-CHECKLIST-AR.md) §6
- **الطبيعة:** **مواصفة قبل التنفيذ** — لا كود إنتاج ولا اختبارات جديدة في هذا الالتزام؛ الخطة هنا هي ما يُراجَع ثم يُنفَّذ في التزام تالٍ.
- **القرار المركزي:** الفرق الحقيقي بين «معروض» و«مُنفَّذ» — `record.scope` اليوم يُعرض فقط ولا يمنع شيئًا. الموجة 1 تجعل الفهرسة الدلالية (`index-drive`) **تفشل مغلقة** حين تغيب صلاحية البيانات الوصفية، وتُظهر للمستخدم سبب الرفض وخطوة الإصلاح.

---

## 0) الخلاصة في جدول

| الملف | التغيير | سلوك الإنتاج |
|---|---|---|
| `src/lib/driveScopePolicy.ts` (جديد) | 4 دوال نقية تقرأ نص المنحة المخزّن | لا (دوال نقية، بلا `process.env`) |
| `src/app/api/connectors/google-drive/route.ts` | حارس `409` قبل أي نداء Drive في `index-drive` + `requiresReconsent` في استجابة `GET` المتصلة | نعم: رفض صريح بدل فهرسة صامتة بلا نطاق وصفي |
| `src/components/ConnectorsModal.tsx` | وسم صادق عند نقص النطاق + رابط إعادة ربط + رسالة `409` | نعم (نصوص وحالة واجهة فقط) |
| `tests/driveScopePolicy.test.ts` (جديد) | 6 تصريحات `it()` | لا |
| `tests/driveIndexRoute.test.ts` | تحديث stub + 3 تصريحات | لا |
| `tests/connectorsModal.test.tsx` | توسعة `installFetch` + 3 تصريحات | لا |
| التقارير والعدّادات | `2189 → **2201**` تصريحًا، `208 → **209**` ملفات (يُقاس بعد التطبيق) | لا |

**ما لا تلمسه الموجة 1 إطلاقًا:** `/status` ومفاتيحه المقفلة (`tests/googleDriveStatus.test.ts:191-193`)، مسار `sync` و`sync-project`، مسار `?indexSearch=`، `/api/health`، الترحيلات (16/20 كما هي)، متغيّرات البيئة (`0` قراءة `process.env` جديدة)، عدد المسارات (`41`)، أدوات `tools/*.py` (`85`)، أي اعتماد جديد في `package.json`.

---

## 1) قرارات النطاق (ولماذا)

1. **البوابة على `index-drive` وحدها.** `sync` و`sync-project` يعملان بـ`drive.file` وحده وهذا سلوكهما المشروع (رفع ملفات أنشأها التطبيق داخل مجلده). `?listFiles=1` أيضًا لا يُبوَّب: `drive.file` يسمح بقراءة بيانات ملفات أنشأها التطبيق. البند الذي **يفرض** النطاق الوصفي هو الفهرسة الدلالية التي تقرأ قائمة مجلد العمل كبيانات وصفية — وهذا نصّ الخطة §4.
2. **رمز `409` بنفس نمط `google-workspace/route.ts:144-152`** (`insufficient-google-scope` + `reconnectUrl`). لا `403` ولا `502`: الرفض هنا «حالة تحتاج ربطًا/موافقة» لا «خطأ خادم».
3. **`requiresReconsent` في `GET /api/connectors/google-drive` فقط** (استجابة السجل المتصل، السطور 124–139) — لا في `/status` لأن مفاتيحه مقفلة باختبار وتُقارَن بموصلات dropbox/github/linear/notion (`tests/repoConsistency.test.ts:758-762`). لا اختبار يقفل مفاتيح `GET` الحالي.
4. **العميل لا يستورد وحدة السياسة.** `driveScopePolicy.ts` يستورد من `@/lib/googleDriveConnector` (سلسلة خادمية فيها `node:crypto`)، و`ConnectorsModal.tsx` ملف `'use client'`. الواجهة تقرأ `requiresReconsent` من استجابة الخادم فقط، وتبني رابط إعادة الربط ثابتًا `/api/connectors/google-drive/connect` (نفس رابط زر الربط القائم سطر ~992؛ لا `href` من قيمة يرسلها الخادم).
5. **`reconnectUrl` قيمة ثابتة** `/api/connectors/google-drive/connect` — هو المسار الذي يبني `GOOGLE_DRIVE_OAUTH_SCOPES` كاملة ويطلب `prompt=consent` (سطر 83–101 في `callback/route.ts`).
6. **لا ترقية صامتة ولا «فهم أوسع»:** منحة `https://www.googleapis.com/auth/drive` (الكامل) لا تُعامَل كأنها تمنح النطاق الوصفي — قائمة سماح مغلقة بالـURI الحرفي فقط. هذا مقصود: `drive.readonly` وأي توسيع آخر قرار مالك صريح (`docs/OWNERSHIP-AND-COMMERCIAL-USE-AR.md:36-45`).
7. **لا حذف لصفّ الموصل عند الرفض، ولا مسّ للتوكن.** الرفض قبل أي نداء Drive (`ensureWorkspaceFolder` وما بعده) وقبل أي كتابة.

---

## 2) عقد `src/lib/driveScopePolicy.ts` (ملف جديد)

```ts
import { GOOGLE_DRIVE_METADATA_SCOPE, GOOGLE_DRIVE_SCOPE } from '@/lib/googleDriveConnector';

/** يفصل نص `user_connectors.scope` على أي فراغ (نفس شكل Google). القيمة غير النصّية = مجموعة فارغة. */
export function splitGrantedScopes(scope: string): Set<string> {
  return new Set(String(scope ?? '').split(/\s+/).map((item) => item.trim()).filter(Boolean));
}

export type DriveScopeMode = 'metadata' | 'file-only' | 'none';

/** 'metadata' إن مُنح drive.metadata.readonly فعلًا؛ 'file-only' إن مُنح drive.file وحده؛ 'none' لأي شيء آخر. */
export function driveScopeMode(scope: string): DriveScopeMode {
  const granted = splitGrantedScopes(scope);
  if (granted.has(GOOGLE_DRIVE_METADATA_SCOPE)) return 'metadata';
  if (granted.has(GOOGLE_DRIVE_SCOPE)) return 'file-only';
  return 'none';
}

/** تفويض صريح لعملية قراءة البيانات الوصفية؛ المفتاح الافتراضي رفض. */
export function allowsDriveMetadataRead(scope: string): boolean {
  return driveScopeMode(scope) === 'metadata';
}

/** true حين تغيب صلاحية البيانات الوصفية عن المنحة المخزّنة (إعادة ربط واحدة تلزم). */
export function driveMetadataRequired(scope: string): boolean {
  return !allowsDriveMetadataRead(scope);
}
```

| المنحة المخزّنة | `driveScopeMode` | `allowsDriveMetadataRead` | `driveMetadataRequired` |
|---|---|---|---|
| `drive.file` + `drive.metadata.readonly` | `'metadata'` | `true` | `false` |
| `drive.metadata.readonly` وحدها (غير قابلة للإنتاج بمسار OAuth عندنا؛ مذكورة للاكتمال) | `'metadata'` | `true` | `false` |
| `drive.file` وحدها (الروابط القائمة قبل التوسيع) | `'file-only'` | `false` | `true` |
| فراغ، مسافات، اسم مختصر `drive.file`، بادئة/لاحقة زائدة، اختلاف حالة، `/auth/drive` الكامل، قيمة عشوائية | `'none'` | `false` | `true` |

**قواعد الفشل المغلق (مثبَّتة باختبار):** التطابق على **الـURI الحرفي الكامل** كعنصر منفصل بعد الفصل على الفراغات؛ حساس لحالة الأحرف؛ لا `includes` ولا بادئات؛ الفصل يقبل مسافات متعددة/أسطر/تبويبات ويتجاهل التكرار. `splitGrantedScopes` مكرّر عمدًا عن `splitGoogleScopes` في `googleWorkspaceConnector.ts:30` لتفادي استيراد وحدة نطاقات Workspace كاملة في سياسة Drive؛ نسخة أصغر محلية أوضح من اقتران غير لازم.

**لماذا هاتان الدالتان مستخدمتان فعلًا (لا تصدير ميت → لا تحذير lint):** `allowsDriveMetadataRead` في حارس `POST` (الفقرة 3.1)، `driveMetadataRequired` في استجابة `GET` (الفقرة 3.2)، `driveScopeMode` و`splitGrantedScopes` تُستدعى داخليًا وتبقى مُصدَّرة للاختبار.

---

## 3) تعديلات الخادم — `src/app/api/connectors/google-drive/route.ts`

**الاستيراد (بعد كتلة `@/lib/googleDriveConnector` سطر ~23–31):**
```ts
import { allowsDriveMetadataRead, driveMetadataRequired } from '@/lib/driveScopePolicy';
```

### 3.1 `POST` فعل `index-drive` — الحارس قبل أي نداء Drive

**الموضع الحرفي:** داخل `if (body.action === 'index-drive')` بعد كتلة `if (!resolved) { … 404 … }` (تنتهي سطر 398) **وقبل** `const folder = await ensureWorkspaceFolder(` (سطر 400).

```ts
      if (!allowsDriveMetadataRead(resolved.record.scope)) {
        operationalAudit({
          component: 'google-drive',
          action: 'drive-indexed',
          outcome: 'denied',
        });
        return finish(
          NextResponse.json(
            {
              ok: false,
              connected: true,
              error: 'drive-metadata-scope-required',
              reconnectUrl: '/api/connectors/google-drive/connect',
            },
            { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
          )
        );
      }
```
- **تسجيل التدقيق:** `outcome: 'denied'` بدل `'failed'` في نص الخطة — `AuditOutcome` في `operationalAudit.ts:21` يحمل `'denied'` أصلًا، وهو يميّز «رفض سياسة» عن «فشل مزوّد». لا قيمة جديدة ولا نوع جديد.
- **`Cache-Control: private, no-store`** على `409` اتباعًا لبقية استجابات المسار (سطور 62/81/98/137) ولمسار `google-workspace` (`privateJson`).
- **الأثر على الاستدعاءات:** `resolveValidDriveAccessToken` قد يجدّد الرمز (نداء `oauth2.googleapis.com/token`) — هذا مقبول ومتوقّع؛ الممنوع هو أي نداء `drive/v3/files` أو `upload/drive/v3/files`، والباب يُغلق قبل `ensureWorkspaceFolder` وقبل `listDriveWorkspaceFiles` وقبل `indexDriveFiles`.
- **`404 google-drive-not-connected`** يبقى كما هو لمن لا سجل له (الترتيب: لا سجل → 404، سجل بلا نطاق → 409).

### 3.2 `GET` — حقل `requiresReconsent` في استجابة السجل المتصل

داخل الاستجابة التي تعيد `connected: true` (السطور 124–139)، بجوار `scope`:

```ts
          scope: record.scope || GOOGLE_DRIVE_SCOPE,
          requiresReconsent: driveMetadataRequired(record.scope),
```
- **حقل إضافي فقط.** لا تغيير لـ`scope` المعروض ولا لبقية المفاتيح؛ فرع `!record` (سطور 88–101) وفرع `?indexSearch=` (سطور 70–84) يبقيان بلا الحقل.
- **قيمة `record.scope` المخزّنة هي المصدر** (لا `GOOGLE_DRIVE_SCOPE` البديل المستخدم للعرض): سجل قديم بلا نطاق نصّي (`''`) يعطي `requiresReconsent: true` — فشل مغلق.
- **`status/route.ts` لا يُلمس.**

**حدّ معروف ومُعلن:** `resolveValidDriveAccessToken` (سطور 412–425 من `googleDriveConnector.ts`) يكتب النطاق المجدَّد `refreshed.scope || record.scope` في الصف، لكنه يعيد `record` **قبل التحديث** في هذه الاستجابة. لو وسّع Google المنحة في ردّ التجديد وحده (لا يحدث عبر مسار `connect` عندنا لأن `callback/route.ts:95-101` يدمج `tokens.scope` ويخزّنه فورًا)، فالبوابة تقرأ النطاق القديم وتفشل مغلقة، والطلب التالي يقرأ الصف المحدَّث فينجح. سلوك آمن ومقصود؛ لا يُعدَّل في الموجة 1.

---

## 4) تعديلات الواجهة — `src/components/ConnectorsModal.tsx`

1. **النوع (سطور 77–86):** أضف حقلًا واحدًا:
   ```ts
   interface GoogleDriveData {
     …
     requiresReconsent?: boolean;
   }
   ```
2. **قيمة مشتقّة داخل المكوّن (قبل `return (` سطر 659):**
   ```ts
   const driveNeedsReconsent = Boolean(driveData?.connected && driveData?.requiresReconsent);
   ```
   غياب الحقل في أي mock قديم = `undefined` = `false` → لا اختبار قائم يتأثر.
3. **وسم البطاقة (سطور 888–894):** بدل الوسم الثابت:
   ```tsx
   {driveData?.connected
     ? driveNeedsReconsent
       ? lang === 'ar'
         ? 'Google Drive — متصل (نطاق وصفي ناقص؛ أعد الربط مرة واحدة)'
         : 'Google Drive — Connected (metadata scope missing — reconnect once)'
       : lang === 'ar'
       ? 'Google Drive — متصل (drive.file + metadata.readonly)'
       : 'Google Drive — Connected (drive.file + metadata.readonly)'
     : lang === 'ar'
     ? 'Google Drive — تكامل بموافقة تدريجية (drive.file)'
     : 'Google Drive — Incremental Consent (drive.file)'}
   ```
4. **رابط إعادة الربط (داخل `div` الأزرار سطور 918–1002، يُعرض فقط مع `driveNeedsReconsent`):**
   ```tsx
   {driveNeedsReconsent && (
     <a
       href="/api/connectors/google-drive/connect"
       data-testid="drive-reconnect"
       className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
     >
       <HardDrive className="w-3.5 h-3.5" />
       <span>
         {lang === 'ar' ? 'إعادة ربط Drive (لتفعيل الفهرسة)' : 'Reconnect Drive (enable indexing)'}
       </span>
     </a>
   )}
   ```
   زر «فهرسة Drive» **لا يُعطَّل** محليًا: الخادم مصدر الحقيقة، والرفض يظهر برسالته الصريحة. (تعطيله في الواجهة كان سيعتمد على قراءة قديمة للسجل.)
5. **معالجة `409` في `handleIndexDrive` (سطور 434–482):** وسّع النوع المحلي للجسم بـ`error?: string; reconnectUrl?: string`، وأضف فرعًا **قبل** الفرع العام `else`:
   ```ts
   } else if (res.status === 409 && data?.error === 'drive-metadata-scope-required') {
     setDriveData((prev) => (prev ? { ...prev, requiresReconsent: true } : prev));
     setDriveError(
       lang === 'ar'
         ? 'الفهرسة تحتاج نطاق drive.metadata.readonly — أعد ربط Drive مرة واحدة'
         : 'Indexing needs the drive.metadata.readonly scope — reconnect Drive once'
     );
   } else {
     …
   }
   ```
   تحديث `requiresReconsent` محليًا يُظهر رابط إعادة الربط والوسم الصادق فورًا بلا انتظار تحديث الصفحة.
6. **لا نصوص فيها كلمة `arena`** (يحرص `tests/branding.test.ts` على `/arena/i` في نصوص الموصلات — النصوص أعلاه لا تحتويها).

---

## 5) خطة الاختبارات — 12 تصريحًا جديدًا

> لا `it.each` في الاختبارات الجديدة (يبقى المعلَن = المنفَّذ عدًّا). لا قيم تشبه أسرارًا: أعد استخدام القيم المُعفاة القائمة فقط (`'fresh-access-token'` في `driveIndexRoute.test.ts` مُعفاة بـ`tools/secret-waivers.tsv:136`؛ لا تكتب `access_token: '…'` جديدًا ولا أي `name = 'literal'` باسم يحوي `token|secret|api_key|password|credential` — يمسكه `tools/auto_ship.py`).
>
> **العدّ المتوقع:** `2189 + 6 + 3 + 3 = **2201**` تصريحًا، وملفات الاختبار `208 → 209` (ملف جديد واحد). **يُقاس بعد التطبيق** بأمر `node tools/readinessScore.mjs --json` ولا يُعتمد على الحساب اليدوي وحده.

### 5.1 `tests/driveScopePolicy.test.ts` (جديد — 6 اختبارات)

| # | العنوان | يثبّت |
|---|---|---|
| 1 | `reports metadata mode for a grant carrying drive.metadata.readonly, with or without drive.file` | النطاقان معًا → `'metadata'`؛ الوصفي وحده → `'metadata'` |
| 2 | `reports file-only for drive.file alone and none for empty, whitespace, or unrelated scopes` | `'file-only'` ثم `'none'` لـ`''`، مسافات، `'read:user'` |
| 3 | `splits the stored scope on any whitespace run and ignores duplicates and unknown tokens` | `splitGrantedScopes(' a  b\nb\tc ')` = `Set(['a','b','c'])` |
| 4 | `fails closed: short names, prefixes, suffixes and case variants of the metadata scope are not accepted` | `'drive.metadata.readonly'` المختصر، URI بلاحقة/بادئة، حالة مختلفة، و`https://www.googleapis.com/auth/drive` الكامل → ليست `'metadata'` |
| 5 | `allowsDriveMetadataRead is true only in metadata mode` | الرفض الافتراضي لكل ما ليس `'metadata'` |
| 6 | `driveMetadataRequired mirrors the absence of the metadata scope` | `true` لـ`file-only`/`none`، `false` عند وجود الوصفي |

### 5.2 `tests/driveIndexRoute.test.ts` (تعديل stub + 3 اختبارات)

**أولًا — تحديث `stubDrive` (السطور 22–90):**
- `scope: 'drive.file'` (سطر 38) → `` scope: opts.scope ?? `${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE}` `` مع استيراد الثابتين من `@/lib/googleDriveConnector`. **إلزامي**: المختصر `'drive.file'` ليس الـURI الذي تعيده Google ولا يقبله `splitGrantedScopes`، وبدونه تنكسر الاختبارات الثلاثة القائمة بعد البوابة.
- أضف `scope?: string` إلى خيارات `stubDrive`، وأضف `driveCalls: string[]` إلى `Captured` (تُسجَّل كل `url` تحتوي `googleapis.com/drive` أو `upload/drive`).

| # | العنوان | يثبّت |
|---|---|---|
| 7 | `index-drive refuses a drive.file-only grant with 409 drive-metadata-scope-required before any Drive call` | `stubDrive({ scope: GOOGLE_DRIVE_SCOPE })` + `drivePost(post({ action: 'index-drive' }))` → `409`؛ الجسم `{ ok:false, connected:true, error:'drive-metadata-scope-required', reconnectUrl:'/api/connectors/google-drive/connect' }`؛ ترويسة `Cache-Control` تحوي `private, no-store`؛ `captured.driveCalls` فارغ؛ `captured.upserts` فارغ؛ وسجل `console.info` (spy يُستعاد صراحةً — `afterEach` هنا لا يستدعي `restoreAllMocks`) يحوي حدثًا بـ`"action":"drive-indexed"` و`"outcome":"denied"` |
| 8 | `GET reports requiresReconsent:true for a drive.file-only grant and keeps the stored scope visible` | `stubDrive({ scope: GOOGLE_DRIVE_SCOPE })` + `driveGet(authed('…/api/connectors/google-drive'))` → `200`، `requiresReconsent === true`، `scope === GOOGLE_DRIVE_SCOPE`، `connected === true`، وبلا أي نداء Drive (الـ`GET` بلا `listFiles` لا يجدّد ولا يسرد) |
| 9 | `GET reports requiresReconsent:false once drive.metadata.readonly is granted` | `stubDrive()` الافتراضي (النطاقان) → `requiresReconsent === false` |

- الاختبارات الخمسة القائمة تبقى بأسمائها ومتوقعّاتها؛ الأخرى (`indexSearch`، رفض 401) لا تمرّ بالبوابة أصلًا.

### 5.3 `tests/connectorsModal.test.tsx` (توسعة + 3 اختبارات)

**توسعة `installFetch` (سطور 53–68) — متوافقة رجعيًا:**
```ts
function installFetch(
  routes: Record<string, unknown> = {},
  statuses: Record<string, number> = {}
) {
  …
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    const status = statuses[`${method} ${url}`] ?? 200;
    return {
      ok: status < 400,
      status,
      json: async () => (key ? routes[key] : {}),
    } as unknown as Response;
  …
}
```
الاستدعاءات القائمة (`installFetch(routes)`) بلا تغيير. حالة `409` تُحدَّد بالمفتاح الحرفي `'POST /api/connectors/google-drive'` فلا تتأثر طلبات `GET` الأولية.

| # | العنوان | يثبّت |
|---|---|---|
| 10 | `labels the Drive card as needing one reconnect when the status reports requiresReconsent` | `installFetch({ ...CONNECTED, '/api/connectors/google-drive': { ok:true, connected:true, requiresReconsent:true } })` → نص الحوار يحوي «reconnect once» و`drive-reconnect` موجود برابط `href` = `/api/connectors/google-drive/connect` |
| 11 | `keeps the connected label when requiresReconsent is absent from the status payload` | `CONNECTED` الافتراضي (بلا الحقل) → النص يحوي `Connected (drive.file + metadata.readonly)` ولا يحوي `reconnect once` ولا عنصر `drive-reconnect` |
| 12 | `surfaces the 409 drive-metadata-scope-required from index-drive with a reconnect instruction` | `installFetch({ ...CONNECTED, '/api/connectors/google-drive?listFiles=1': { ok:true, connected:true, configured:true }, '/api/connectors/google-drive': { ok:false, connected:true, error:'drive-metadata-scope-required', reconnectUrl:'/api/connectors/google-drive/connect' } }, { 'POST /api/connectors/google-drive': 409 })` — المفتاح الأخصّ أولًا كي يبقى مسح العرض `200` — ثم `fireEvent.click(screen.getByTestId('drive-index'))` → النص يحوي `Indexing needs the drive.metadata.readonly scope` ويظهر `drive-reconnect` |

- `tests/driveProjectRoute.test.ts:41` (`scope: 'drive.file'`) **يبقى كما هو**: `sync-project` غير مبوَّب، وتركه على صيغته القديمة يثبّت أن البوابة لا تتسرّب إلى مسارات `drive.file`.
- `tests/googleDriveConnector.test.ts` لا يتغيّر: خطوته 4 تقرأ `GET` بمنحة `GOOGLE_DRIVE_SCOPE` فقط فيصبح `requiresReconsent: true`، ولا تأكيد فيها ينكسر (تتحقق من غياب الرموز لا من قائمة المفاتيح)؛ وخطوة 5 (`sync`) تبقى ناجحة لأنها غير مبوَّبة.

---

## 6) العدّادات والتقارير التي تتحرك مع الاختبارات (قاعدة إلزامية)

1. **`docs/VERIFICATION-REPORT-2026-12-12-AR.md` السطر 347** — أضف قيدًا مؤرَّخًا داخل الخلية (نمط السجل القائم، بلا مسّ الأرقام القديمة):
   «… = **2189** قبل الموجة 1 (بوابة نطاق Drive fail-closed في جلسة 2026-12-20): +12 تصريحًا — 6 في `tests/driveScopePolicy.test.ts` (سياسة النطاق النقية)، و3 في `tests/driveIndexRoute.test.ts` (رفض 409 قبل أي نداء Drive + `requiresReconsent` في `GET`)، و3 في `tests/connectorsModal.test.tsx` (وسم إعادة الربط + رسالة 409)».
   وحدِّث جملة العدّاد الختامية (سطر 355) من 2189 إلى **2201** بنفس القيد. الحارس `tests/test_verification_report_guard.py` يفشل قبل ذلك لأن `**2201**` غائب.
2. **`python3 tools/agent_system_review.py`** (يكتب `docs/AGENT-SYSTEM-REVIEW-2027.md`، ليس في `precommit`): صف «تقييم مستمر…» يُعاد توليده بـ`2201 حالة اختبار معلنة في 209 ملف`، و`tests/liveDocNumbers.test.ts:124-131` يشترط `في 209 ملف` بعد إضافة الملف الجديد. يُشغَّل بعد إضافة الاختبارات وقبل `precommit`.
3. **`node tools/precommit.mjs`** — يعيد كتابة كتلة README (2189→2201، 208→209)، و`docs/STATE-DOSSIER-AR.md` (يعدّ ملفات/أسطر `tests/`)، و`src/data/nexusMap.json` (المساران الجديدان `src/lib/driveScopePolicy.ts` و`tests/driveScopePolicy.test.ts` يزيدان `github`، والمستند الجديد يزيد `drive`)، و`docs/assets/nation-map.svg`. **لا تحرّر أيًّا منها يدويًا.**
4. **`npm run eval:retrieval`** بعد آخر تعديل نصّي وقبل الدفع: ملفان نصّيان جديدان (`driveScopePolicy.ts` + اختباره) يحرّكان `corpus.files` و`corpus.sha256`. (هذا المستند نفسه أضاف ملفًا عند شحنه؛ العدّ الفعلي يُقرأ من ناتج الأمر.)
5. **لا حركة متوقّعة:** المسارات (`41`)، `tools/*.py` (`85`)، الترحيلات (`16/20`)، سجل التنازلات (`124` — ما لم تُضف قيمة جديدة، وهو ممنوع هنا)، مفاتيح `/status` (`5` موصلات).

---

## 7) الفروق عن نصّ الخطة (تُراجَع هنا قبل التنفيذ)

| الخطة §4 الموجة 1 | المواصفة هنا | السبب |
|---|---|---|
| `outcome: 'failed'` في تدقيق الرفض | `outcome: 'denied'` | القيمة موجودة في النوع المقيّد وتفرّق الرفض عن فشل المزوّد |
| «اختبار جديد» (مفرد) في `driveIndexRoute` + اختبار واحد للدالة | 6 + 3 + 3 = 12 تصريحًا موزّعة بجدول | تغطية العقد كاملًا (رفض، قبول، حدود، واجهة) مع عدّ صريح للتقرير المؤرَّخ |
| `requiresReconsent` «اختياري» في `GET` | **مطلوب** في استجابة السجل المتصل | بدونه لا يمكن للواجهة أن تقول الحقيقة بعد الرفض دون انتظار `409` |
| — | إضافة `drive-reconnect` ورابطه + تحديث الحالة محليًا عند `409` | الواجهة كانت ستُظهر خطأً عامًّا «Indexing failed» مبدِّدًا للسبب |
| — | `Cache-Control: private, no-store` على `409` صراحةً | اتساق مع بقية استجابات المسار و`privateJson` |

---

## 8) البوابات وترتيب التنفيذ (حرفيًا)

```sh
# 1) نفّذ الملفات الستة أعلاه (ملف جديد + 4 تعديلات + مستندان لم يُلمسا)
# 2) اختبارات الوحدة المستهدفة
npx vitest run tests/driveScopePolicy.test.ts tests/driveIndexRoute.test.ts \
  tests/googleDriveConnector.test.ts tests/driveProjectRoute.test.ts \
  tests/googleDriveStatus.test.ts tests/connectorsModal.test.tsx
npm run lint && npm run typecheck            # lint = 0 errors / 0 warnings

# 3) العدّادات: التقرير المؤرَّخ ثم مراجعة نظام الوكلاء ثم المولَّدات
python3 -m unittest tests.test_verification_report_guard
python3 tools/agent_system_review.py         # 2201 / 209 في docs/AGENT-SYSTEM-REVIEW-2027.md
node tools/precommit.mjs

# 4) بصمة corpus ثم البوابات
npm run eval:retrieval
npm run gate -- --fast                       # 4/4
npm run gate                                 # 29/29

# 5) الشحن المُلزم
npm run ship -- --msg "fix(google-drive): fail closed when indexing without metadata scope"
```

**رسالة الالتزام:** `fix(google-drive): fail closed when indexing without metadata scope` (نمط Conventional Commits؛ `deps(...)` مرفوضة).

---

## 9) قائمة القبول + جدول الفشل ← الإصلاح

- [ ] `driveScopePolicy.ts` جديدة، بلا `process.env`، وكل مصدَّراتها مستخدمة (lint 0 تحذيرات).
- [ ] `index-drive` بمنحة `drive.file` وحدها: `409` + `error` + `reconnectUrl` + `no-store`، وصفر نداءات `drive/v3/files` أو `upload/drive`.
- [ ] `index-drive` بمنحة النطاقين: `200` كما قبل (الاختباران القائمان يمرّان بعد تحديث الـstub).
- [ ] `sync` و`sync-project` و`?listFiles=1` و`?indexSearch=` و`/status` بلا أي تغيير سلوك أو مفاتيح.
- [ ] `GET` المتصل يحمل `requiresReconsent` (true لـ`drive.file` وحدها، false للنطاقين)، وفرعا `!record` و`indexSearch` بلا الحقل.
- [ ] `ConnectorsModal`: وسم إعادة الربط + `drive-reconnect` عند `requiresReconsent`، والوسم القديم عند غيابه، ورسالة `409` الصريحة.
- [ ] `node tools/readinessScore.mjs --json`: `tests = 2201`، ملفات `209` — والعدد المقيس هو المثبَّت في التقرير المؤرَّخ (لا الحساب اليدوي).
- [ ] `python3 tools/agent_system_review.py --no-write` أخضر؛ صف التقييم يقول `2201 … في 209`.
- [ ] `node tools/precommit.mjs --check` = «generated artefacts are current»؛ `npm run eval:retrieval:check` أخضر.
- [ ] `python3 tools/secret_waiver_audit.py`: `124 waivers … ledger is current` (بلا قيم جديدة).
- [ ] `npm run gate` 29/29 ثم `SHIP_RECEIPT` بحالة `pushed`، وCI على الالتزام: `verify (24)`، `verify (26)`، `e2e`، `attestation` خضراء **بلا annotations**.

| الفشل | السبب | الإصلاح |
|---|---|---|
| الاختبارات الثلاثة القائمة في `driveIndexRoute` تفشل بـ409 | الـstub ما زال `scope: 'drive.file'` المختصر | حدِّثه إلى URI الكاملين (5.2) — لا تُرخِ البوابة |
| `test_declared_test_count_matches_readiness_counting` يفشل | التقرير المؤرَّخ لم يُحدَّث | أضف القيد المؤرَّخ و**2201** في سطر 347 + جملة الختام |
| `liveDocNumbers` يفشل: «evaluation row… في 208» | `docs/AGENT-SYSTEM-REVIEW-2027.md` لم يُولَّد | `python3 tools/agent_system_review.py` |
| `auto_ship` يرفض قيمة في اختبار جديد | قيمة حرفية باسم يحوي `token/secret/…` | أعد استخدام القيم المُعفاة القائمة؛ لا waiver جديد |
| `lint` تحذير «… is defined but never used» | تصدير/استيراد غير مستخدم | استخدم `driveMetadataRequired` في `GET` أو احذف الاستيراد |
| `nexus check` يفشل | ملف جديد بلا خريطة | `python3 tools/nexus_map.py --write` (أو `node tools/precommit.mjs`) |
| `verify:python` أو `repoConsistency` يفشل بعد `agent_system_review` | تاريخ/فرع في الترويسة | التوليد يكتب التاريخ الحالي والفرع؛ لا تحرّر يدويًا |

---

## 10) التراجع

- **قبل الدفع:** `git checkout -- .` والعودة إلى `c086e30` النظيف (الشجرة كانت نظيفة قبل الموجة).
- **بعد الدفع:** `git revert --no-edit <wave1_sha>` على الفرع وحده (لا `force-push`). التزام التراجع يعيد الاختبارات والـstub والتقرير المؤرَّخ (2201 → 2189) معًا؛ ثم `node tools/precommit.mjs && npm run eval:retrieval && npm run ship -- --msg "revert: fix(google-drive) metadata-scope gate"`. البصمة تعود إلى قيمة ما قبل الموجة لأن `docs/evidence/` مستثنى من الـcorpus.
- **بعد الدمج على `main` (بيد المالك):** إن أزعج `409` مستخدمًا قديمًا، الخيار الأسرع ليس إلغاء البوابة بل إعادة ربط واحدة (`GET /api/connectors/google-drive/connect`)؛ لا يُعاد أي إعداد Google Cloud لأن النطاقين كانا يُطلبان قبل الموجة 0 أصلًا (`googleDriveConnector.ts:38`).
- **لا أثر على البيانات:** البوابة تقرأ وتقرّر فقط قبل أي كتابة Drive أو Supabase.

---

## 11) حدود صدق هذه الموجة (ما لا تدّعيه)

- **لا تختبر موافقة Google الحيّة:** لا حساب حقيقي في الشجرة؛ ما يُثبَت سلوك التطبيق عند ردود Google المُحاكاة. التحقق الفعلي من النطاق المقيَّد لدى Google يبقى إجراء لوحة المالك (الخطة §7).
- **لا تحرس سطح المحتوى:** منع `alt=media`/`files.export`/`webContentLink`/`NEXT_PUBLIC_*DRIVE*TOKEN` هو الموجة 4 (`tools/driveScopeGuard.mjs`) وليس هنا.
- **لا تعالج `invalid_grant`** (الموجة 2) ولا ترقيم الصفحات (الموجة 3) ولا `changes.list`/`sub`/قفل المزامنة/التحقق من Google (الموجة 5).
- **تبقى ملاحظتان من الموجة 0 مفتوحتين:** `.env.example:153` محجوب بـ`tools/auto_ship.py` (لا يُتجاوز الماسح)؛ وتقرير 2026-12-17 التاريخي (سطر 37) يحتفظ بصياغة النطاق وعنوان الاختبار القديمين لأنه لقطة مؤرَّخة لا يقرؤها حارس.
- **الأرقام أعلاه متوقّعة لا معلنة:** المعلن هو ما يطبعه `node tools/readinessScore.mjs --json` بعد التطبيق، والقيد المؤرَّخ في التقرير يجب أن يطابقه.
