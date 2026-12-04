# تقرير التحقق الشامل — هل Celasay جاهز كنظام 2027؟

- **التاريخ:** 2026-12-04
- **النطاق:** الفرع `arena/6a920635-celasay` (من `main` عند `1d4b658`) + البنية السحابية الحية المتصلة (GitHub · Supabase · Vercel · Linear · Notion)
- **الحكم النهائي:** ❌ **غير جاهز بعد لمعيار نظام إنتاجي في 2027** — التقييم الإجمالي **54 / 100**. البنية نظيفة وتبني وتجتاز اختباراتها الحالية، لكن توجد **مهلة إيقاف نماذج بعد 41 يوماً (14 يناير 2027)**، وثغرات اعتماديات حرجة، ومسارات إنفاق/تسريب أسرار، وفجوات وظيفية جوهرية في الوكيل والمزامنة والجوال.

---

## 1. مصفوفة التقييم (Scorecard)

| المحور | الدرجة | الحالة | الخلاصة |
|---|---:|---|---|
| الحزمة التقنية ودورة حياة الاعتماديات | 4 / 10 | 🔴 حرج | Node 20 منتهي الدعم (EOL)، ESLint 8 منتهي الدعم، Next 15 / React 18 / Tailwind 3 أقدم من إصدارات 2027 |
| الأمان وحماية الأسرار | 4 / 10 | 🔴 حرج | ثغرات Critical/High في `npm audit`، إنفاق مفاتيح الخادم بدون مصادقة، `blob:` بنفس الأصل يكشف `localStorage`، SSRF عبر إعادة التوجيه |
| محرك الوكيل والنماذج (AI) | 3 / 10 | 🔴 حرج | `gpt-4o-mini` و`gpt-4.1` يتوقفان **2027-01-14**؛ `gemini-2.0-flash` متوقف فعلياً؛ لا سياق محادثة؛ Battle يقارن النموذج بنفسه |
| البيانات وSupabase والمصادقة | 6 / 10 | 🟠 متوسط | RLS مغلق افتراضياً على القاعدة الحية ✅، لكن معرّف المشروع في الكود خاطئ، المزامنة كتابة فقط بلا استعادة، وتصادم مفاتيح الرسائل |
| الواجهة، الجوال، RTL، وإمكانية الوصول | 6 / 10 | 🟠 متوسط | تصميم مكتبي أنيق، لكن يتكسر على الجوال، و`dir="rtl"` يتأخر لما بعد الترطيب، وعناصر نقر غير قابلة للوحة المفاتيح |
| الأداء وتجربة التفاعل (INP) | 6 / 10 | 🟠 متوسط | حزمة أولية ممتازة (139 kB)، لكن تسلسل كامل الحالة إلى `localStorage` مع كل ضغطة مفتاح ورفع الجلسة كاملة للسحابة |
| المراقبة والجاهزية التشغيلية | 5 / 10 | 🟠 متوسط | Speed Insights مفعّل، لكن لا تتبع أخطاء، لا قياس تكلفة توكنات، لا `healthcheck`، ولا `metadataBase` |
| الاختبارات وCI والتوثيق | 8 / 10 | 🟢 جيد | Lint + `tsc --strict` + 63 اختبار Vitest + بناء إنتاجي ناجحة، لكن لا E2E ولا فحص `npm audit` في CI، وREADME يذكر «31 اختبار» |

---

## 2. ما تم فحصه فعلياً (أدلة قابلة لإعادة الإنتاج)

