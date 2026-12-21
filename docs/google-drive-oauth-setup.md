# دليل إعداد Google Drive OAuth لـ celasay — `https://celasay.vercel.app`

> هذا الدليل لمنحة Drive الضيقة (`drive.file` + `drive.metadata.readonly`). لترقية Gmail/Calendar/Docs/Sheets/Slides راجع [`google-workspace-oauth-setup.md`](google-workspace-oauth-setup.md).

> مُستخرَج من الكود الفعلي (وليس تخميناً): `src/lib/googleDriveConnector.ts` +
> `src/app/api/connectors/google-drive/{connect,callback}/route.ts`.
> القيم السرية **لا تُكتب في هذه الصفحة ولا في المحادثة** — تُوضع في Google Cloud ثم Vercel مباشرة.

## 0) اختيار المشروع في Google Cloud

- استخدمي مشروعاً **مستقلاً وواضح الاسم**: `cela` أو `My cela`.
- **تجنّبي** `My First Project` ونسخه المكرّرة — لتفادي خلط بيانات الاعتماد وشاشة الموافقة.
- لا حاجة لأي مشروع Firebase أو Cloud آخر — قاعدة البيانات على Supabase (`yqzhgogmtscoqejuxplv`) والاتصالات تخزَّن في `user_connectors`.

## 1) تفعيل API

`Google Cloud Console → APIs & Services → Library →` **Google Drive API** → Enable.

## 2) شاشة الموافقة (OAuth consent screen)

- **User type:** External (إلا إن كان نطاقك Google Workspace فـ Internal أسهل).
- اسم التطبيق + بريد الدعم + بريد المطوّر.
- **الـ scopes المطلوبة من التطبيق** (مُعرَّفة في `googleDriveConnector.ts:27-38`):

  | Scope | الغرض |
  |---|---|
  | `https://www.googleapis.com/auth/drive.file` | ملفات التطبيق فقط (أقل صلاحيات ممكنة — ليس كامل Drive) |
  | `https://www.googleapis.com/auth/drive.metadata.readonly` | بيانات وصفية فقط (أسماء/أنواع/روابط) لمجلد العمل — **نطاق مقيَّد (Restricted)** بحسب جدول Google؛ بلا محتوى أي ملف |
  | `https://www.googleapis.com/auth/userinfo.email` | ربط الحساب بالمستخدم في `celasay` |

- **Test users:** أضيفي حساب Google/حسابات الربط أثناء التطوير.
- ⚠️ **ملاحظة مهمة:** في وضع **Testing** تنتهي رموز التحديث (refresh tokens) كل **7 أيام**. للتشغيل المستقر اضغطي **Publish app** بعد الانتهاء (نطاق `drive.file` غير حسّاس، أما `drive.metadata.readonly` فنطاق **مقيَّد (Restricted)** ويتطلب OAuth verification من Google قبل أن يمنحه مستخدم خارج قائمة Test users). الروابط القائمة قبل التوسيع لا تكتسب النطاق الوصفي تلقائيًا — يلزم ربط/إعادة موافقة واحدة عبر `GET /api/connectors/google-drive/connect`.

## 3) بيانات الاعتماد (OAuth Client)

`APIs & Services → Credentials → Create credentials → OAuth client ID →` **Web application**:

- **Authorized redirect URI** (إجباري — حرفياً كما يبنيه الكود في `connect/route.ts`):

  ```
  https://celasay.vercel.app/api/connectors/google-drive/callback
  ```

- (اختياري) Authorized JavaScript origins: `https://celasay.vercel.app`.
- انسخي **Client ID** و**Client Secret**.

## 4) متغيرات Vercel (Production)

`Vercel → مشروع celasay → Settings → Environment Variables → Production`:

| المتغير | من |
|---|---|
| `GOOGLE_CLIENT_ID` | من خطوة 3 |
| `GOOGLE_CLIENT_SECRET` | من خطوة 3 |
| `VERCEL_TOKEN` | (لتفعيل موصّل Vercel API أيضاً) |

ثم **Deployments → ⋮ → Redeploy** (المتغيرات تُثبَّت عند النشر).

## 5) ما الذي سيحدث تقنياً (للعلم)

- `GET /api/connectors/google-drive/connect` (محمي بـ `requireUser` + حد 15/دقيقة):
  يبني رابط Google مع **PKCE (S256)** + `state` مُشفَّر في كوكي httpOnly (10 دقائق) و`login_hint` = بريد المستخدم.
- `GET /api/connectors/google-drive/callback`:
  يتحقّق من الـ state ضد الكوكي (مقارنة آمنة زمنياً)، يبدّل الكود برموز، يخزّن
  **refresh/access tokens مشفَّرة (AES-256-GCM عبر `TOKEN_ENCRYPTION_KEY`)** في جدول
  `user_connectors` (RLS + إغلاق P3/P3-b مطبَّق).
- حالة الاتصال تظهر في `/api/connectors/google-drive` و`/api/health` (`googleDriveConnectorConfigured`).

## 6) بعد إضافة المفاتيح — قائمة التحقق (أنفّذها فور الإشارة)

1. `/api/health` → `googleDriveConnectorConfigured: true` (و`vercelApiConfigured: true` عند إضافة `VERCEL_TOKEN`).
2. اختبار `/api/connectors/google-drive/connect` عملياً (بوابة + رابط OAuth).
3. اختبار `POST /api/vercel` (بوابة المدراء).
4. تحديث تسميات الواجهة/README من "غير متصل" إلى الحالة الفعلية — بالصدق المعتاد.
