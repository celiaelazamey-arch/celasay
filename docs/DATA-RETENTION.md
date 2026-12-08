# سياسة الاحتفاظ بالبيانات — ما يُحفظ، وأين، وإلى متى

> الحالة (2026-12-06): **منفَّذة حيًا ومجدولة.** الترحيل `retention_policy`
> (`20261206185216`) مطبّق على المشروع `yqzhgogmtscoqejuxplv`، ومهمة `pg_cron`
> `celasay-retention-daily` تعمل يوميًا 03:15 UTC — والدليل في §6.
> **تحديث 8 ديسمبر 2026:** صار للمستخدم مسارٌ وزرٌّ يستدعيان الحذف الفوري
> (`POST /api/supabase/purge` + قسم «احذف بياناتي» في الإعدادات)، وصفه §3-ب.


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

1. **الحذف الفوري بطلب المستخدم موجود الآن، لكنه لا يشمل كل شيء.** ما يحذفه
   `/api/supabase/purge` هو ما تحذفه `purge_user_data()` بالضبط: جلسات المستخدم
   المتحقق، ورسائله وملفاته بالتسلسل، وبيانات الربط (`user_connectors`)، وسجلات
   `session_op_idempotency` الخاصة به. ما **لا** يحذفه: حساب Supabase Auth نفسه،
   ولا سجلات المزوّدين، ولا النسخ الاحتياطية، ولا بيانات المتصفح. التفصيل في §3-ب.
2. **لا يحذف بيانات المتصفح عن بُعد.** `localStorage` يُمسح من الجهاز فقط.
3. **لا يلمس سجلات Vercel** ولا نسخًا احتياطية لدى المزوّد (الخطة المجانية: لا نسخ
   احتياطية يديرها المستودع).
4. **الجدولة تعمل بحدود `pg_cron` نفسه**: إن أوقفت Supabase المشروع مؤقتًا (Pause) أو
   تعطّل المجدول، لا حذف — وهذا يظهر في `cron.job_run_details` كغياب تشغيلات، لا كنجاح صامت.
5. **الجلسات الحديثة لا تُحذف أبدًا بهذه المهمة**: النافذة 90 يومًا من `updated_at`،
   فأي جلسة يفتحها المستخدم تبقى.

## 3-ب. الحذف الفوري بطلب المستخدم («احذف بياناتي») — منفَّذ 2026-12-08

هذا القسم يصف ما بُني فعلًا، لا ما نُوي بناؤه. كل سطر فيه يقابله ملف في الشجرة
واختبار يشغّله `npm test`.

| الطبقة | الملف | ما يضمنه | الاختبار الذي يقيسه |
|---|---|---|---|
| قاعدة البيانات | `supabase/migrations/20261209000000_purge_user_data.sql` | `purge_user_data(p_user_id uuid)` بـ`security invoker`، `search_path` مثبَّت، تنفيذ لـ`service_role` وحده، رفض `null` (22004)، حذف صفوف مستخدم واحد فقط | `tests/purgeUserData.test.ts` (PGlite على المخطط كاملًا: مستخدمان، يُحذف أحدهما ويبقى الآخر) |
| الحارس | `src/lib/csrfGuard.ts` + `src/lib/supabaseWriteGuard.ts` | الترتيب الثابت: هوية ← نفس-الأصل ← حدّ معدّل. الأجنبي يُرفض قبل أن يستهلك حصة صاحبه | `tests/csrfGuard.test.ts` · `tests/supabaseWriteGuard.test.ts` |
| رمز التأكيد | `src/lib/purgeToken.ts` | HMAC-SHA256، مقيَّد بالمستخدم، مهلة 60 ثانية، `timingSafeEqual`، وفشل مغلق بلا سرّ | `tests/purgeToken.test.ts` |
| المسار | `src/app/api/supabase/purge/route.ts` | `requireUser` أولًا، `p_user_id` من التوكن لا من الجسم، حدّ **2/ساعة/مستخدم**، خطوتان (confirm ثم commit) | `tests/purgeRoute.test.ts` |
| الواجهة | `src/components/PurgeDataSection.tsx` | الزرّ معطّل حتى تُكتب «احذف»، ونصّ «لا رجعة»، وخطوة تأكيد أخيرة منفصلة | `tests/purgeSection.test.tsx` |

