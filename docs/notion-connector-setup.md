# دليل إعداد Notion OAuth لـ celasay — `https://celasay.vercel.app`

> مُستخرَج من الكود الفعلي: `src/lib/notionConnector.ts` +
> `src/app/api/connectors/notion/{status,connect,callback,disconnect}/route.ts`.
> القيم السرية **لا تُكتب هنا ولا في المحادثة** — تُوضع في Notion ثم Vercel مباشرة.

## 0) إنشاء التكامل

`https://www.notion.so/my/integrations` → **New integration** → اختر مساحة العمل.

- **Internal integration** لا يدعم OAuth — اجعلي التكامل **Public** (لعرض client_id/secret وتدفق الموافقة).
- الاسم المقترح: `Celasay` (يظهر للمستخدم عند الموافقة).

## 1) القدرات (Capabilities) المطلوبة

- **Read content** (قراءة الصفحات عند الطلب).
- **Read user information including email addresses** — **إلزامية** (التطبيق يقرأ البريد عبر `/v1/users/me` لربط الهوية).
- لا تفعّلي صلاحيات الكتابة إلا عند الحاجة المستقبلية الموثّقة.

## 2) رابط إعادة التوجيه (إجباري — حرفياً)

`OAuth Domain & URLs` → **Redirect URIs**:

```
https://celasay.vercel.app/api/connectors/notion/callback
```

(التطبيق يبني هذا الرابط بنفسه في `connect/route.ts` — أي اختلاف يُفشل الدورة.)

## 3) بيانات الاعتماد

من صفحة التكامل: انسخي **OAuth client ID** و**OAuth client secret**.

## 4) متغيرات Vercel (Production) + Redeploy

| المتغير | من |
|---|---|
| `NOTION_CLIENT_ID` | خطوة 3 |
| `NOTION_CLIENT_SECRET` | خطوة 3 |

ثم `Deployments → ⋮ → Redeploy` (المتغيرات تُثبَّت عند النشر).

## 5) ما الذي يحدث تقنياً

- `GET /api/connectors/notion/connect` (محمي بـ `requireUser` + حد 15/دقيقة):
  state عشوائي **مُشفَّر (AES-256-GCM)** في كوكي httpOnly (10 دقائق) + تحويل لموافقة Notion.
  **ملاحظة موثّقة:** Notion لا يدعم PKCE — الحماية من التزوير عبر state المُشفَّر + الرابط الدقيق + `client_secret`.
- `GET /api/connectors/notion/callback`: تحقق آمن زمنياً من state ↔ كوكي، تبديل الكود برموز،
  تخزين `refresh/access` مشفَّرة في `user_connectors` (RLS + ملكية صارمة).
- `POST /api/connectors/notion/disconnect`: حذف التخزين (Notion بلا نقطة إبطال عامة — موثَّق بصدق).
- `GET /api/connectors/notion/status`: حالة موحّدة للشارات (بوليانات + بريد فقط).

## 6) قائمة التحقق بعد الإضافة

1. `/api/health` → `notionConnectorConfigured: true` (و`?deep=true` الإداري يعرض بوليانات `notionClientId`/`notionClientSecret` فقط — لا قيم).
   يتطلب التفعيل أيضًا `SUPABASE_SERVICE_ROLE_KEY` و`TOKEN_ENCRYPTION_KEY` (>= 16) كما في GitHub/Notion؛ بدونهما تبقى البوابة `false` عن قصد (fail-closed).
2. البطاقة في `ConnectorsModal` تتحول من «غير مهيأ» إلى «غير متصل» ثم «متصل» بعد الموافقة.
3. تحديث صف README عند أول اتصال ناجح.
