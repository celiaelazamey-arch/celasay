# إعداد تكامل GitHub لـ Celasay

> إعداد المشغّل، نطاقات OAuth، وواجهات العمليات الفعلية. لا تضع أي سرّ أو رمز وصول في هذا الملف أو في المحادثة.

## 1) تجهيز GitHub OAuth App

من GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.

- **Homepage URL:** `https://celasay.vercel.app`
- **Authorization callback URL:** `https://celasay.vercel.app/api/connectors/github/callback`
- احفظ **Client ID** و**Client Secret** كمتغيرات خادم فقط.

في Vercel → Project → Settings → Environment Variables، أضف إلى Production (وPreview/Development عند الحاجة):

| المتغير | المطلوب |
|---|---|
| `GITHUB_CLIENT_ID` | Client ID من OAuth App |
| `GITHUB_CLIENT_SECRET` | Client Secret من OAuth App؛ لا تستخدمه في المتصفح |
| `TOKEN_ENCRYPTION_KEY` | مفتاح AES-256 الحالي لتشفير رموز موصلات المستخدمين |
| `SUPABASE_SERVICE_ROLE_KEY` | المفتاح الخادمي الذي يصل إلى جدول `user_connectors` |
| `NEXT_PUBLIC_SUPABASE_URL` | عنوان مشروع Supabase المستخدم في النشر |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | مفتاح التحقق من جلسة المستخدم |

طبّق ترحيلات Supabase الموجودة في `supabase/migrations`، بما فيها جدول `user_connectors`، ثم أعد نشر Vercel. لا تضع أي مفتاح في بادئة `NEXT_PUBLIC_` عدا المفاتيح العامة المقصودة.

## 2) الصلاحيات والموافقة المرحلية

- **الربط الافتراضي:** `read:user user:email`؛ قراءة الهوية فقط، بلا وصول للمستودعات.
- **تفعيل العمليات:** يضغط المستخدم بنفسه **تفعيل عمليات GitHub** في مركز التكاملات. يطلب OAuth حينها `repo workflow` إلى جانب نطاقات الهوية.
- **تنبيه مهم:** نطاق GitHub OAuth `repo` واسع، ويتيح الوصول إلى المستودعات الخاصة والعامة التي يستطيع حساب المستخدم الوصول إليها، بما فيها عمليات الكتابة. OAuth App لا يتيح حصر الإذن بمستودع واحد. لا تمنح هذا النطاق إلا إذا كان ذلك مقبولاً؛ استخدم GitHub App بصلاحيات مستودعات مختارة إذا كان المطلوب أضيق.
- `workflow` مطلوب لتشغيل/إعادة تشغيل/إيقاف GitHub Actions عبر API. لا تمنح Celasay إذن إدارة الأسرار أو حذف المستودعات؛ هذه العمليات غير معروضة.
- يمكن للمستخدم إلغاء التفويض من **GitHub → Settings → Applications → Authorized OAuth Apps** أو فصل الموصل من Celasay. الفصل يحاول إبطال الرمز لدى GitHub ويحذف النسخة المشفرة المحلية.

تُخزّن الرموز مشفّرة في الخادم، ولا تُعاد في status أو إلى المتصفح. كل طلب عمليات يتطلب جلسة Celasay مصادقاً عليها، وفحص CSRF للكتابة، وحصة استخدام. لا يمرر الخادم مسارات أو عناوين URL حرة إلى GitHub؛ العمليات محصورة في قائمة محددة.

## 3) العمليات المتاحة

كل المسارات تتطلب تسجيل الدخول. استخدم المسار النسبي ذاته على التطبيق، ولا ترسل رمز GitHub من العميل.

### قراءة — `GET /api/connectors/github/operations`

| المعامل | الاستخدام |
|---|---|
| `resource=repositories` | مستودعات المستخدم التي يملكها أو يتعاون فيها أو يصل إليها عبر منظمة؛ `visibility=public` لتصفية العامة، و`per_page` بحد أقصى 100 |
| `resource=repository&repo=OWNER/NAME` | تفاصيل مستودع |
| `resource=issues&repo=OWNER/NAME&state=open\|closed\|all` | المشكلات (قد تتضمن العناصر ذات أرقام PR وفق API GitHub) |
| `resource=pulls&repo=OWNER/NAME&state=open\|closed\|all` | طلبات السحب |
| `resource=runs&repo=OWNER/NAME` | أحدث تشغيلات Actions |

تُرجع الاستجابة `{ "ok": true, "data": ... }` ولا تحفظ محتوى المستودع محلياً.

### كتابة — `POST /api/connectors/github/operations`

أرسل JSON بإحدى القيم التالية لـ`action`:

- `create-repository`: `name`, واختياري `description`, `private`, `autoInit`.
- `create-issue`: `repo`, `title`, واختياري `body`, `labels`.
- `update-issue`: `repo`, `issueNumber`، مع واحد أو أكثر من `title`, `body`, `state` (`open` أو `closed`).
- `comment-issue`: `repo`, `issueNumber`, `body`.
- `create-pull-request`: `repo`, `title`, `head`, `base`، واختياري `body`, `draft`.
- `dispatch-workflow`: `repo`, `workflowId` (رقم أو اسم ملف YAML), `ref`، واختياري `inputs`.
- `rerun-workflow` / `cancel-workflow`: `repo`, `runId`.

مثال آمن لقراءة المستودعات:

```js
const response = await fetch('/api/connectors/github/operations?resource=repositories&per_page=30');
const result = await response.json();
```

مثال إنشاء مشكلة — لا تنفذه إلا بعد مراجعة المستودع والعنوان والمحتوى:

```js
await fetch('/api/connectors/github/operations', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'create-issue', repo: 'OWNER/REPO', title: 'عنوان المشكلة', body: 'الوصف' }),
});
```

إذا لم تكن صلاحية `repo` أو `workflow` ممنوحة، تُرجع الواجهة خطأ واضحاً ورابط بدء موافقة GitHub. نتائج API خاصة وغير مخزنة مؤقتاً. راجع دائماً تغييرات الكتابة قبل الإرسال؛ بدء Action قد يستهلك موارد أو ينفذ نشرًا وفق إعداد المستودع.

## 4) خطوات المالك للتحقق

1. أكمل إعداد OAuth والمتغيرات أعلاه في بيئة النشر المطلوبة، ثم أعد النشر.
2. سجّل الدخول في Celasay، وافتح مركز التكاملات، واربط الهوية.
3. لمنح عمليات المستودعات وActions، اضغط **تفعيل عمليات GitHub** واقرأ شاشة موافقة GitHub قبل القبول.
4. تحقق من `/api/connectors/github/status`: يجب أن تكون `connected: true` و`capabilities.repositories: true`؛ تظهر `capabilities.workflows: true` عند منح `workflow`.
5. جرّب قراءة المستودعات أولاً، ثم عمليات الكتابة على مستودع اختبار.
6. لفصل التكامل، اضغط **فصل** أو أزل التفويض من إعدادات GitHub.

### حدود واضحة

التكامل يدير المستودعات التي يسمح بها حساب المستخدم، والمشكلات وطلبات السحب وسير العمل المحددة أعلاه. لا يحذف مستودعات، ولا يعدّل branch protection أو GitHub Secrets، ولا يغيّر صلاحيات الفريق، ولا يحرر ملفات workflow. تعديل ملفات workflow يتطلب نطاقات/صلاحيات إضافية غير مطلوبة هنا.