**لماذا مسار مستقل لا `action: 'purge'` داخل `/api/supabase`:** المزامنة تُنفَّذ
حتى 60 مرة في الدقيقة لأنها حميدة وقابلة للتكرار؛ الحذف لا رجعة فيه. جمعُهما خلف
حدٍّ واحد يعني إما سقفًا واسعًا لعملية لا رجعة فيها، أو سقفًا ضيقًا يعطّل المزامنة.
الفصل يجعل لكل عملية سقفها الصحيح، ويُبقي مفتاح `action` محصورًا في `claim/sync`
حتى لا يتغيّر عقد المسار القائم.

**ما لا يفعله الحذف، صراحةً:**
1. لا يحذف صفّ المستخدم في Supabase Auth — تسجيل الدخول يبقى، والبيانات تذهب.
   **هذه النقاط الثلاث الأولى تظهر للمستخدم في الواجهة قبل الزر نفسه**
   (`src/components/PurgeDataSection.tsx`)، لا في وثيقة يقرأها بعد الفوات.
2. لا يحذف بيانات `localStorage` — تلك تُمسح من الجهاز فقط.
3. لا يُبطل رموز OAuth لدى المزوّد: حذف الصفّ محليًا لا يلغي التفويض في Google أو Notion؛ الإلغاء يحتاج نداءً عند المزوّد لم يُبنَ.
4. لا يُثبت أن كل تكرار لاحق للمزامنة من متصفح مفتوح سيفشل: التبويب الذي بقي
   مفتوحًا قد يعيد كتابة جلسة بعد الحذف. الحارس الموجود هو `user_id` من التوكن
   الصحيح؛ إغلاق هذه الفجوة يحتاج فحصًا زمنيًا في `sync_owned_session` لم يُبنَ بعد.
5. **لا سجل محتوى:** ما يُكتب في السجل أعداد فقط (`[purge] purgedSessions=N …`)،
   ولا يُعاد أي نصّ محذوف إلى الواجهة.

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

**د. مسار الحذف (أُضيف 2026-12-08):** `requireUser` + نفس-الأصل + حدّ 2/ساعة/مستخدم
+ رمز تأكيد موقّع. إثبات أن مالكًا لا يستطيع محو بيانات غيره يقع في طبقتين:
`tests/purgeUserData.test.ts` (SQL: مستخدمان، يُحذف واحد) و`tests/purgeRoute.test.ts`
(المسار: رمز موقّع لمستخدم آخر ⇒ 403 ولا نداء RPC).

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

**دليل حزمة «احذف بياناتي» (2026-12-08) — محلي لا إنتاجي:**

| الفحص | النتيجة |
|---|---|
| اختبار العزل SQL | `tests/purgeUserData.test.ts` على PGlite: مستخدم أ يُحذف، مستخدم ب يبقى بكل صفوفه، والثانية idempotent |
| صلاحيات الدالة | `anon=false · authenticated=false · service_role=true` مُقاسًا بـ`has_function_privilege` في نفس الاختبار |
| CSRF | `origin: https://evil.example` ⇒ 403 `csrf-origin-mismatch` · كوكي بلا `Origin` ⇒ 403 `csrf-origin-required` |
| الحدّ | المحاولة الثالثة في الساعة ⇒ 429 مع `Retry-After` |
| الرمز | لمستخدم آخر ⇒ 403 `token-user-mismatch` · منتهٍ ⇒ 403 `token-expired` · مُلفّق ⇒ 403 `invalid-token` |
| الاستدعاء الحيوي | **لم يُجرَ**: لم تُستدعَ `purge_user_data` على بيانات الإنتاج، ولا يوجد حساب اختبار مُخصَّص للحذف |

**اختبار المهمة اليومية `celasay-retention-daily` نفسها** لم يُنتظر حتى 03:15 UTC: أُثبت
المجدول بمهمة مؤقتة بنفس الأمر ونفس المستخدم (`postgres`) ثم أُزيلت. التشغيل اليومي الأول
سيظهر في `cron.job_run_details` بمعرّف جديد — وهو ما يجب فحصه بعد 24 ساعة:

```sql
select jobid, status, start_time, return_message
from cron.job_run_details where jobid = 1 order by start_time desc limit 3;
```
