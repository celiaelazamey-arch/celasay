# دليل إعداد Linear OAuth لـ celasay — `https://celasay.vercel.app`

> مُستخرَج من الكود: `src/lib/connectors/linear.ts` + `src/app/api/connectors/linear/*`.
> القيم السرية **لا تُكتب هنا ولا في المحادثة**.

## 0) إنشاء OAuth2 Application

`https://linear.app/settings/api/applications/new` → أنشئ تطبيقاً.

- **Callback URLs** (إجباري — حرفياً):
  ```
  https://celasay.vercel.app/api/connectors/linear/callback
  ```
- انسخي **Client ID** و**Client Secret**.

## 1) النطاقات (أقل صلاحية ممكنة)

- `read` فقط (النطاق الافتراضي الدائم) — هوية وقراءة، **لا `write`**.
- يُضاف `actor=user` تلقائياً (كل مستخدم يربط حسابه/مساحته).

## 2) متغيرات Vercel (Production) + Redeploy

| المتغير | من |
|---|---|
| `LINEAR_CLIENT_ID` | OAuth2 Application |
| `LINEAR_CLIENT_SECRET` | OAuth2 Application |

ثم `Deployments → ⋮ → Redeploy` (أو ادمج أي PR — كل دمج = نشر).

> أساسيات موجودة أصلًا في الإنتاج: `SUPABASE_SERVICE_ROLE_KEY` و`TOKEN_ENCRYPTION_KEY` (>= 16) — البوابة `configured` تفشل مغلقة بدونهما، فتظهر `linearConnectorConfigured: false` عن قصد.

## 3) ما الذي يحدث تقنياً (الفرق عن Notion/GitHub)

- **PKCE كامل (S256)** — مدعوم رسمياً من Linear: `code_verifier` مُشفَّر داخل كوكي
  httpOnly (10 دقائق) مع الـ state، و`code_challenge` في رابط الموافقة.
- **زوج مُدوَّر**: رمز وصول **24 ساعة** (`expires_in` يُحترم فعلياً → `expiresAt` في
  `user_connectors`) + رمز تجديد **30 يوماً** يُخزَّن مشفَّراً ويُدوَّر عند كل تجديد
  (دالة `refreshLinearAccessToken` جاهزة).
- **الهوية**: GraphQL `viewer { id name email }` — يُعرض البريد أو الاسم فقط.
- **الفصل**: إبطال الزوج فعلياً عبر `POST https://api.linear.app/oauth/revoke`
  (حقل `token` + `token_type_hint`) ثم حذف السجل بنتيجة صادقة (502 عند الفشل).

## 4) قائمة التحقق بعد الإضافة

1. البطاقة في `ConnectorsModal` تتحول إلى «ربط Linear» ثم «متصل» بعد الموافقة.
2. `curl /api/health` → `linearConnectorConfigured: true`.
3. الفصل يبطّل الرمزَين لدى Linear.
4. تحديث صف README عند أول اتصال ناجح.
