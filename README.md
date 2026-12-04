# Celasay · Arena Agent Mode (`celiaelazamey-arch/celasay`)

منصة **Arena Agent Mode** مبنية بـ Next.js 15 + TypeScript (strict): محادثة وكيل، معاينة حية معزولة (sandboxed iframe)، استوديو ملفات وكود، طرفية تجريبية، ووضع مقارنة (Battle).

> **مبدأ الصدق في هذا المستودع:** ما هو حقيقي موسوم "حقيقي"، وما هو عرض توضيحي موسوم "Demo/محاكاة" — داخل الكود وداخل الواجهة.

---

## ما هو حقيقي وما هو توضيحي

| الميزة | الحالة | التفاصيل |
|---|---|---|
| تكامل **GitHub** | ✅ حقيقي | `/api/github` يجلب بيانات المستودع وآخر الـ commits من GitHub API العام، ويفشل بصدق عند التعطل (لا commits وهمية) |
| **المحرك الخارجي LLM** | ✅ حقيقي | OpenAI / OpenRouter / Gemini + `baseUrl` مخصص (مع حراسة SSRF ومنع المفاتيح الخادمية) — الردود موسومة «LLM خارجي» |
| **حفظ Supabase** | ✅ حقيقي (يتطلب تهيئة) | عبر بوابة `/api/supabase` بمفتاح الخدمة من متغيرات البيئة؛ الجلسات مملوكة لحساب المستخدم المسجّل (`user_id`) |
| **Vercel** | ✅ حقيقي (برابط/توكن) | رابط استيراد بنقرة واحدة دائماً؛ استدعاءات API المباشرة تتطلب `VERCEL_TOKEN` — وبدونه يعرض «غير متصل» بصدق |
| **المعاينة الحية** | ✅ حقيقي | تغليف ملفات مساحة العمل وحقنها في iframe بـ `sandbox` بدون `allow-same-origin` |
| محرك الوكيل **المدمج** | ⚠️ توضيحي (Demo) | ردود بقوالب مضمّنة واستدعاءات أدوات محاكاة — **موسومة بشارة «محاكاة» في المحادثة** |
| وضع **Battle** | ⚠️ توضيحي (Demo) | المرشحان من قوالب المحرك المدمج — موسوم داخل الواجهة |
| **لوحة الصدارة** | ⚠️ لقطة ثابتة | بيانات تجريبية موسومة «Static demo snapshot» |
| **الطرفية** | ⚠️ محاكاة | الأوامر mocked محلياً — `help` يقول ذلك صراحة |
| 9 تكاملات سحابية (Gmail, Notion, Linear, …) | ⚠️ واجهات توضيحية | أزرار تبديل + روابط لموارد خارجية؛ **ليست متصلة بحساباتك** (موسومة Demo في المركز) |

---

## نموذج الأمان (بعد المراجعة)

0. **تسجيل الدخول إجباري**: الزائر غير المسجّل يرى شاشة تسجيل الدخول فقط. والأهم أن كل مسارات `/api/*` ترفض أي طلب لا يحمل رمز دخول Supabase صالحاً (401) عبر `src/lib/requireAuth.ts`، فلا تُستخدم مفاتيح الـ LLM ولا بوابة قاعدة البيانات من خارج حساب مسجّل. يتطلب `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (بدونه لا يستطيع أحد الدخول). **ملاحظة:** هذا لا يمنع إنشاء حسابات جديدة؛ لجعل التطبيق خاصاً عطّل «Allow new users to sign up» في إعدادات Supabase Auth.
1. **قاعدة البيانات**: سياسات RLS مرفوضة افتراضياً (deny-by-default) — لا توجد سياسات anon، والمفاتيح غير مكتوبة في الكود. الوصول الوحيد هو `/api/supabase` بمفتاح الخدمة (server-side).
2. **ملكية الجلسات**: كل جلسة مرتبطة بـ `user_id` للحساب المسجّل (الجلسات المجهولة القديمة تُنقل للحساب عند أول مزامنة من نفس المتصفح عبر `ownerToken`)؛ البوابة تتحقق من الملكية قبل أي كتابة (403 عند عدم التطابق) وتقصّ الرسائل الأقدم من آخر 50 لتبقى السحابة محدودة الحجم.
3. **CORS**: أُلغي `Access-Control-Allow-Origin: *` من كل المسارات؛ ترويسات أمان إضافية (nosniff, Referrer-Policy, Permissions-Policy).
4. **حدود المعدل**: `/api/agent` ‏15 طلب/دقيقة و`/api/vercel` ‏10/دقيقة (والنشر 3/ساعة) لكل IP — في الذاكرة best-effort لكل نسخة خادم.
5. **حراسة SSRF**: `baseUrl` مخصص يجب أن يكون HTTPS عاماً؛ عناوين الشبكة الخاصة وروابط cloud-metadata تُرفض، ومفاتيح البيئة لا تُرسل إلا لنقاط الموفّرين المعروفة.
6. **تنقية المدخلات**: كل حمولة API (prompt/files/apiSettings/messages) تُفحص وتُقصّ؛ مخرجات LLM تُعقم ويُشتق لغة الملفات من الامتداد لا من نص النموذج.
7. **مفاتيح المستخدم**: تُحفظ في localStorage (بإخلاء مسؤولية موسوم في الإعدادات) — لا تشارك مفاتيح حساسة على جهاز مشترك.

---

## التشغيل المحلي

```bash
npm install
npm run dev        # http://localhost:3000
```

### متغيرات البيئة (انسخ `.env.example` إلى `.env.local`)

| المتغير | إلزامي؟ | الوظيفة |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | للمزامنة السحابية | مفتاح الخدمة (خادم فقط) — بدونه يعرض التطبيق «غير متصل» بصدق |
| `NEXT_PUBLIC_SUPABASE_URL` | اختياري | افتراضيه يبني من project ref |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | لتسجيل الدخول | المفتاح العام للمتصفح (`sb_publishable_...`)؛ يُقبل أيضًا الاسم القديم `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| `OPENROUTER_API_KEY` / `OPENAI_API_KEY` | اختياري | تشغيل المحرك الخارجي لمستخدمي «builtin» |
| `VERCEL_TOKEN` | اختياري | استدعاءات Vercel API المباشرة |

