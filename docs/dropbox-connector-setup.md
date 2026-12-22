# دليل إعداد Dropbox OAuth لـ celasay — `https://celasay.vercel.app`

> مُستخرَج من الكود: `src/lib/connectors/dropbox.ts` + `src/app/api/connectors/dropbox/*`.
> القيم السرية **لا تُكتب هنا ولا في المحادثة**.

## 0) إنشاء تطبيق Dropbox

`https://www.dropbox.com/developers/apps` → **Create app** → Scoped access →
نوع مناسب (Full Dropbox أو App folder — الهوية وحدها لا تهم النوع).

- **Redirect URIs** (إجباري — حرفياً):
  ```
  https://celasay.vercel.app/api/connectors/dropbox/callback
  ```
- من تبويب **Permissions** فعّل الصلاحية: `account_info.read` فقط.
- انسخي **App key** و**App secret**.

## 1) النطاق (أقل صلاحية ممكنة)

- `account_info.read` — هوية فقط (يسمح بـ `/2/users/get_current_account`).
- **لا** صلاحيات `files.*` — تُطلب لاحقاً بميزة موثّقة وموافقة جديدة.

## 2) متغيرات Vercel (Production) + Redeploy

| المتغير | من |
|---|---|
| `DROPBOX_CLIENT_ID` | App key |
| `DROPBOX_CLIENT_SECRET` | App secret |

ثم `Deployments → ⋮ → Redeploy` (أو ادمج أي PR — كل دمج = نشر).

> أساسيات موجودة أصلًا في الإنتاج: `SUPABASE_SERVICE_ROLE_KEY` و`TOKEN_ENCRYPTION_KEY` (>= 16) — البوابة `configured` تفشل مغلقة بدونهما، فتظهر `dropboxConnectorConfigured: false` عن قصد.

## 3) ما الذي يحدث تقنياً (موثّق من وثائق Dropbox)

- **PKCE (S256)** مدعوم رسمياً: `code_verifier` مُشفَّر في كوكي httpOnly (10 دقائق).
- **`token_access_type=offline`**: رمز وصول قصير العمر (`expires_in` يُحترم →
  `expiresAt`) + **refresh token طويل العمر يُدوَّر عند كل تجديد** ويُخزَّن مشفَّراً.
- **الهوية**: `/2/users/get_current_account` — البريد أو `display_name` فقط.
- **الفصل**: `POST /2/auth/token/revoke` (موثّق: يُبطل رمز الوصول **ورمز التجديد معه**)
  ثم حذف السجل بنتيجة صادقة (502 عند الفشل).

## 4) قائمة التحقق بعد الإضافة

1. البطاقة تتحول إلى «ربط Dropbox» ثم «متصل» بعد الموافقة.
2. `/api/health` → `dropboxConnectorConfigured: true`.
3. الفصل يبطّل الرمزَين فعلياً لدى Dropbox.
4. تحديث صف README عند أول اتصال ناجح.
