# celasay · Arena Agent Mode

**Self-hosted agent workspace: chat with 2027 LLMs, edit files in a live sandboxed preview, and keep every session across devices.**

[![CI](https://github.com/celiaelazamey-arch/celasay/actions/workflows/ci.yml/badge.svg)](https://github.com/celiaelazamey-arch/celasay/actions/workflows/ci.yml)
[![CodeQL](https://github.com/celiaelazamey-arch/celasay/actions/workflows/codeql.yml/badge.svg)](https://github.com/celiaelazamey-arch/celasay/actions/workflows/codeql.yml)

**Live:** https://celasay.vercel.app — sign-in is mandatory (private workspace).

```bash
git clone https://github.com/celiaelazamey-arch/celasay && cd celasay && npm ci && npm run dev
```

Stack: **Next.js 16.5 (Turbopack) · React 19.3 · TypeScript 6.0 (strict) · Tailwind 4.3 · ESLint 10 (flat) · Vitest 5.1 · Node 24/26**

> **Honesty principle:** anything called "real" in this repo is proven live; anything simulated is
> labelled **Demo** in code *and* in the UI. See the claim table below.
>
> ⚠️ **License:** this repository currently has **no license file** — it is *not* open source for
> reuse yet (default copyright applies). Self-hosting is fine; redistribution is not granted.
> See [`docs/GITHUB-REACH-ASSESSMENT.md`](docs/GITHUB-REACH-ASSESSMENT.md) §2.

تقرير الجاهزية التفصيلي قبل الإصلاحات (54/100) وخطة المعالجة: [`docs/AUDIT_2027.md`](docs/AUDIT_2027.md).
تقرير التحقق الحقيقي 100% (5 ديسمبر 2026 — إكمال شروط الإغلاق): [`docs/real-verification-2026-12-05.md`](docs/real-verification-2026-12-05.md)، وأداة التحقق الذاتية [`tools/verify_real.py`](tools/verify_real.py).

---

## ما هو حقيقي وما هو توضيحي

| الميزة | الحالة | التفاصيل |
|---|---|---|
| تكامل **GitHub** | ✅ حقيقي (قراءة عامة) | `/api/github` يجلب بيانات المستودع وآخر الـ commits من GitHub REST API العام، ويفشل بصدق عند التعطل |
| **المحرك الخارجي LLM** | ✅ حقيقي | نماذج 2027: `gpt-6-luna` (OpenAI)، `gemini-3.6-flash` (Gemini)، `claude-sonnet-4-6` / `claude-sonnet-5-5` (عبر OpenRouter). اختيار النموذج في الواجهة يُرسل فعلياً للمزوّد مع سجل المحادثة ومحتويات الملفات (بحدود حجم) |
| **البث المباشر SSE + الإيقاف** | ✅ حقيقي | وضع `Direct` يبث توكنات المزوّد فورياً (SSE)؛ زر **إيقاف** يُلغي الطلب فعلياً عبر `AbortController` حتى المزوّد. وضع `Agent` يستخدم JSON للتحقق الذري من ملفات المشروع ثم يعرض الرد تدريجياً |
| وضع **Battle** | ✅ حقيقي (بمزوّدَين) / ⚠️ Demo | عند توفر **مزوّدين مختلفين** (مثلاً `GEMINI_API_KEY` + `OPENAI_API_KEY` أو `OPENROUTER_API_KEY`) تُستدعى نماذج مختلفة فعلاً (A ≠ B). إن توفر مزوّد واحد أو لا شيء، يُعرض بصدق أن العرض **محاكاة** ولا يُدّعى تشغيل نفس النموذج مرتين |
| **حفظ واستعادة Supabase** | ✅ حقيقي | عبر `/api/supabase` والدالة الذرية `sync_owned_session` (`service_role` فقط). استعادة الجلسات والرسائل والملفات تلقائياً عند الدخول من جهاز جديد |
| **Vercel** | ✅ حقيقي (برابط/توكن) | رابط استيراد بنقرة واحدة دائماً؛ استدعاءات API المباشرة تتطلب `VERCEL_TOKEN` — وبدونه يعرض «غير متصل» بصدق |
| **Google Drive** | ✅ حقيقي (OAuth 2.0 + PKCE) | ربط فعلي بحساب المستخدم بعد موافقته عبر `/api/connectors/google-drive/*` — نطاق `drive.file` (ملفات التطبيق فقط) + `userinfo.email`؛ الرموز تُخزَّن مشفَّرة (AES-256-GCM) في `user_connectors` (RLS) |
| **Notion** | ✅ حقيقي (OAuth 2.0) — غير مهيأ بعد | مسار موحّد كامل (`status/connect/callback/disconnect`) مع تخزين مشفَّر في `user_connectors`؛ يتطلب `NOTION_CLIENT_ID`/`NOTION_CLIENT_SECRET` في Production — وحتىها يعرض «غير مهيأ» بصدق |
| **حساب GitHub (OAuth)** | ✅ حقيقي (OAuth — هوية فقط) — غير مهيأ بعد | ربط الحساب بنطاقَي `read:user user:email` فقط؛ رموز غير منتهية تُخزَّن مشفَّرة مع **إبطال فعلي عند الفصل**؛ يتطلب `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` |
| **Linear (OAuth + PKCE)** | ✅ حقيقي (OAuth2 + PKCE S256) — غير مهيأ بعد | نطاق `read` فقط؛ زوج مُدوَّر (وصول 24 ساعة + تجديد 30 يوماً) بتشفير كامل وإبطال فعلي للزوج عند الفصل؛ يتطلب `LINEAR_CLIENT_ID`/`LINEAR_CLIENT_SECRET` |
| **Dropbox (OAuth + PKCE)** | ✅ حقيقي (OAuth2 + PKCE S256) — غير مهيأ بعد | نطاق `account_info.read` فقط؛ `token_access_type=offline` بزوج مُدوَّر مشفَّر وإبطال فعلي للزوج عند الفصل (`/2/auth/token/revoke`)؛ يتطلب `DROPBOX_CLIENT_ID`/`DROPBOX_CLIENT_SECRET` |
| **المعاينة الحية** | ✅ حقيقي (HTML/CSS/JS) | تغليف الملفات في iframe بـ `sandbox="allow-scripts"` (بدون `allow-same-origin`) وCSP صارمة تمنع كل الشبكات (`connect-src 'none'`). ملفات `.tsx/.ts` بدون `index.html` تعرض إشعاراً صادقاً بأنها تحتاج Bundler |
| محرك الوكيل **المدمج (`builtin`)** | ⚠️ توضيحي (Demo) | ردود بقوالب مضمّنة واستدعاءات أدوات محاكاة — **موسومة «محاكاة»**، وأي فشل في الاتصال بالمزوّد الحقيقي يظهر مع سببه أعلى الرد |
| **لوحة الصدارة** | ⚠️ لقطة ثابتة | بيانات تجريبية موسومة «Static demo snapshot» |
| **الطرفية** | ⚠️ محاكاة | الأوامر mocked محلياً — `help` يوضح ذلك صراحة |
| 9 تكاملات سحابية (Gmail, Notion, Linear, …) | ⚠️ واجهات توضيحية | أزرار تبديل + روابط خارجية؛ **ليست متصلة بحساباتك** (شارة `connected` تُشتق من الفحص الحي لـ Supabase/Vercel/GitHub/Google Drive فقط) |

---

## نموذج الأمان (مسار أ — 2027)

0. **تسجيل الدخول إجباري (Fail-Closed)**: كل مسارات `/api/agent`، `/api/vercel`، `/api/supabase`، `/api/github` تستدعي `requireUser` أولاً (401 بدون توكن صالح، 503 إن لم تُهيأ مفاتيح Supabase أو تعذّر التحقق). **ملاحظة:** التسجيل الذاتي مفتوح افتراضياً في Supabase؛ لجعل التطبيق خاصاً عطّل «Allow new users to sign up» في إعدادات Supabase Auth.
1. **قاعدة البيانات الذرية**: RLS مرفوض افتراضياً (لا سياسات anon/authenticated). كل الكتابات تمر بمعاملة واحدة `public.sync_owned_session` (صلاحية `EXECUTE` محصورة في `service_role`)، مع قفل الصف عند `claim` ومنع إعادة ربط رسائل جلسة أخرى (rollback كامل عند تعارض UUID).
2. **عزل المعاينة وفتح تبويب جديد**: أُلغي فتح `blob:` على نفس الأصل نهائياً. زر التبويب الجديد يفتح `/preview-tab` الذي يستلم الحمولة لمرة واحدة ويعرضها داخل iframe بأصل معتم (opaque origin) وCSP بلا شبكة — فلا يمكن لكود غير موثوق قراءة `localStorage` أو رموز الجلسة أو استدعاء `/api/*`.
3. **حدود المعدل الموزّعة (Upstash Redis)**: نافذة منزلقة مشتركة عبر كل نسخ Serverless مربوطة بـ `user.id` الموثّق + حارس IP (`/api/agent` ‏15/دقيقة، `/api/vercel` ‏10/دقيقة والنشر 3/ساعة، `/api/supabase` ‏60 كتابة/دقيقة، التحقق من التوكن 120/دقيقة/IP). يقرأ `UPSTASH_REDIS_REST_*` أو `KV_REST_API_*` (حقن Vercel Marketplace تلقائياً)، ويرفض روابط `rediss://` غير المتوافقة مع REST، وبمهلة قصوى 2.5 ثانية يعود إلى الحارس المحلي المُلزِم (دون fail-open). عند عدم التهيئة يُبلغ `/api/health` بأن `distributedRateLimit: false`.
4. **حراسة SSRF**: كل طلبات `fetch` الصادرة للخوادم الخارجية تستخدم `redirect: 'error'`. عناوين `baseUrl` المخصصة تتطلب HTTPS على المنفذ 443 بلا بيانات اعتماد، وفحص DNS لكل عناوين A/AAAA مع رفض IPv4/IPv6 الخاصة وCGNAT (`100.64/10`) وlink-local وmetadata و`::ffff:` المضمّن والصيغ الرقمية/السداسية. مفاتيح الخادم لا تُرسل أبداً لعنوان مخصص.
5. **فصل المفاتيح**: `GEMINI_API_KEY` مستقل تماماً؛ لا يُرسل `OPENAI_API_KEY` إلى Google تحت أي ظرف.
6. **منع Zip Slip / Path Traversal**: رفض `..`، البادئة `/`، الشرطات العكسية `\`، أحرف التحكم، وبادئات الأقراص في مسارات مساحة العمل، مخرجات LLM، المزامنة السحابية، والمرفقات (تصدير ZIP يطبّع `/` القديم ثم يرفض أي `..`).
7. **ترويسات أمان**: CSP على مستوى التطبيق (`object-src 'none'`، `frame-ancestors 'self'`)، HSTS في الإنتاج، `X-Frame-Options: SAMEORIGIN`، `nosniff`، `Permissions-Policy`، `Cross-Origin-Opener-Policy: same-origin-allow-popups`، وبدون `Access-Control-Allow-Origin: *`.

### حدود متبقية معروفة (بصراحة)
- مفاتيح BYOK التي يضيفها المستخدم تُحفظ في إعدادات المتصفح؛ أما جلسات Supabase النشطة فتستخدم `@supabase/ssr` بنمط PKCE وكوكيز `HttpOnly`، وتُزال أي رموز قديمة من `localStorage`.
- صفحات التطبيق تستخدم CSP بنَوْنس لكل طلب عبر `src/proxy.ts` ولا تسمح بـ `'unsafe-inline'` في `script-src`. الاستثناء الوحيد هو مضيف `/preview-tab` المعزول، حيث يلزم السماح المحدود لتشغيل المعاينة داخل iframe ذي أصل معتم وCSP تمنع الشبكة.
- فحص DNS لـ `baseUrl` المخصص يحدث قبل `fetch`؛ نافذة DNS-rebinding الزمنية (TOCTOU) لا تُغلق نظرياً إلا عبر dispatcher مخصص يثبّت عنوان IP أثناء الاتصال، لذا لا تُرسل مفاتيح الخادم أبداً لعناوين مخصصة ولا تُتبع التحويلات (`redirect: 'error'`).

---

## النشر بنقرة واحدة على Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fceliaelazamey-arch%2Fcelasay&env=TOKEN_ENCRYPTION_KEY%2CNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY%2CSUPABASE_SERVICE_ROLE_KEY%2CNEXT_PUBLIC_SUPABASE_URL%2CADMIN_USER_IDS%2CGOOGLE_CLIENT_ID%2CGOOGLE_CLIENT_SECRET%2CGITHUB_CLIENT_ID%2CGITHUB_CLIENT_SECRET%2CNOTION_CLIENT_ID%2CNOTION_CLIENT_SECRET&envDescription=Core%20auth%2Fsync%20secrets%20plus%20optional%20connector%20OAuth%20pairs&project-name=celasay&repository-name=celasay)

- زر واحد ينسخ المستودع إلى مشروع Vercel جديد ويطلب المتغيرات أعلاه ثم يبني وينشر فوراً.
- **إلزامي للتشغيل:** `TOKEN_ENCRYPTION_KEY` (≥16 حرفاً) + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` + `SUPABASE_SERVICE_ROLE_KEY`.
- **أزواج OAuth (اختيارية — تُظهر بطاقات الربط):** `GOOGLE_CLIENT_ID/SECRET` (callback: `/api/connectors/google-drive/callback`)، `GITHUB_CLIENT_ID/SECRET` (callback: `/api/connectors/github/callback`)، `NOTION_CLIENT_ID/SECRET` (callback: `/api/connectors/notion/callback`)، `LINEAR_CLIENT_ID/SECRET` (callback: `/api/connectors/linear/callback`)، `DROPBOX_CLIENT_ID/SECRET` (callback: `/api/connectors/dropbox/callback`).
- بعد النشر: افتح `/api/health` — بتّات `googleDriveConnectorConfigured` / `githubConnectorConfigured` / `notionConnectorConfigured` تعلن بصراحة ما هيَّأته وما لم تهيّئه بعد.
- النشر الجاري على `celasay.vercel.app` يتم تلقائياً عبر ربط Git (كل دمج إلى `main` = نشر إنتاجي).

## التشغيل المحلي

يتطلب **Node 24 أو 26** (`engines.node` في `package.json`):

```bash
npm ci
cp .env.example .env.local   # املأ المفاتيح المطلوبة
npm run dev                  # http://localhost:3000
```

### متغيرات البيئة

> **تنبيه مهم:** أسرار GitHub Actions **لا تتزامن تلقائياً مع Vercel**. يجب إضافة المفاتيح يدوياً في **Vercel → Project → Settings → Environment Variables** (للبيئات Production وPreview).

| المتغير | إلزامي؟ | الوظيفة |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **إلزامي للدخول** | من **Settings → API Keys**: مفتاح المتصفح العام (`sb_publishable_...` أو `NEXT_PUBLIC_SUPABASE_ANON_KEY`) — بدونه تُغلق كل المسارات بـ 503 |
| `SUPABASE_SERVICE_ROLE_KEY` | للمزامنة السحابية | من **Supabase → Settings → API Keys**: يُفضّل المفتاح السري الجديد `sb_secret_...` (يُرسل في `apikey` فقط) أو `service_role` JWT القديم |
| `NEXT_PUBLIC_SUPABASE_URL` | اختياري | الافتراضي `https://yqzhgogmtscoqejuxplv.supabase.co` |
| `GEMINI_API_KEY` | اختياري | تشغيل `gemini-3.6-flash` الحقيقي (مستقل عن OpenAI) |
| `OPENAI_API_KEY` | اختياري | تشغيل `gpt-6-luna` الحقيقي |
| `OPENROUTER_API_KEY` | اختياري | تشغيل Claude Sonnet 4.6 / 5.5 وبقية النماذج عبر OpenRouter |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | موصى به للإنتاج | رابط **REST** (`https://...upstash.io`) وتوكنه للحدود الموزّعة (أو `KV_REST_API_*` تلقائياً من Vercel Marketplace) |
| `VERCEL_TOKEN` | اختياري | استدعاءات Vercel API المباشرة |
| `TOKEN_ENCRYPTION_KEY` | **إلزامي** | مفتاح تشفير AES-256-GCM (≥16 حرفاً) لصيغة `v1:iv:tag:ct` — بدونه تُرفض مسارات الموصّلات |
| `ADMIN_USER_IDS` | للمشرفين | معرّفات مفصولة بفواصل لبوابات الإدارة (`/api/vercel`، `?deep=true`) |
| أزواج OAuth الخمسة | اختياري | `GOOGLE_CLIENT_ID/SECRET` · `GITHUB_CLIENT_ID/SECRET` · `NOTION_CLIENT_ID/SECRET` · `LINEAR_CLIENT_ID/SECRET` · `DROPBOX_CLIENT_ID/SECRET` — القيم في لوحة Vercel فقط، وكل callback في `docs/*-connector-setup.md` |
| `NEXT_PUBLIC_SITE_URL` | اختياري | `metadataBase` للروابط القانونية (الافتراضي `https://celasay.vercel.app`) |

### تهيئة Supabase

تحتوي `supabase/migrations/` على سبعة ملفات ترحيل. المشروع الحي `yqzhgogmtscoqejuxplv` سليم حالياً (Auth/DB/REST) وسجلّه يتضمن مخطط الجداول، ملكية المستخدم، المزامنة الذرية، ترتيب الرسائل، موصلات المستخدم، وإلغاء صلاحيات تسلسلين. لمشروع جديد طبّق ملفات الترحيل بالترتيب عبر `npx supabase db push` أو SQL Editor.

### تهيئة Upstash Redis

لا يحتاج التطبيق أي Schema داخل Redis — مكتبة `@upstash/ratelimit` تنشئ مفاتيحها تلقائياً تحت البادئة `celasay:rl:*`:

1. **عبر Vercel Marketplace (الأسهل):** من مشروع Vercel → **Storage / Marketplace → Upstash (Redis)** → أنشئ قاعدة **Free** بالاسم الموصى به **`celasay-ratelimit`** في **`us-east-1`** واربطها بالمشروع لبيئتي Production وPreview. يدعم التطبيق متغيرات `KV_REST_API_*` و`UPSTASH_REDIS_REST_*` التي يحقنها Vercel تلقائياً.
2. **يدوياً من Upstash Console:** أنشئ قاعدة Redis: الاسم **`celasay-ratelimit`**، الإقليم الأساسي **`us-east-1` (AWS — نفس إقليم Supabase `yqzhgogmtscoqejuxplv` وVercel `iad1`)**، **بدون Read Regions** (النافذة المنزلقة أحادية الإقليم تكفي ولا تحتاج نسخ قراءة) → من قسم **REST API** انسخ `UPSTASH_REDIS_REST_URL` (يبدأ بـ `https://`، **وليس** `rediss://`) و`UPSTASH_REDIS_REST_TOKEN` إلى Vercel Environment Variables.
3. **التحقق:** بعد النشر افتح `/api/health` وتأكد من `"distributedRateLimit": true`.

---

## السكربتات والتحقق

```bash
npm run dev          # خادم تطوير (0.0.0.0:3000)
npm run build        # بناء إنتاجي (Next 16 Turbopack)
npm run start        # تشغيل البناء الإنتاجي
npm run lint         # ESLint 10 flat config + قواعد React 19
npm run typecheck    # tsc --noEmit (TypeScript 6.0)
npm test             # Vitest 5.1 — 312 اختباراً في 32 ملفاً (تشمل PGlite لترحيلات Postgres والـ RPC الذرية)
npm run test:e2e     # Playwright (Chromium سطح مكتب + جوال): ترويسات الأمان، بوابة الدخول، احتواء XSS في المعاينة
npm run test:postgres # اختياري: عزل Postgres حقيقي محلي (يتطلب POSTGRES_BIN)
python3 tools/verify_real.py  # سحر بايثون: تحقق «الحقيقي 100%» — يشغّل كل الفحوصات فعلياً ويبني بطاقة + قراراً
```

**CI** (`.github/workflows/ci.yml`):
- مهمة `verify` على مصفوفة **Node 24 و26**: `npm ci` → `npm audit --audit-level=high` (حالياً **0 ثغرات**) → lint → typecheck → 312 اختباراً → بناء إنتاجي بدون تمرير مفاتيح LLM لعملية البناء.
- مهمة `e2e` على Node 24: تثبيت Chromium وتشغيل اختبارات Playwright.

---

## البنية

```
src/
├── app/
│   ├── layout.tsx            # SSR lang="ar" dir="rtl"، metadataBase، viewportFit
│   ├── page.tsx              # الجلسات، SSE + AbortController، استعادة سحابية، تخطيط h-dvh للجوال
│   ├── preview-tab/page.tsx  # مضيف تبويب المعاينة المعزول (opaque-origin iframe)
│   └── api/
│       ├── agent/route.ts    # requireUser → Upstash limit → SSE/Battle/Agent JSON
│       ├── github/route.ts   # GitHub API حقيقي (redirect:error + حد مستخدم)
│       ├── health/route.ts   # فحص جاهزية بقيم منطقية فقط (بلا أسرار) + ?deep=true إداري (بوابة ADMIN_USER_IDS: حالة Supabase/Redis وزمن الاستجابة)
│       ├── supabase/route.ts # قراءة/استعادة مقيدة بـ user_id + RPC sync_owned_session
│       └── vercel/route.ts   # رابط استيراد / API بتوكن + حدود نشر
├── lib/
│   ├── models.ts             # كتالوج نماذج 2027 + ترحيل المعرفات المتقاعدة + فصل المفاتيح
│   ├── agentEngine.ts        # سياق السجل والملفات، SSE حقيقي، JSON آمن، تنقية المسارات
│   ├── ssrfGuard.ts          # تحقق DNS لكل عناوين A/AAAA + HTTPS/443
│   ├── redis.ts              # عميل Upstash Redis الموحّد (REST + KV fallback + مهلة AbortSignal)
│   ├── rateLimit.ts          # Upstash Ratelimit + تصنيف IPv4/IPv6/CGNAT
│   ├── previewBundle.ts      # تغليف المعاينة + PREVIEW_CSP بلا شبكة + إشعار TSX
│   ├── requireAuth.ts        # بوابة التوكن الإلزامية + حد IP للتحقق
│   ├── workspace.ts          # sanitizeWorkspacePath ودمج الملفات
│   ├── focusTrap.ts          # مصيدة تركيز لوحة المفاتيح للنوافذ
│   └── storage.ts            # ترطيب localStorage بتحقق حقل-بحقل وترحيل النماذج
├── components/               # Sidebar (درج جوال)، AgentChatPanel (إيقاف/مرفقات)، WorkspaceStudio، Modals
└── types/arena.ts            # أنواع TypeScript المشتركة
```

---

## External Resources (روابط — ليست تكاملات برمجية)

| المورد | الرابط / المعرّف |
|---|---|
| GitHub Repository | `https://github.com/celiaelazamey-arch/celasay` |
| Vercel Production | `https://celasay.vercel.app` |
| Supabase Project (Live) | `yqzhgogmtscoqejuxplv` |
| Notion Hub | `https://app.notion.com/p/Celasay-Arena-Agent-Hub-42bf7e409712813b9ca8e09e2f16d25f` |
| Google Drive Folder | `https://drive.google.com/drive/folders/1y8nFV2qckekaqpzeeM9PxpgLz1IuYhZK` |
| Linear CEL-12 | `https://linear.app/celia-s/issue/CEL-12` |
| Dropbox Backup | `/Celasay-Workspace` |

---

## English summary

An Arena-style agent workspace upgraded for **2027**: Next.js 16.5 (Turbopack), React 19.3, Tailwind 4.3, ESLint 10 flat, Vitest 5.1, TypeScript 6.0, Node 24/26. **Real:** mandatory Supabase sign-in on every API route; 2027 models (`gpt-6-luna`, `gemini-3.6-flash`, `claude-sonnet-4-6`/`5-5`) wired end-to-end with conversation history and bounded workspace context; real upstream SSE streaming and `AbortController` stop; true 2-distinct-model Battle when ≥2 providers are configured; atomic `sync_owned_session` Supabase RPC + cross-device cloud restore; opaque-origin zero-network preview (including `/preview-tab` instead of same-origin `blob:`); Upstash Redis distributed rate limiting; DNS-aware SSRF protection with `redirect: 'error'`; strict path/ZIP traversal rejection; zero `npm audit` vulnerabilities. **Clearly labeled Demo:** built-in scripted engine (with visible fallback reasons), static leaderboard snapshot, simulated terminal, and link-only cloud connectors.
