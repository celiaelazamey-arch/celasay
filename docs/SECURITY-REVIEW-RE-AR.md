# مراجعة من زاوية الهندسة العكسية — `celasay` (2026-12-15)

> **المنهج:** قراءة الكود والبناء **كما يبدأ مهاجم من الخارج**: الحزمة المكشوفة في
> المتصفح، تعداد المسارات، الأسرار المضمَّنة، ثم الحصون التي تُفشل كل مسار. الصندوق
> **بلا شبكة** إلى الموقع الحيّ، فكل ادعاء هنا مقروء من المصدر/البناء ومُرقَّم بمكانه.
> قراءة فقط — لم يُغيَّر ملف في هذه المراجعة.
>
> **لا يكرر:** أدلّة إغلاق P0-1 في [OWNER-SETTINGS.md](OWNER-SETTINGS.md) §3-ب ·
> الحدود المقيسة في [KNOWN-LIMITS.md](KNOWN-LIMITS.md) · تقييم الجاهزية في
> [AUDIT_2027.md](AUDIT_2027.md).

## 1. النظرة الأولى: ما يراه المهاجم

### الحزمة في المتصفح

| ما يُ看见 في bundle | التقييم |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` + `PUBLISHABLE_KEY`/`ANON_KEY` | **بالتصميم** — الحماية كلها على RLS (§3-P1) |
| `NEXT_PUBLIC_SITE_URL` / `COMMIT_SHA` / `GOOGLE_SITE_VERIFICATION` | معلومات عنية مقصودة — بلا أثر |
| `NEXT_PUBLIC_VERCEL_TEAM_SLUG` (`src/lib/vercelStatus.ts:13`) | بلا أثر: قيمته الافتراضية = slug العام `celiaelazamey-arch` أصلًا |
| بيانات `src/data/*` (arenaData, nexusMap) | محتوى موقع مقصود |
| مسارات `src/app/api/**/route.ts` (**41** مسارًا) | قابلة للتعداد من البناء — وكلها محمية (§2) |

**سجل سلبي (فحص فعلي، لا افتراض):**

- أسرار مُضمَّنة في `src/`: **صفر نتائج** لأنماط `sk-…` / `ghp_…` / `AKIA…` / `Bearer …`.
- ملفات `.env` حقيقية في git: **لا** — `.env.example` فقط (`git ls-files`).
- خرائط مصدر للمتصفح: **معطّلة** (لا `productionBrowserSourceMaps` في `next.config`).
- `'use server'`: **غير موجود** — سطح الطفرات = مسارات الـAPI فقط.
- `poweredByHeader: false` + ترويسات أمان أساسية من `next.config`.

### الواجهة المفتوحة بلا مصادقة (9 مسارات، بالتصميم)

`auth/signin|signup|session|callback|oauth|signout` — الستة **rate-limited** (عدّادان لكل
مسار) لأنها تُنشئ الجلسة · `/api/health` (أرقام وجود فقط، **لا قيم env** — تعليق مكتوب
في `src/app/api/health/route.ts:106`) · `robots.txt` و`sitemap.xml`. ومن الـ41 مسارًا داخل `src/app/api`: **35 تستدعي
`requireUser`** (منها `/api/health` في وضع `?deep=true` وحده) والستة المتبقية هي
مسارات auth المذكورة أعلاه — بلا استثناء مخفي.

## 2. الحصون المؤكدة (أدلة من الكود)

1. **الجدار:** `src/proxy.ts` — CSP بـ`nonce` عشوائي لكل طلب + `strict-dynamic` +
   `frame-ancestors` (الافتراضي `self`؛ أي allowlist عبر `PREVIEW_FRAME_ANCESTORS`
   الصريح فقط) + `X-Frame-Options` يُضبط من نفس الملف لا من الإعدادات.
2. **المصادقة:** `src/lib/requireAuth.ts` — **فشل مُغلق** (بلا مفتاح Supabase لا تُخدَم
   خدمة)، كوكي `HttpOnly` أو `Bearer`، حارس `x-expected-user` (‎409 عند تغيّر الحساب في
   تبويب قديم)، سياسة MFA/`AAL2`.
3. **CSRF:** `src/lib/csrfGuard.ts` — قاعدة ثلاثية صريحة لا تعتمد على `SameSite`:
   `Origin` مطابق ⟵ يُقبل · غائب و`Referer` موجود ⟵ يُفحص بنفس القاعدة · **`Origin: null`
   يُرفض** مع كوكي الجلسة · وكلاهما غائب ⟵ يُرفض مع كوكي (ويُقبل مع `Authorization`
   لأن المتصفح لا يرسل التوكنات تلقائيًا).
4. **المسارات الحسّاسة (مقتطفات مُقرَأة):**
   - `POST /api/supabase/purge` — `PURGE_OPS_ENABLED` افتراضيًا مغلق + `requireUser` +
     توقيعات purge مربوطة بـ`jti` وبصمة المعاينة + استهلاك الموافقة مرة واحدة +
     `enforceRateLimit` + `guardWriteRequest`.
   - `/api/vercel` — `requireUser` + `checkCookieSameOrigin` + موافقة نشر موقّعة
     (`issueConsent`/`verifyAndConsume`) + `ADMIN_USER_IDS` يُقرأ **من الخادم فقط** +
     `isDeployHalted` + allowlists صارمة (`SCOPE_ID_RE`, `GIT_SHA_RE`).
   - `/api/agent/queue/drain` — هوية مزدوجة: `Bearer $CRON_SECRET` عبر `safeEquals`
     (ثابت الزمن) للمجدول، أو المستخدم لمهامه وحدها بحدّ ضيق.
   - بوابة `/api/supabase` — كل الكتابات داخل `public.sync_owned_session` (معاملة
     واحدة، `service-role` فقط لـEXECUTE، فحص ملكية)؛ غياب الترحيل ⟵ **502** لا SQL
     بديل.
5. **حدّ المعدّل:** `src/lib/rateLimit.ts` — مؤقّت الـfail-open المدمج في SDK
   **معطّل**؛ عند فشل/مهلة Upstash ⟵ رجوع إلى الحارس المحلي (`memory-fallback`) —
   لا انفتاح على الإطلاق.
6. **OAuth:** الحالة مُ封 sealed ومربوطة بالمستخدم
   (`openSealedOAuthState(sealed, { state, userId })` في مثال
   `connectors/github/callback`) — عدم المطابقة ⟵ رفض ومسح الكوكي.
7. **`/preview-tab`:** مضيف منفصل؛ المستخدم يُعرض في `iframe srcDoc` بـ`sandbox="allow-scripts"`
   **بلا** `allow-same-origin` (origin معتم تمامًا) + تحقق `postMessage`
   (origin/source/type/حدّ `PREVIEW_HANDOFF_MAX_CHARS`) + CSP مدمج يمنع الشبكة — تخفيف
   `script-src` لهذه الصفحة محصور ومبرَّر في التعليق نفسه.
8. **بوابة البيئة (مُثبتة اليوم):** run `49504070712` رفض `arena/*` **قبل أي خطوة**
   (`steps: []`) بتعليق `Branch "…" is not allowed to deploy to Production…` — وحدث هذا
   **رغم** `can_admins_bypass: true` وقت الإثبات (أُغلق لاحقًا @12:53:28Z — الأدلة الكاملة في OWNER-SETTINGS §3-ب).

## 3. الفجوات المرتّبة (كل ما يفيد النظام)

| # | الفجوة | الأثر | الخطوة |
|---|---|---|---|
| **P0** | أسرار النشر: **الانتقال اكتمل 2026-12-15** — `VERCEL_TOKEN` ✓ و`VERCEL_DEPLOY_HOOK_URL` ✓ (نسخة بيئة + حذف النسخة المستودعية) + المتغيّر Plaintext حُذف ✓ — **المتبقي فقط:** مراجعة 9 أسرار ميتة (لا ي-referenceها أي workflow) | بوابة البيئة تحكم أسرار البيئة فقط؛ أي workflow يقرأ سرّ مستودع متبقٍّ | مراجعة الأسرار التسعة في OWNER-SETTINGS §3-ب (شرطها: قيمها موجودة في Vercel/مدير خارجي أولاً) |
| **P1** | `can_admins_bypass` على `Production`: كان `true` (9 قراءات) → **`false` مغلق** @2026-12-15T12:53:28Z | استثناء إداري مفتوح في سياسة أثبتت حاجتها اليوم (رُفض رغم وجوده — لكنه مخاطرة غير محسوبة) | **مُنفَّذ** — نبضة مزدوجة (✓ Save ← ✗ Save) من صفحة البيئة؛ القراءة: `can_admins_bypass: false` (التاريخ: OWNER-SETTINGS §3-ب) |
| **P1** | RLS: **مُغلق — قراءة حية 2026-12-15** (Supabase connector): 8/8 جداول `public` بـ`relrowsecurity=true` و**صفر سياسات** = denial تام لـanon — مطابقةً لتواريخ 2026-12-05 | (الخطر السابق: انحراف بعد migration يجعل مفتاح anon نافذة قراءة) | **مُتحقَّق** — أعد SQL §5 بعد كل migration جديد |
| **P2** | معاينات Vercel (Deployment Protection) | إن كانت المعاينات مفتوحة ⟵ نسخ كاملة للموقع لمن يملك الرابط | Vercel → Project → Deployment Protection: `password` أو `ignore` للفهرسة |
| **P3** | `memory-fallback` لحدّ المعدّل عند تعطّل Upstash | عدّاد على مستوى النسخة الواحدة فقط — **مكتوب صراحة في الكود** ومقصد معلن | مقبول؛ راقب حقل `backend` في السجلات |

## 4. ما لم يُتحقَّق منه هنا (لا يُدّعى)

- السلوك الحيّ لـ`celasay.vercel.app` — لا شبكة من الصندوق؛ الادعاءات من الكود/البناء.
- حالة RLS **الحالية**: **مُتحقَّق منها 2026-12-15** — 8/8 جداول `public`
  `relrowsecurity=true` وصفر سياسات (denial لـanon)، مطابقةً لتواريخ
  AUDIT_2027/FULL-AUDIT — أعد الفحص بعد كل migration (§5).
- وجود أو قيم أسرار المستودع — قراءاتها `403` من الصندوق (نفس حدّ P0-1).

## 5. تحقق RLS — ✓ نُفِّذ 2026-12-15 (قراءة حية عبر Supabase connector)

```sql
-- Supabase → SQL Editor: أي جدول بلا RLS أو بسياسة عامة؟
select c.relname, c.relrowsecurity,
       coalesce((select string_agg(polname || ':' || polcmd, ', ')
                 from pg_policy p where p.polrelid = c.oid), '-') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relrowsecurity, c.relname;
```

**المتوقع:** كل صف `relrowsecurity = true`، وسياسات العرض `polcmd` للجدول المالك فقط —
أي صف بـ`false` أو سياسة `= *` لـ`anon` = فجوة تُسجَّل هنا.

**النتيجة (2026-12-15، `execute_query` على `yqzh`):** 8/8 جداول — `agent_messages`,
`agent_sessions`, `offline_agent_queue`, `response_cache`, `semantic_probe_samples`,
`session_op_idempotency`, `user_connectors`, `workspace_files` — كلها `relrowsecurity=true`
و`policies='-'` (صفر سياسات عامة) = **لا فجوة**.

## 6. خلاصة تنفيذية

النظام **متحصَّن أكثر من المتوسط بوضوح**: لا أسرار في الحزمة، الجدار بـnonce، المصادقة
والـCSRF وحدّ المعدّل كلها «فشل مُغلق» بتصميم مكتوب، والمسارات الحسّاسة تُفتح بعد
ثلاثة أقفال. ما يفصله عن الإغلاق الكامل **ليس كودًا** بل إعدادات المالك: (1) نقل الأسرار
إلى البيئة — وهي الخطوة التي تجعل بوابة `Production` التي أثبتناها اليوم تُحكم ما يستحق
أن تُحكم، (2) تعطيل الاستثناء الإداري، (3) إعادة تحقق RLS بعد كل ترحيل.
