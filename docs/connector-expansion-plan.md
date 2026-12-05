# خطة التوسع الآمن — موصّلات جديدة (2027)

> نمط موحّد يلتزم به كل موصّل قادم (Notion، GitHub-Auth، …) — مستخرَج من بنية
> `src/app/api/connectors/google-drive/*` + `src/lib/googleDriveConnector.ts` الناجحة.

## 1) العقد الموحّد (Connector Interface)

كل موصّل `PROVIDER` يوفّر أربع نقاط نهاية تحت `/api/connectors/<provider>/`:

| المسار | العقد |
|---|---|
| `GET /status` | حالة الربط للمستخدم الحالي — **بوليانات + بريد الحساب فقط**، بلا رموز. |
| `GET /connect` | `requireUser` + حد معدّل (15/دقيقة) + PKCE/state مُشفَّر في كوكي httpOnly قصير العمر → تحويل لمزوّد OAuth. |
| `GET /callback` | تحقق آمن زمنياً من state ↔ كوكي، تبديل الكود برموز، تشفير `v1:iv:tag:ct`، upsert في `user_connectors` (RLS + ملكية صارمة). |
| `POST /disconnect` | حذف/إبطال الرموز المخزَّنة + `revoke` عند المزوّد إن أمكن. |

- كل مكتبة موصّل في `src/lib/<provider>Connector.ts` تُصدِّر: `getConfig()` (مع `configured: boolean` يجمع كل الشروط **بصمت**)، `buildAuthUrl`، `exchangeCode`، `fetchAccountEmail`، ودوال قراءة/كتابة `user_connectors`.
- **قاعدة التهيئة:** `configured = كل المتطلبات موجودة` — وإلا تحويل صادق إلى `/?connector_error=<provider>_not_configured` (لا نصفح نصف مفتوح).
- التخزين الموحّد: جدول `user_connectors` (provider, account_email, scope, encrypted_refresh_token, encrypted_access_token, …) — بلا أعمدة جديدة إلا بترحيل.

## 2) مصدر حالة موحّد للواجهة

- `ConnectorsModal` (وأي واجهة لاحقة) تقرأ الحالة **من `/status` فقط** — لا نصوص ثابتة تدّعي اتصالاً أو انقطاعاً.
- شارة `connected` تُشتق من الفحص الحي لكل موصّل مُفعَّل (حالياً: Supabase/Vercel/GitHub/Google Drive).
- وصف «الربط الحي الفعلي» في الواجهة والـ README يُحدَّث **في نفس PR التفعيل** (صدق التسميات).

## 3) فصل التجريب عن الإنتاج

- أي بيانات demo/mock خلف `demo: true` صريح في مصدر البيانات + اختبار يمنع ظهورها دون علامة.
- ميزة غير مكتملة ← تسمية «قريباً/Demo» في الواجهة والتوثيق — ولا تدخل في «حقيقي» إلا بعد إثبات حي على celasay.vercel.app.

## 4) تسلسل إضافة موصّل جديد (ترتيب ثابت)

1. **المكتبة** `src/lib/<provider>Connector.ts` + اختبارات وحدة (تبديل الرموز، التشفير، أخطاء المزوّد).
2. **المسارات** الأربعة + اختبارات بوابات (401/403/429 + عدم التسريب).
3. **الواجهة** (بطاقة في `ConnectorsModal` بحالة حيّة) + تحديث التسميات.
4. **التوثيق**: صف في جدول صدق README + متغيرات البيئة المطلوبة في `docs/` (بلا قيم).
5. **الدمج** عبر `docs/PR-CHECKLIST.md` كاملاً (بوابات + تحقق بعد نشر).

## 5) متغيرات البيئة (نمط ثابت)

- أسرار الموصّل في Vercel `Production` فقط — الاسم العلني إن لزم (`NEXT_PUBLIC_*`) لأطراف الواجهة فقط، والأسرار **server-only** بلا استثناء.
- تشخيص الحالة عبر بوليانات presence في `?deep=true` الإداري — لا يُضاف أي كشف قيمة/طول مهما كان «للتشخيص».
