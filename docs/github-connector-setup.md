# دليل إعداد GitHub OAuth لـ celasay — `https://celasay.vercel.app`

> مُستخرَج من الكود: `src/lib/connectors/github.ts` + `src/app/api/connectors/github/*`.
> القيم السرية **لا تُكتب هنا ولا في المحادثة**.

## 0) إنشاء OAuth App

`https://github.com/settings/developers` → **New OAuth App**.

- **Homepage URL:** `https://celasay.vercel.app`
- **Authorization callback URL** (إجباري — حرفياً):
  ```
  https://celasay.vercel.app/api/connectors/github/callback
  ```
- انسخي **Client ID** و**Client Secret**.

## 1) النطاقات (أقل صلاحية ممكنة)

- `read:user user:email` — **هوية فقط** (لا `repo` ولا كتابة).
- نطاقات المستودعات تُطلب لاحقاً بميزة موثّقة وموافقة جديدة.

## 2) متغيرات Vercel (Production) + Redeploy

| المتغير | من |
|---|---|
| `GITHUB_CLIENT_ID` | OAuth App |
| `GITHUB_CLIENT_SECRET` | OAuth App |

ثم `Deployments → ⋮ → Redeploy`.

## 3) ما الذي يحدث تقنياً

- `connect` (requireUser + 15/دقيقة): state مُشفَّر (AES-256-GCM) في كوكي httpOnly (10 دقائق) → تحويل لموافقة GitHub.
  **ملاحظة موثَّقة:** GitHub OAuth Apps لا تدعم PKCE رسمياً — الحماية عبر state المُشفَّر + الرابط الدقيق (كما في Notion).
- `callback`: تحقق موحَّد (`connectorAuth`)، تبديل الكود برموز، هوية موثّقة (بريد مُتحقَّق أو login)، تخزين مشفَّر:
  **رموز GitHub لا تنتهي ولا تحتاج refresh** — يُخزَّن `expiresAt: null` وبطاقة refresh فارغة مشفَّرة (بصدق).
- `disconnect`: **إبطال الرمز لدى GitHub** (best-effort) ثم حذف السجل — نتيجة صادقة (502 عند فشل الحذف).
- `status`: حالة موحّدة للشارات (بوليانات + هوية فقط).

## 4) قائمة التحقق بعد الإضافة

1. البطاقة في `ConnectorsModal` تتحول إلى «ربط حساب GitHub» ثم «متصل» بعد الموافقة.
2. الفصل يبطّل الرمز فعلياً لدى GitHub.
3. تحديث صف README عند أول اتصال ناجح.
