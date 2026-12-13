# حزمة توحيد Supabase — الإنتاج هو الأصل (2026-12-13)

**القرار:** بعد مراجعة المالك، التوحيد يكون على مشروع الإنتاج `fjvwinhmqrgpegcpkwwb` — لا العكس. هذا يُلغي رسميًا فكرة نقل الإنتاج إلى `yqzhgogmtscoqejuxplv` (كانت ستُكسر الدخول وتنقل `auth.users` — انظر `docs/ENV-MATRIX.md` §12-ب). بعد التنفيذ يصبح للمشروع الواحد مسار بيانات واحد: المصادقة والجلسات وكل شيء على `fjvwinhmqrgpegcpkwwb`، و`yqzhgogmtscoqejuxplv` يبقى بيئة تطوير/احتياط للافتراضي المحلي فقط.

**ما نُفِّذ آليًا في هذه الجلسة (وقائع لا وعود):**

| الفحص | النتيجة |
|---|---|
| جلسات/رسائل/ملفات في `yqzh` | **0 · 0 · 0 صفوف** — لا توجد بيانات قديمة لنقلها؛ «التوحيد» هنا مخطط واتجاه، لا نقل أرشيف |
| تسجيل المستخدمين في `yqzh` | معطّل أصلًا (`disable_signup: true`) — مُتحقَّق عبر الموصل |
| وصول موصل Supabase إلى `fjvw` | مرفوض (403) — التنفيذ على الإنتاج يدوي من لوحة التحكم |
| وصول موصل Vercel إلى مشروع `celasay` | غير موجود لهذا التوكن (404) — متغيّرات Vercel تُدار يدويًا |
| الجدولان الناقصان في الإنتاج | `response_cache` و`offline_agent_queue` غائبان (تشير `/api/health` إليهما بـ`pending-migration`) — الذاكرة الدلالية وطابور الوضع غير المتصل **معطّلان بصمت** |

**الملف التنفيذي:** `supabase/checks/PROD-UNIFY-KIT-2026-12-13.sql` — أربعة أقسام: تدقيق ثم إنشاء جداول الجلسات ثم الجدولان الناقصان ثم تحقق. نصوص الإنشاء منقولة حرفيًا من `supabase/migrations/` (لا إعادة صياغة).

## أين تجد محرر SQL