### تهيئة Supabase (مرة واحدة)

طبّق ملفات `supabase/migrations/` بالترتيب على مشروعك. الملف الأول (`20261203000000_init_schema.sql`) idempotent: ينشئ الجداول، يضيف عمود `owner_token`، يسقط السياسات المفتوحة القديمة، ويشدّ الصلاحيات. الملف الثاني يضيف عمود `user_id` لتسجيل الدخول.

```
# عبر Supabase CLI (مثبّت كاعتماد تطوير)
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --remote

# أو يدويًا
Supabase Dashboard → SQL Editor → New query → لصق كل ملف بالترتيب → Run
```

---

## السكربتات

```bash
npm run dev        # خادم تطوير
npm run build      # بناء إنتاجي
npm run start      # تشغيل البناء
npm run lint       # ESLint (next/core-web-vitals)
npm run typecheck  # tsc --noEmit
npm test           # Vitest (87 اختباراً: bundler، محرك، حد معدل، دوال مساحة العمل، المصادقة وإلزام الدخول)
```

يوجد CI (`.github/workflows/ci.yml`) يشغّل lint + typecheck + tests + build على كل push وPR.

---

## البنية

```
src/
├── app/
│   ├── page.tsx              # التطبيق الرئيسي (جلسات، إرسال، طرفية محاكاة)
│   └── api/
│       ├── agent/route.ts    # حد معدل + تنقية + محرك خارجي ثم مدمج (simulated)
│       ├── github/route.ts   # GitHub API حقيقي بفشل صادق
│       ├── supabase/route.ts # بوابة ملكية + service key من env فقط
│       └── vercel/route.ts   # رابط استيراد / API بتوكن + حدود معدل
├── lib/
│   ├── agentEngine.ts        # المحرك (خارجي/مدمج) + detectIntent + وسم المحاكاة
│   ├── templates/            # قوالب المعاينة الخمسة (ملفات منفصلة)
│   ├── previewBundle.ts      # تغليف الملفات للمعاينة (مُصلَح ومُختبَر)
│   ├── workspace.ts          # دوال مشتركة: لغة الملفات، دمج آمن، معرّفات UUID
│   ├── storage.ts            # ترطيب/حفظ localStorage بتحقق حقل-بحقل
│   └── rateLimit.ts          # حد معدل in-memory + حراسة SSRF
├── components/               # Sidebar, AgentChatPanel, WorkspaceStudio, …
├── data/arenaData.ts         # بيانات ثابتة (نماذج،موصلات، لوحة صدارة)
└── types/arena.ts            # أنواع TypeScript
supabase/migrations/          # مخطط قاعدة البيانات + نموذج الأمان (ملفات ترحيل)
supabase/config.jsonc         # إعدادات Supabase CLI
```

---

## External Resources (روابط — ليست تكاملات برمجية)

روابط لموارد خارجية أنشأها صاحب المشروع (Notion, Google Drive/Docs/Sheets/Slides, Linear, Dropbox). التطبيق **لا يتصل** بها برمجياً؛ تظهر كواجهات توضيحية مع روابط مباشرة.

| المورد | الرابط |
|---|---|
| GitHub Repository | `https://github.com/celiaelazamey-arch/celasay` |
| Vercel Production | `https://celasay.vercel.app` |
| Supabase Project | `fjvwinhmqrgpegcpkwwb` |
| Notion Hub | `https://app.notion.com/p/Celasay-Arena-Agent-Hub-42bf7e409712813b9ca8e09e2f16d25f` |
| Google Drive Folder | `https://drive.google.com/drive/folders/1y8nFV2qckekaqpzeeM9PxpgLz1IuYhZK` |
| Linear CEL-12 | `https://linear.app/celia-s/issue/CEL-12` |
| Dropbox Backup | `/Celasay-Workspace` |

---

## English summary

An Arena-style autonomous agent workspace (Next.js 15, TS strict, Tailwind). **Sign-in is mandatory:** signed-out visitors only get the sign-in screen and every `/api/*` route rejects requests without a valid Supabase access token. **Real:** GitHub public-API integration, external LLM execution (OpenAI/OpenRouter/Gemini with SSRF guards), owner-scoped Supabase persistence via a server gateway, Vercel one-click import, sandboxed live preview. **Clearly-labeled demo:** built-in scripted agent engine, battle mode, leaderboard snapshot, sandbox terminal, and the nine non-live cloud connectors. Security: deny-by-default RLS, no hardcoded keys, rate limiting, no wildcard CORS, input/output sanitization. Verified by ESLint, `tsc --noEmit`, 87 Vitest tests, and CI.