| الفحص | الأداة / المصدر | النتيجة الفعلية |
|---|---|---|
| Lint / Typecheck | `npm run lint` ، `tsc --noEmit` | ✅ صفر أخطاء |
| اختبارات الوحدة | `npm test` (Vitest 3.2.7) | ✅ **63/63** في 10 ملفات |
| البناء الإنتاجي | `npm run build` | ✅ نجح — First Load JS للصفحة الرئيسية **139 kB** |
| الثغرات الأمنية | `npm audit` | 🔴 **5 ثغرات: 2 Critical · 1 High · 2 Moderate** |
| حداثة الحزم | `npm outdated` / سجل npm | 🔴 12 حزمة متأخرة بإصدارات رئيسية (major) |
| GitHub CI والنشر | `gh run list` / `gh pr checks` | ✅ CI وVercel (`celasay` و`celasay-m63k`) خضراء، لكن CI يعمل على `node-version: 20` |
| قاعدة Supabase الحية | Supabase connector | ✅ مشروع `yqzhgogmtscoqejuxplv` (`ACTIVE_HEALTHY`, PG 17.6.1)، الجداول الثلاثة موجودة، RLS مفعّل وصفر سياسات عامة — ⚠️ لكن **0 جلسات / 0 رسائل / 0 ملفات / 0 مستخدمين** |
| إعدادات Supabase Auth | Supabase connector (`get_auth_config`) | ⚠️ التسجيل مفتوح للجميع (`disable_signup=false`)، GitHub/Google OAuth **معطّلان**، CAPTCHA معطّل، HIBP معطّل، لا Passkeys، لا SMTP مخصص (حد البريد الافتراضي 2/ساعة) |
| Vercel API | Vercel connector | ⚠️ توكن الحساب الشخصي لا يملك صلاحية الفريق `httpsgithubcomceliaelazamey-archcelapro2` (`list_teams` → Access denied)؛ لم يتسنَّ قراءة متغيرات بيئة الإنتاج أو إصدار Node على Vercel |
| دورة حياة النماذج وNode | مصادر رسمية (مذكورة أدناه) | 🔴 إيقاف OpenAI في 2027-01-14؛ Gemini 2.0 متوقف منذ 2026-06-01؛ Node 26 هو LTS الافتراضي على Vercel |

---

## 3. فجوات حرجة (P0) — يجب حسمها قبل 2027

