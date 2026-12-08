# سياسة الاحتفاظ بالبيانات — ما يُحفظ، وأين، وإلى متى

> الحالة (2026-12-06): **منفَّذة حيًا ومجدولة.** الترحيل `retention_policy`
> (`20261206185216`) مطبّق على المشروع `yqzhgogmtscoqejuxplv`، ومهمة `pg_cron`
> `celasay-retention-daily` تعمل يوميًا 03:15 UTC — والدليل في §6.
> ما **لم** يُنفَّذ بعد: مسار API أو زر واجهة يستدعي الحذف الفوري (§3).


> **تحديث الإنتاج — 7 ديسمبر 2026:** طُبّق `20261209000000_purge_user_data.sql`
> في Supabase باسم `purge_user_data` والإصدار `20261207092035`. فحص `pg_proc`
> أثبت `security invoker` وأن `service_role` وحده يملك التنفيذ، وليس `PUBLIC` أو
> `anon` أو `authenticated`. لم تُستدعَ الدالة على بيانات الإنتاج؛ اختبار العزل
> الوظيفي أُجري محليًا على PGlite. الدالة أساس لحذف جلسات المستخدم المتحقق وبيانات
> الربط وسجلات idempotency؛ تتبع الرسائل والملفات الجلسة. لا يوجد API أو زر مرتبط بها. حذف بيانات الربط محليًا لا يلغي صلاحية OAuth لدى المزوّد.
> قبل إتاحة الحذف للمستخدم يجب معالجة الكتابات المتزامنة وإعادة المزامنة من المتصفح،
> والتحقق من المصادقة وCSRF وحدود المعدّل وإلغاء التفويض حيثما أمكن. لا يشمل
> حساب Auth أو سجلات المزوّد أو النسخ الاحتياطية أو بيانات المتصفح.

## 1. ما يُحفظ وأين

| البيانات | المكان | المدة الافتراضية | كيف تُحذف |
|---|---|---|---|
| الجلسات (`agent_sessions`: العنوان، الوضع، النموذج، الفرع) | Supabase | **90 يومًا** من آخر تحديث | `purge_expired_data()` أو `purge_owner_data(token)` |
| الرسائل (`agent_messages`) والملفات (`workspace_files`) | Supabase | تتبع جلستها | `on delete cascade` عند حذف الجلسة |
| بقايا العمليات (`session_op_idempotency`) | Supabase | **24 ساعة** | `purge_expired_data()` |
| مفاتيح ربط التطبيقات (`user_connectors`) | Supabase | **بلا مؤقّت مقصود** | فصل المستخدم للربط فقط |
| مفتاح المالك وجلسة المتصفح وحالة المساحة | `localStorage` على جهاز المستخدم | حتى يمسحها المستخدم | من المتصفح (Clear site data) |
| عدّادات حدّ المعدّل | Upstash Redis | 60 ثانية – دقيقة (TTL لكل مفتاح) | تلقائي بـTTL |
| عينات قياس الكاش الدلالي (`semantic_probe_samples`: أرقام وبصمات فقط، بلا نصوص ولا معرّف مستخدم) | Supabase | **30 يومًا** | `purge_semantic_probe_samples(30)` — الدالة موجودة ومختبرة، والتنظيف التلقائي **غير مجدول بعد** |
| سجلات النشر والطلبات | Vercel / مزوّد السجلات | حسب خطة الحساب | **خارج نطاق هذا المستودع** |
| أدلة التشغيل (`docs/evidence/*`) | Git | دائمة بقرار بشري | PR يزيلها صراحةً |

## 2. المنفَّذ فعلًا (`supabase/migrations/20261208000000_retention.sql` → `retention_policy`)

```sql
-- حذف كل ما تجاوز المدة، وإرجاع عدّادات صريحة
select public.purge_expired_data();          -- 90 يومًا / 24 ساعة (الافتراضي)
select public.purge_expired_data(30, 12);    -- نافذة مخصّصة

-- حق «امسح بياناتي» فورًا لمالك واحد
select public.purge_owner_data('<owner-token>');
```

- الحذف من `agent_sessions` يتسلسل إلى الرسائل والملفات.
- العدّادات تُحسب من **نفس اللقطة** التي يُحذف منها (رسائل وملفات الجلسات المنتهية)،
  فلا تُبلَّغ أرقام لا تقابل صفوفًا حُذفت فعلًا.
- النوافذ غير المنطقية ترفض العمل: `invalid-session-days` (1–3650)،
  `invalid-idempotency-hours` (1–8760)، `invalid-owner-token` (8–256 حرفًا) — لا حذف
  على تخمين.
- التنفيذ محصور في `service_role`: `anon` و`authenticated` و`public` لا يملكون
  `execute` (مُقاس بـ`has_function_privilege` في الاختبارات).
- `user_connectors` **مستثنى بقرار**: حذف سرّ ربط بمؤقّت صامت يُعطّل تكاملًا بلا إشعار.

**الاختبارات التي تقيس هذا الادعاء:** `tests/retention.test.ts` — 8 اختبارات على
PGlite بمخطط المستودع كاملًا: الحذف الانتقائي، التسلسل، الـidempotence، النوافذ
المخصّصة، بقايا العمليات، رفض المدخلات الفاسدة، حذف مالك واحد بلا لمس غيره،
والصلاحيات. التشغيل: `npx vitest run tests/retention.test.ts`.