1. افتح [supabase.com/dashboard](https://supabase.com/dashboard) وسجّل الدخول.
2. من القائمة العليا اختر المشروع **`fjvwinhmqrgpegcpkwwb`** (مشروع الإنتاج — اسمه الظاهر في لوحتك).
3. القائمة الجانبية ← **SQL Editor** ← **New query**. مربع اللصق على اليمين وزر **Run** أسفله.

**قاعدة ذهبية قبل كل لصقة:** تأكد أن اسم المشروع الظاهر أعلى الصفحة هو `fjvwinhmqrgpegcpkwwb`. التشغيل على المشروع الخطأ يعطي نتيجة تبدو صحيحة وهي مضللة.

## ترتيب التنفيذ

افتح ملف الحزمة `supabase/checks/PROD-UNIFY-KIT-2026-12-13.sql` وانسخ الأقسام كما هي.

1. **القسم 1 — التدقيق (قراءة فقط).** كل استعلام يُلصق وحده ويُشغَّل. انسخ النتائج وأرسلها للوكيل قبل المتابعة — القسم 1 يحسم إن كان على الإنتاج شيء غير متوقع (سياسات anon مفتوحة، تطبيق ترحيلات تلقائي من GitHub، إلخ).
2. **القسم 2 — جداول ودوال حفظ الجلسات.** لصقة واحدة ثم Run. يُنشئ جداول `agent_sessions` و`agent_messages` و`workspace_files` و`user_connectors` و`session_op_idempotency` ودالة `sync_owned_session` إن غابت، ولا يمسّ صفًّا قائمًا.
3. **القسم 3 — الجدولان الناقصان.** لصقة واحدة ثم Run. يُنشئ `response_cache` (الذاكرة الدلالية مع pgvector ودالة المطابقة) و`offline_agent_queue` (طابور الوضع غير المتصل مع دوال السحب والإعادة). هذا القسم هو ما يزيل `pending-migration` من `/api/health`.
4. **القسم 4 — التحقق (قراءة فقط).** استعلامات منفصلة؛ المتوقع: كل الكائنات موجودة، RLS مفعّل، `anon` بلا صلاحيات، وعدّادات صفوف صفر.

**إن أظهر القسم 1 دوالًا صيانية غائبة** (`purge_expired_data` أو `preview_user_data` أو `ensure_personal_workspace` وأشباهها): أرسل النتيجة للوكيل — تلك الدوال ليست مطلوبة لحفظ واستعادة الجلسات، ويُرسل مكملها عند الطلب.

## تعطيل التسجيل الذاتي (خطوة يدوية — لا تتم عبر SQL)

في نفس المشروع `fjvwinhmqrgpegcpkwwb`:

1. القائمة الجانبية ← **Authentication** ← **Sign Up / Providers** ← **Email**.
2. أغلق خيار **Allow new users to sign up**.
3. احفظ. أبلغ الوكيل ليتحقق ويُوثّق الحالة.

بهذا تبقى مساحة العمل خاصة بالمالك وحده — والتسجيل المفتوح سابقًا كان سيسمح لأي غريب باستهلاك رصيد نماذجك.

## مفاتيح الموصّلات الاختيارية (تُدخلها بنفسك في Vercel)

الموصّلات الأربع مبنية في الكود وتحتاج فقط مفاتيح OAuth. **لا تُرسل أي `CLIENT_SECRET` في المحادثة** — انقلها من كونسول المزوّد إلى Vercel مباشرة.

| المزوّد | المتغيّرات في Vercel | كونسول المزوّد | رابط التحويل الذي تُسجّله في الكونسول |
|---|---|---|---|
| Notion | `NOTION_CLIENT_ID` · `NOTION_CLIENT_SECRET` | notion.so/my-integrations | `https://celasay.vercel.app/api/connectors/notion/callback` |
| GitHub | `GITHUB_CLIENT_ID` · `GITHUB_CLIENT_SECRET` | github.com/settings/developers ← OAuth Apps | `https://celasay.vercel.app/api/connectors/github/callback` |
| Linear | `LINEAR_CLIENT_ID` · `LINEAR_CLIENT_SECRET` | linear.app/settings/api ← OAuth applications | `https://celasay.vercel.app/api/connectors/linear/callback` |
| Dropbox | `DROPBOX_CLIENT_ID` · `DROPBOX_CLIENT_SECRET` | dropbox.com/developers/apps | `https://celasay.vercel.app/api/connectors/dropbox/callback` |

**أين تضعها:** [vercel.com](https://vercel.com) ← مشروع `celasay` ← **Settings** ← **Environment Variables** ← Add لكل مفتاح: الاسم كما في الجدول، القيمة من الكونسول، النوع **Secret**، الهدف **Production** (وPreview إن أردتها في المعاينات).

**بعد الإضافة:** أعد نشر الإنتاج (Deployments ← أحدث نشرة ← ⋯ ← Promote to Production أو Redeploy) — المتغيّرات لا تؤثر قبل إعادة النشر. مزوّد Google (`GOOGLE_CLIENT_ID/SECRET`) مُهيّأ فعليًا (الدخول بـGoogle يعمل) ولم يتغيّر.

## التحقق النهائي بعد كل شيء

1. `https://celasay.vercel.app/api/health` — تختفي `pending-migration` من `semanticMemory` و`offlineQueue`.
2. في التطبيق: احفظ جلسة جديدة ← أغلق المتصفح ← افتحه ← استعد الجلسة من القائمة. ثم جرّبها من نافذة خفية أخرى لنفس حسابك (استعادة عبر السحابة لا المتصفح).
3. أبلغ الوكيل بالنتائج ليُوثّق الإغلاق في `docs/ENV-MATRIX.md`.

## الحدود المعلنة

- **لا نقل بيانات:** مصدودة بالفحص — جداول `yqzh` فارغة (0 صفوف). إن ادّعت بيانات سابقة فهي خارج هذين المشروعين (مثل تخزين المتصفح المحلي)، وتُعالج في سياق منفصل.
- **التنفيذ على الإنتاج يدوي:** الموصل يرى `yqzh` وحده (403 على `fjvw`)، وتوكن Vercel لا يرى مشروع `celasay` (404). هذه الحزمة هي المسار الآمن: أنت تشغّل SQL مُتحقَّقًا منه حرفيًا من ترحيلات مُختبَرة.
- **الافتراضي المحلي `yqzh`:** يبقى كما هو في `src/lib/supabaseConfig.ts` لبيئات التطوير بلا متغيّرات. الإنتاج يتجاوزه بـ`NEXT_PUBLIC_SUPABASE_URL` إلى `fjvw` — وهذا هو «المشروع الواحد»: الإنتاج لا يتحدث إلا بمشروع واحد.
- **امتدادات معلّقة:** دوال الصيانة (الاحتفاظ/المعاينة/المساحة الشخصية) و`semantic_probe_samples` خارج هذه الحزمة — تُطلب بمكمل عند الحاجة.