### P0-1 · توقف النماذج الافتراضية والمختارة (موعد نهائي: 14 يناير 2027)
- **OpenAI:** `gpt-4o-mini` و`gpt-4.1` (المستخدمة في `src/lib/agentEngine.ts:102,113,167` و`src/data/arenaData.ts:31` و`SettingsModal.tsx`) **تتوقف نهائياً في 2027-01-14**، والبديل الرسمي `gpt-6-luna` ([OpenAI Deprecations](https://developers.openai.com/api/docs/deprecations)).
- **Google:** `gemini-2.0-flash` (`agentEngine.ts:109`) **أُوقف فعلياً في 2026-06-01** — أي اختيار لـ Gemini بدون نموذج مخصص يفشل الآن. البديل الرسمي `gemini-3.6-flash` ([Gemini Deprecations](https://ai.google.dev/gemini-api/docs/deprecations)).
- **Anthropic:** `claude-sonnet-4-20250514` أُحيل للتقاعد في 2026-06-15، و`claude-sonnet-4-5` في 2026-11-30، ومثال الواجهة `claude-3.7-sonnet` تقاعد في 2026-02-19. النشط حالياً `claude-sonnet-5-5` / `claude-sonnet-4-6` ([Claude Deprecations](https://platform.claude.com/docs/en/about-claude/model-deprecations)).
- **الأثر:** في 2027 سيفشل المسار الخارجي صامتاً ويرجع دائماً إلى المحرك التجريبي المحاكى (`simulated: true`).
- **الإصلاح:** تحديث `DEFAULT_PROVIDERS` و`SELECTABLE_MODELS` و`LEADERBOARD_DATA`، وجعل قائمة النماذج تُقاد من إعداد مركزي قابل للتحديث أو من `/models`، مع اختبار تعاقدي (contract test) يتحقق من أسماء النماذج.

### P0-2 · ثغرات الاعتماديات وانتهاء دعم Node 20
- **`tinypool <= 2.1.1` (Critical ×2):** Prototype Pollution → RCE في `vitest@3.2.7` (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`). الحل: `vitest@^5.1.2`.
- **`@vitest/mocker` (Moderate ×2):** Path Traversal / Arbitrary File Read + Code Injection (`GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8`).
- **`postcss@8.4.31` المضمّن داخل `next@15.5.29` (High):** XSS عبر `</style>` غير المهرب + قراءة ملفات عشوائية عبر `sourceMappingURL` (`GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`). الحل: `next@^16.5.0`.
- **Node 20:** انتهى دعمه الأمني في **2026-04-30** ([nodejs/Release](https://github.com/nodejs/release))، وما زال مثبتاً في `.github/workflows/ci.yml:21`. Vercel يدعم الآن **26.x (افتراضي)** و24.x و22.x ([Vercel Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)). لا يوجد حقل `engines.node` في `package.json` لتثبيت البيئة.
- **الإصلاح:** تثبيت `"engines": { "node": "24.x" }` (أو `26.x` بعد اختبار التوافق)، وتحديث CI إلى مصفوفة `[24, 26]`، وإضافة خطوة `npm audit --audit-level=high` في CI.

### P0-3 · استنزاف مفاتيح الخادم وعمليات إنتاجية بدون مصادقة
- **`/api/vercel` (`route.ts:30,80`):** إن وُجد `VERCEL_TOKEN` في بيئة الخادم، يستطيع **أي زائر مجهول** إرسال `{ "action": "deploy" }` لنشر `main` إلى **Production** واستهلاك دقائق البناء.
- **`/api/agent` (`agentEngine.ts:141-144`):** أي زائر يرسل `provider: "openai"` مع `apiKey: ""` يستهلك `OPENAI_API_KEY` / `OPENROUTER_API_KEY` الخاص بالمالك.
- **`/api/supabase` (`route.ts:POST`):** لا يوجد عليه rate limit أصلاً؛ أي شخص بأي `ownerToken` عشوائي يمكنه إنشاء جلسات لا نهائية ورفع حتى 100 ملف × 300KB في الطلب إلى قاعدة المالك.
- **حدود المعدل في الذاكرة (`rateLimit.ts`):** لكل نسخة Lambda على حدة وتُصفّر عند cold start؛ حتى مع `clientKey`، إن غاب `x-forwarded-for` يصبح كل المستخدمين `"unknown"` في دلو واحد.
- **ملاحظة عن PR #15:** طلب السحب المفتوح [#15 «Make sign-in mandatory»](https://github.com/celiaelazamey-arch/celasay/pull/15) يضيف `requireUser(req)` ويغلق هذه المسارات خلف تسجيل الدخول، **لكن** بما أن `disable_signup=false` في Supabase الحية، يظل بإمكان أي غريب إنشاء حساب ثم إنفاق مفاتيح الخادم ما لم يُقيَّد التسجيل أو تُفرض حصص موزعة (Upstash / Vercel KV / WAF) لكل `user_id`.

### P0-4 · انكشاف مفاتيح API وجلسة المستخدم عبر «فتح المعاينة في تبويب جديد»
- **الموضع:** `src/components/WorkspaceStudio.tsx:90-94` (`handleOpenExternalPreview`).
- **المشكلة:** فتح `Blob` من نوع `text/html` عبر `window.open(url, '_blank', 'noopener,noreferrer')` يمنح الصفحة **نفس أصل التطبيق** (`https://celasay.vercel.app`). خاصية `noopener` تمنع `window.opener` فقط، **ولا تعزل `localStorage`**.
- **الأثر:** أي JavaScript ضار يولده نموذج خارجي (أو عبر Prompt Injection) ويُفتح في تبويب جديد يستطيع قراءة `celasay_arena_state_v1` (وفيه **مفتاح API الخاص بالمستخدم**) و`celasay_auth_session_v1` (وفيه **`refresh_token`**) و`ownerToken` وإرسالها خارجياً.
- **داخل الـ iframe أيضاً (`WorkspaceStudio.tsx:268`):** `sandbox="allow-scripts allow-forms allow-modals"` بدون `allow-same-origin` جيد، لكن لا توجد ترويسة `<meta http-equiv="Content-Security-Policy">` تمنع الاتصالات الخارجية (`connect-src`) أو إرسال النماذج (`form-action`) أو التنقل التصيدي داخل الإطار.
- **الإصلاح:** تعطيل فتح `blob:` بنفس الأصل (أو تقديم المعاينة من أصل منفصل / مسار معزول بـ CSP صارم و`credentialless`)، وحقن CSP داخل وثيقة المعاينة مثل:
  `default-src 'none'; img-src https: data: blob:; style-src 'unsafe-inline'; font-src https: data:; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'`
  وإزالة `allow-forms allow-modals` ما لم تكن مطلوبة، ونقل جلسة Supabase إلى كوكيز `HttpOnly` عبر `@supabase/ssr` + PKCE.

### P0-5 · انقطاع الربط بين الكود ومشروع Supabase الحقيقي
- الكود كله يشير إلى **`fjvwinhmqrgpegcpkwwb`**:
  `src/app/api/supabase/route.ts:21`، `src/lib/supabaseBrowserAuth.ts:14`، `.env.example:14`، `src/data/arenaData.ts:102-108`، `ConnectorsModal.tsx:298,344`، `README.md`.
- الحساب الحقيقي المتصل (والمذكور في Notion وLinear `CEL-12`) هو **`yqzhgogmtscoqejuxplv`**، وفيه المخطط مطبق لكن **صفر صفوف وصفر مستخدمين**.
- **الأثر:** إن لم تُضبط `NEXT_PUBLIC_SUPABASE_URL` يدوياً في Vercel، فإن تسجيل الدخول والمزامنة يتجهان لمشروع غير تابع للحساب ويفشلان.
- **الإصلاح:** مصدر واحد للحقيقة عبر متغيرات البيئة (مع إزالة المعرّف الصريح من الكود أو تصحيحه)، والتحقق من ضبط `NEXT_PUBLIC_SUPABASE_URL` و`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` و`SUPABASE_SERVICE_ROLE_KEY` في مشروع Vercel الصحيح.

### P0-6 · تعدي الكتابة بين الجلسات في `agent_messages`
- **الموضع:** `supabase/migrations/20261203000000_init_schema.sql:36` (`id text primary key` عالمي) + `src/app/api/supabase/route.ts:403` (`?on_conflict=id` مع `resolution=merge-duplicates` بمفتاح `service_role`).
- **المشكلة:** فحص الملكية في الخطوة 0 يتم على `agent_sessions` فقط. إذا أرسل مهاجم رسالة بمعرّف `id` يخص ضحية داخل جلسة يملكها المهاجم، فإن `ON CONFLICT (id) DO UPDATE` سيعيد كتابة رسالة الضحية وينقل `session_id` إلى جلسة المهاجم. كما أن فشل `checkRes` (سطر 276 `if (checkRes.ok)`) يسقط بصمت ويكمل الكتابة (fail-open).
- **ملاحظة:** PR [#16 «Security-01: atomic Supabase session isolation»](https://github.com/celiaelazamey-arch/celasay/pull/16) (مسودة) يعالج هذا تحديداً بمعاملة PostgreSQL ذرّية (RPC) وإغلاق عند الفشل — يجب إتمام ترحيله وتطبيقه على القاعدة الحية قبل تفعيله.

### P0-7 · حراسة SSRF قابلة للتجاوز + Zip Slip
- **SSRF عبر Redirect (`agentEngine.ts:186`):** `fetch` يتبع التحويلات تلقائياً (`redirect: 'follow'`). رابط HTTPS عام يمر من `isPrivateOrLocalHost` ثم يرد بـ `302` إلى `http://169.254.169.254/...` فيتبعه الخادم.
- **SSRF عبر DNS Rebinding (`rateLimit.ts:60`):** الفحص نصي على IPv4 الحرفي فقط؛ نطاق عام يُحلّ على `127.0.0.1` أو `10.x` يمر. كما لا يحظر `198.18.0.0/15` أو `192.0.0.0/24` أو `224.0.0.0/4` أو `240.0.0.0/4` ولا يتحقق من `<=255`.
- **تسريب مفتاح بين المزودين (`agentEngine.ts:141-144`):** اختيار `gemini` بدون مفتاح مستخدم يلتقط `process.env.OPENAI_API_KEY` ويرسله في ترويسة `Authorization` إلى خوادم Google. يلزم `GEMINI_API_KEY` مستقل أو رفض صريح.
- **Zip Slip (`zipExport.ts:42` + `workspace.ts:68`):** تنقية المسار تمنع `/` في البداية و`\0` فقط، وتسمح بـ `../../...`. ملف ZIP مولّد من نموذج خبيث قد يحتوي مسارات خروج من المجلد عند فك الضغط بأدوات قديمة/برمجية.
- **الإصلاح:** `redirect: 'manual'` ورفض أي تحويل، حلّ DNS (`node:dns/promises.lookup({ all: true, verbatim: true })`) وفحص كل العناوين (IPv4/IPv6) قبل الجلب، تطبيع المسارات بمنع أي مقطع `..` أو `\` في `workspace.ts` و`zipExport.ts`، وإضافة `AbortSignal.timeout(5000)` إلى `verifySupabaseAccessToken` (`supabaseAuth.ts:31`).

---

## 4. فجوات محرك الوكيل والوظائف الأساسية (P1)

1. **الوكيل الخارجي بلا ذاكرة ولا قراءة ملفات:** `page.tsx:337-350` يرسل `prompt` الأخير فقط (لا `messages`)، و`agentEngine.ts:169` يرسل **أسماء الملفات ولغاتها فقط** دون محتواها. النتيجة: النموذج لا يعرف الردود السابقة ولا الكود الحالي ويعيد كتابة ملفات عمياء.
2. **اختيار النموذج شكلي:** `modelId` من القائمة المنسدلة لا يصل أبداً إلى `runExternalLLM`؛ يُستخدم فقط لطباعة الاسم في المحرك التجريبي. كما أن `agentEngine.ts:126` يعيد `null` فوراً عند `provider === 'builtin'`، فلا تُستخدم مفاتيح البيئة أبداً لمستخدمي «builtin» — بعكس ما يعد به `README.md` في جدول متغيرات البيئة.
3. **وضع Battle الحقيقي يقارن النموذج بنفسه:** `src/app/api/agent/route.ts:111-112` يستدعي `runExternalLLM` مرتين **بنفس `apiSettings` ونفس النموذج**، ثم يعلن `Battle (External LLMs)` ويكشف اسمين متطابقين بعد التصويت. كما أن README يقول إن Battle توضيحي فقط بينما الكود يحاول استدعاءً حقيقياً مزدوج التكلفة.
4. **البث الحقيقي غير موجود للمحرك الخارجي:** عند نجاح `runExternalLLM` يعاد `NextResponse.json` مباشرة حتى لو `stream: true`. وبث المحرك التجريبي (`route.ts:174-202`) يدفع كل المقاطع في حلقة متزامنة واحدة بلا تدفق فعلي. كما لا يوجد زر **إيقاف / AbortController** في الواجهة.
5. **هشاشة تحليل JSON:** `JSON.parse(raw)` في `agentEngine.ts:212` بلا `try/catch` مخصص لإصلاح/استخراج JSON، وبلا `max_output_tokens` (خطر قطع JSON)، ومع `response_format: json_object` الذي ترفضه بعض مسارات OpenRouter — أي فشل يسقط صامتاً إلى قوالب المحاكاة. ولا توجد حلقة أدوات حقيقية (Tool Calling / MCP) أو تسجيل لاستهلاك `usage` التوكنات.
6. **المزامنة السحابية «ذات اتجاه واحد»:** `POST /api/supabase` يرفع البيانات، و`GET` يجلب عناوين الجلسات لعرض عددها فقط في `ConnectorsModal`. **لا يوجد أي مسار أو زر لاستعادة الرسائل والملفات** على متصفح/جهاز آخر — تسجيل الدخول من جهاز جديد يعرض مساحة فارغة.
7. **حقل `baseUrl` مفقود من الإعدادات:** `SettingsModal.tsx` لا يعرض حقل `baseUrl` رغم دعمه في الأنواع والخادم، فلا يمكن ضبطه أو مسح قيمة محفوظة قديمة منه.
8. **مصادقة المتصفح قديمة الطراز:** `supabaseBrowserAuth.ts:145` يستخدم Implicit Flow (`#access_token=...`) بدلاً من PKCE الافتراضي في مشاريع Supabase الحديثة، ويخزن `refresh_token` في `localStorage`، وزرا GitHub/Google يظهران رغم أنهما **معطّلان** في إعدادات المشروع الحي (PR #15 يعالج إخفاء المعطّل).

---

## 5. خارطة ترقية الحزمة التقنية لمعيار 2027

الأرقام أدناه هي أحدث الإصدارات الفعلية المستعلم عنها من سجل npm بتاريخ **2026-12-04**:

| الحزمة / الإعداد | الحالي | الأحدث المتاح | التوصية لنظام 2027 |
|---|---|---|---|
| Node.js (CI + Vercel) | CI على `20` (EOL) | `26.x` Active LTS | `engines.node: "24.x"` أو `"26.x"` مع مصفوفة CI `[24, 26]` و`@types/node` مطابق |
| `next` + `eslint-config-next` | `15.5.29` | `16.5.0` | الترقية إلى **16.5.0** (تزيل ثغرة PostCSS العالية). انتبه: `next build` لا يشغّل ESLint بعد الآن، و`middleware.ts` صار `proxy.ts` (Node runtime) ([دليل Next 16](https://nextjs.org/docs/app/guides/upgrading/version-16)) |
| `react` / `react-dom` | `18.3.1` | `19.3.1` | الترقية إلى **19.3.x** + `@types/react@19` (يتطلبها Next 16 عملياً) |
| `eslint` | `8.57.1` (EOL) | `10.16.0` | الانتقال إلى Flat Config (`eslint.config.mjs`) — `eslint-config-next@16.4+` يدعم ESLint 9/10 |
| `tailwindcss` | `3.4.19` + `autoprefixer` | `4.3.5` | الترقية إلى **Tailwind v4** (`@import "tailwindcss"` + `@tailwindcss/postcss` بدون `tailwind.config.ts`/autoprefixer) |
| `vitest` | `3.2.7` | `5.1.2` | الترقية إلى **5.1.2** (تزيل ثغرات `tinypool` Critical و`@vitest/mocker`) |
| `lucide-react` | `0.468.0` | `1.87.0` | الترقية مع مراجعة أي أيقونات أُعيدت تسميتها |
| `typescript` | `5.9.3` (المثبت) | `7.0.2` | البقاء على **TS 5.9/6.x المستقر** أولاً مع `target: "ES2022"` (حالياً `ES2017` في `tsconfig.json`)؛ TS 7 الأصلي بعد التأكد من توافق أدوات ESLint/Next |
| ترويسات الأمان (`next.config.mjs`) | `nosniff`, `Referrer-Policy`, `Permissions-Policy` | — | إضافة `Content-Security-Policy` بنَوْنس (nonce) عبر `proxy.ts`، `Strict-Transport-Security`، `frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin` |

---

## 6. تجربة المستخدم، الجوال، RTL، وإمكانية الوصول (P1/P2)

- **انهيار التخطيط على الجوال (`page.tsx:557`):** الحاوية `flex` أفقية دائماً مع `overflow-hidden`. عندما تكون `workspaceOpen = true` (وهي الافتراضية)، تظهر المحادثة و`WorkspaceStudio` جنباً إلى جنب على شاشة هاتف بعرض 360px فتُسحق المحادثة، والشريط الجانبي (`w-72` / `w-16`) لا يملك درجاً للجوال. استخدم `h-dvh` بدلاً من `h-screen`، وتبويبات/Overlay للجوال تحت `lg`.
- **اتجاه RTL متأخر:** `layout.tsx:16` يخرج `<html lang="ar" className="dark">` بلا `dir="rtl"`، ثم يضبطه `useEffect` بعد الترطيب (`page.tsx:228`) → وميض وقفزة اتجاه أولية. اجعل الافتراضي `dir="rtl"` في SSR واضبطه قبل الرسم عبر سكربت تهيئة صغير أو كوكي لغة.
- **إمكانية الوصول (a11y):**
  - `ToolCallItem` (`AgentChatPanel.tsx:118`) وعناصر الجلسات (`Sidebar.tsx:179`) وبطاقات الموصلات (`ConnectorsModal.tsx:357`) تستخدم `<div onClick>` بدون `role="button"` أو `tabIndex` أو معالجة Enter/Space.
  - زر حذف الجلسة `opacity-0 group-hover:opacity-100` (`Sidebar.tsx:191`) غير قابل للوصول باللمس أو لوحة المفاتيح (أضف `focus-visible:opacity-100` وإظهاره على الجوال).
  - الحوارات (Modal) تضبط التركيز الأولي وEscape لكن بلا **Focus Trap** ولا إرجاع للتركيز عند الإغلاق.
- **التمرير أثناء البث:** `AgentChatPanel.tsx:239` يستدعي `scrollIntoView({ behavior: 'smooth' })` عند كل تحديث لـ `messages`، ما يختطف التمرير من المستخدم أثناء القراءة ويسبب تقطعاً. مرّر تلقائياً فقط إذا كان المستخدم قرب القاع.
- **المرفقات بلا حدود:** `AgentChatPanel.tsx:246` يقرأ أي ملف بـ `file.text()` بلا حد للحجم أو فحص للنوع — إرفاق ملف ثنائي كبير يجمّد الصفحة ويفجر حصة `localStorage`. ضع حداً (مثلاً 200KB/ملف، 10 ملفات، امتدادات نصية فقط).
- **صدق الواجهة:**
  - بطاقة Supabase في الشبكة موسومة دائماً `connected: true` → «متصل فعلياً (Live)» (`arenaData.ts:108`) حتى عندما يعرض القسم العلوي «غير متصلة الآن» لغياب المفتاح.
  - تبويب «مزامنة GitHub / Diff» (`WorkspaceStudio.tsx:495`) يعرض أول 18 سطراً من الملف مسبوقة بـ `+` وليس فرقاً حقيقياً مقابل `originalContent`، وزر Commit يحفظ لقطة محلية فقط بينما الرسالة «Workspace snapshot committed cleanly!» توحي بـ git commit حقيقي.
  - ملفات `.ts` / `.tsx` مدعومة في المحرر لكن `previewBundle.ts` يتجاهلها بصمت (لا يوجد ترجيح/esbuild في المتصفح).

---

## 7. الأداء والمراقبة والاختبارات (P2)

- **ضغط على INP أثناء الكتابة:** كل تعديل في المحرر يغيّر `activeSession`، فيشغّل:
  1. `JSON.stringify` لكامل الجلسات (حتى 30 جلسة) وكتابتها تزامنياً في `localStorage` (`page.tsx:209`).
  2. إعادة ضبط مؤقّت 1.5s يرفع **كل الملفات وآخر 50 رسالة** إلى `/api/supabase` (`page.tsx:248`).
  - **الحل:** `useDeferredValue` + حفظ محلي مؤجّل (debounce 500–1000ms) أو IndexedDB، ومزامنة تفاضلية (dirty files / رسائل جديدة فقط) مع `updated_at` / رقم إصدار (optimistic concurrency).
- **المراقبة:** Speed Insights وحده لا يكفي. أضف تتبع أخطاء (Sentry أو OpenTelemetry)، سجلات منظمة بـ `requestId`، قياس توكنات/تكلفة/زمن أول توكن (TTFT) لكل استدعاء LLM، ومسار `/api/health` لفحص جاهزية البيئة دون كشف أسرار.
- **SEO / Metadata:** `layout.tsx` ينقصه `metadataBase` وOpenGraph و`viewport` export (مع `themeColor`) و`robots.ts` (ويفضل `noindex` لو كان التطبيق خاصاً).
- **CI والاختبارات:**
  - ارفع تغطية الاختبارات من 63 اختبار وحدة إلى **Playwright E2E** (تسجيل دخول، إرسال موكّد بـ SSE، عزل المعاينة، عرض جوال 375px، RTL/LTR).
  - أضف في CI: `npm audit --audit-level=high` واختبار Postgres حقيقي (موجود كاختياري في PR #16) وقياس حجم الحزمة.
  - حدّث `README.md`: عدد الاختبارات (63 وليس 31)، سلوك Battle الحقيقي مقابل التجريبي، ومعرّف مشروع Supabase الصحيح.

---

## 8. خطة الوصول إلى «جاهز 2027» (مرتبة حسب الأثر)

### المرحلة 1 — إغلاق المخاطر الحرجة (P0) بدون كسر الحزمة الحالية
1. تحديث النماذج الافتراضية (`gpt-6-luna` · `gemini-3.6-flash` · `claude-sonnet-5-5`) وربط `modelId` فعلياً بالاستدعاء.
2. إصلاح عزل المعاينة (إيقاف `blob:` بنفس الأصل + CSP داخل `srcDoc`)، ومنع `..` في ZIP، وتشديد SSRF (`redirect: 'manual'` + DNS pinning) وفصل `GEMINI_API_KEY`.
3. توحيد إعداد Supabase على `yqzhgogmtscoqejuxplv` والتحقق من متغيرات Vercel، وتنسيق دمج **PR #16** (ترحيل RPC الذرّي أولاً) و**PR #15** (المصادقة الإلزامية + تقييد التسجيل/الحصص).

### المرحلة 2 — تحديث الحزمة إلى خط أساس 2027
4. `engines.node` (`24.x`/`26.x`) + CI على Node 24/26 + `npm audit` في CI.
5. Next **16.5** + React **19.3** + ESLint Flat Config (9/10) + Tailwind **v4** + Vitest **5.1** + `target: ES2022` + ترويسات CSP/HSTS عبر `proxy.ts`.

### المرحلة 3 — اكتمال منظومة الوكيل والإنتاج
6. سياق محادثة متعدد الأدوار + إرسال محتوى الملفات ذات الصلة + بث SSE حقيقي + زر إيقاف + Battle بنموذجين مختلفين فعلاً + حلقة Tool Calling/معالجة JSON آمنة.
7. استعادة الجلسات السحابية (قراءة الرسائل والملفات على أي جهاز) + مزامنة تفاضلية + IndexedDB.
8. `@supabase/ssr` (HttpOnly + PKCE)، تخطيط جوال بـ `h-dvh`، إصلاح a11y، Diff حقيقي، Sentry/OTel + تتبع التكلفة، واختبارات Playwright E2E.

---

> **معيار النجاح النهائي:** `npm audit` = 0 ثغرات High/Critical · CI على Node 24/26 · صفر نماذج متقاعدة/معلنة الإيقاف · استحالة استدعاء API مدفوع أو قراءة سر من المعاينة · استعادة جلسة كاملة من متصفح نظيف بعد تسجيل الدخول · E2E ناجح على الجوال وسطح المكتب بالعربية والإنجليزية.