## 3. ما لا يفعله هذا العمل (حدود صريحة)

1. **لا يمسح فورًا بطلب من المستخدم.** لا مسار API ولا زر واجهة يستدعي
   `purge_owner_data()`. الحذف الفوري اليوم يحتاج تنفيذ SQL بيد المالك؛ إضافة المسار
   تحتاج تصميم مصادقة (صاحب المفتاح فقط) وحدّ معدّل واختبارات CSRF — لم تُنفَّذ بعد.
2. **لا يحذف بيانات المتصفح عن بُعد.** `localStorage` يُمسح من الجهاز فقط.
3. **لا يلمس سجلات Vercel** ولا نسخًا احتياطية لدى المزوّد (الخطة المجانية: لا نسخ
   احتياطية يديرها المستودع).
4. **الجدولة تعمل بحدود `pg_cron` نفسه**: إن أوقفت Supabase المشروع مؤقتًا (Pause) أو
   تعطّل المجدول، لا حذف — وهذا يظهر في `cron.job_run_details` كغياب تشغيلات، لا كنجاح صامت.
5. **الجلسات الحديثة لا تُحذف أبدًا بهذه المهمة**: النافذة 90 يومًا من `updated_at`،
   فأي جلسة يفتحها المستخدم تبقى.

## 4. كيف فُعِّلت الجدولة (منفَّذ 2026-12-06 · مرجع للتحقق أو الإعادة)

**أ. `pg_cron` داخل Supabase** (إن كان الامتداد متاحًا في الخطة):

```sql
create extension if not exists pg_cron;
select cron.schedule('purge-celasay', '15 3 * * *', $$select public.purge_expired_data();$$);
select * from cron.job_run_details order by start_time desc limit 5;  -- إثبات التنفيذ
```

**ب. أو Scheduled Function على Supabase** تنادي REST بترويسة `service_role` يوميًا
وتسجّل العائد (`deletedSessions`…) في سجل يمكن التحقق منه.

**ج. التحقق بعد التفعيل:** استعلامان لا يكفيان — يلزم:

```sql
select max(updated_at) from public.agent_sessions;            -- يجب أن يبقى داخل النافذة
select count(*) from public.agent_sessions
 where updated_at < now() - interval '90 days';               -- يجب أن يكون 0
```

**د. عند إضافة مسار الحذف لاحقًا:** `requireUser` + حدّ معدّل + اختبار يثبت أن
مالكًا لا يستطيع محو بيانات مالك آخر (على نمط `tests/retention.test.ts`).

## 5. لماذا 90 يومًا و24 ساعة

- **90 يومًا:** الحدّ الأدنى الذي يُبقي «استعادة محادثة قديمة» ممكنة للمستخدم الفعلي،
  وأقصر بكثير من الاحتفاظ غير المحدود الذي كان السلوك الفعلي قبل هذا الملف.
- **24 ساعة:** بقايا العمليات موجودة لمنع التكرار المزدوج عند إعادة المحاولة؛
  بعد ساعات قليلة لا تُفيد شيئًا وتبقى نسخة من `result` تحمل محتوى الجلسة.

الأرقام قابلة للتغيير بمعامل صريح في الاستدعاء — الوثيقة تصف الافتراضي لا قيدًا صلبًا.

## 6. الدليل الحيّ (2026-12-06)

كل ما يلي جرى على المشروع الحقيقي `yqzhgogmtscoqejuxplv` عبر موصل Supabase، وسُجِّل في
`tools/evidence/real-verification-2026-12-06.json` تحت `supabase_live.retention_live`.

| الفحص | النتيجة |
|---|---|
| الترحيل مسجَّل | `20261206185216 · retention_policy` في `list_migrations` |
| الدوال موجودة | `purge_expired_data(int,int)` · `purge_owner_data(text)` في `pg_proc` |
| الصلاحيات | `anon=false` · `authenticated=false` · `service_role=true` · `prosecdef=false` |
| مجدول | `pg_cron` مُثبَّت، ومهمة `jobid=1 · celasay-retention-daily · 15 3 * * * · active` |
| تنفيذ المجدول | تشغيلان ناجحان (`runid 1` و`2`، `status=succeeded`، 18:53Z و18:54Z) بمهمة اختبار كل دقيقة أُزيلت بعدها |
| الحذف الفعلي | داخل معاملة أُرجعت: جلسة عمرها 200 يوم + رسالة + ملف ⇒ `deletedSessions=1 · deletedMessages=1 · deletedFiles=1`، والجلسة الحديثة بقيت (`newSessionLeft=1`) |
| بلا بقايا | بعد `rollback`: `sessions=0 · messages=0 · files=0` |
| رفض المدخلات | `select public.purge_expired_data(0)` ⇒ `ERROR 22023: invalid-session-days: 0` |

**اختبار المهمة اليومية `celasay-retention-daily` نفسها** لم يُنتظر حتى 03:15 UTC: أُثبت
المجدول بمهمة مؤقتة بنفس الأمر ونفس المستخدم (`postgres`) ثم أُزيلت. التشغيل اليومي الأول
سيظهر في `cron.job_run_details` بمعرّف جديد — وهو ما يجب فحصه بعد 24 ساعة:

```sql
select jobid, status, start_time, return_message
from cron.job_run_details where jobid = 1 order by start_time desc limit 3;
```
