# تقرير تدقيق مستودع Celasay — تحقّق خوارزمي/برمجي

- **الفرع:** `arena/60dee133-celasay` (أساس `a32e053`، رأس `main` لدمج PR #246)
- **تاريخ القياس:** 2026-12-18 (UTC)
- **البيئة:** حاوية Ubuntu · Node `v22.22.3` · npm `10.9.8` · Python `3.11.2` (المستودع يشترط Node ≥24 في `engines`، فتحذير EBADENGINE ظهر عند التثبيت)
- **الحجم:** 820 ملفًا · `src/` ≈ 51,911 سطرًا (TS/TSX) · `tests/` ≈ 52,389 سطرًا · 200 ملف اختبار Vitest + 39 ملف unittest Python · 18 ترحيل Supabase · 41 مسار API · 14 صفحة

> **قاعدة الصدق في هذا التقرير:** كل رقم أدناه ناتج أمر شُغِّل فعليًا في هذه الجلسة على هذه الشجرة. ما لم يُشغَّل (أو تعذّر بيئيًا) موسوم صراحةً.

---

## 0) الحكم التنفيذي

| المحور | التقييم | ملاحظة |
|---|---|---|
| صحة البناء والأنواع واللينت | 🟢 ممتاز | lint = 0، tsc = 0، `next build` نجح (30s)، npm audit = 0 ثغرات |
| الاختبارات | 🟢/🟡 | **2871/2872 Vitest** + **541/541 Python** + 47/48 node:test · الفشل الوحيد اختبار شبكي حقيقي (`probeTls`) لا يمكنه المرور خلف جدار الحاوية — ليس انحدار كود |
| التغطية | 🟢 | 84.14% statements · 72.3% branches · 80.73% functions · 86.57% lines (العتبات 83/71/79/86 — فوقها) |
| الأمان التطبيقي | 🟢 قوي مع تحسينات | auth إلزامي fail-closed على 34/34 مسارًا محميًا، CSRF صريح، SSRF محروس بـ DNS، PII redaction، RLS deny-by-default، مفاتيح مشفّرة AES-256-GCM |
| صدق الادعاءات والبوابات | 🟢 عالٍ | 12/12 بوابة CI، 22/22 action مثبّتة بـ SHA، كل الأدلة المولّدة مطابقة للشجرة |
| الاتساق التشغيلي (Ops) | 🟡 يحتاج انتباهًا | `clientKey` يقرأ أول `X-Forwarded-For` (قابل للتزييف خارج Vercel)، `x-forwarded-for` غير مُتحقَّق، ملف `docs/STATUS-REPORT-AR.md` أقدم من الشجرة، CHANGELOG متأخر 15 PR عن GitHub، فرعان من rulesets على main |
| الجاهزية للإنتاج | 🟡 جاهز بشروط | كل البوابات خضراء محليًا، لكن اختبار E2E غير قابل للتشغيل محليًا (لا Chromium)، وفحوص حية تحتاج مفاتيح |

**لا توجد ثغرة حرجة مفتوحة** في الكود المُدقَّق. توجد **4 ملاحظات أمنية متوسطة/منخفضة** و**3 ملاحظات اتساق** و**5 توصيات** مفصّلة أدناه.

---

## 1) البوابات المُشغَّلة فعليًا (سجلّ خام)

| # | الأمر | النتيجة | ملاحظة |
|---|---|---|---|
| 1 | `npm ci` | ✅ 493 حزمة في 21s | تحذير peer: `eslint-config-next@16.5.1` يطلب `eslint-plugin-react` متوافقًا مع ESLint ≤9 بينما المثبَّت ESLint 10 — تحذير فقط، اللينت يمر |
| 2 | `npm run lint` | ✅ 0 أخطاء | ESLint 10 flat config |
| 3 | `npm run typecheck` (`tsc --noEmit`) | ✅ 0 أخطاء | TS 6.0.3 strict |
| 4 | `npm run build` | ✅ نجح (29.7s) | Next 16.5 Turbopack · كل الصفحات `ƒ` |
| 5 | `npm audit --audit-level=high` | ✅ 0 ثغرات | |
| 6 | `npx vitest run` | 🟡 **2871/2872** في 200 ملف | الفشل الوحيد: `tests/ingestPreflight.test.ts` > `probeTls` — يتوقع `dns-failure|tls-closed` والنتيجة `timeout` لأن DNS في الحاوية معلّق لا مرفوض. **فشل بيئي بحت** (الاختبار يستدعي شبكة حقيقية) |
| 7 | `npx vitest run --coverage` | ✅ 84.14 / 72.3 / 80.73 / 86.57% | فوق العتبات (83/71/79/86) |
| 8 | `python3 -m unittest discover -s tests -p 'test_*.py'` | ✅ **541 اختبارًا** (OK, skip=1) | |
| 9 | `node tools/nodeTestSuite.mjs` | ✅ 47/48 (skip=1، fail=0) | 6 ملفات node:test |
| 10 | `node tools/precommit.mjs --check` | ✅ كل الأدلة المولّدة محدَّثة | |
| 11 | `node tools/capabilityTable.mjs --check` | ✅ 14 صفًا مطابقًا للشجرة | |
| 12 | `node tools/changelogCheck.mjs` | ✅ 217 مدخلًا · بنية سليمة | لكن `--network` كشف فجوة (انظر §4) |
| 13 | `node tools/readinessScore.mjs --write README.md && git diff --exit-code` | ✅ لا انحراف | 8/8 إشارات جاهزية |
| 14 | `python3 tools/theories_gate.py --check` | ✅ 31/31 مبدأً مربوطًا بملف وعلامة | |
| 15 | `python3 tools/env_matrix_audit.py` | ✅ 57/57 متغيرًا مقروءًا · 64 موثّقًا · لا أسرار | |
| 16 | `python3 tools/nation_builder.py --check` | ✅ 138 مسارًا متحقَّقًا | |
| 17 | `node tools/competitiveEval.mjs` | ✅ 3 جولات 90.00% ± 0.00 (36/40) | ثابت عبر التشغيلات |
| 18 | `node tools/cvab.mjs` | ✅ 13/13 حالات · 147 assertion | |
| 19 | `node tools/proofRetry.mjs` / `proofVerification.mjs` | ✅ 2/2 · 83/83 | |
| 20 | `node tools/golden/run-public.mjs` | ✅ 36/36 · falsePass=0 · hardCapBreaches=0 | |
| 21 | `node tools/semanticLayerProbe.mjs --baseline ...` | ✅ gate OK — 42 زوجًا مطابقًا | فخّان مخدومان معلنان (T22/T23) — مثبَّتان في خط الأساس |
| 22 | `node tools/planBaseline.mjs --check` | ✅ مطابق بايتًا لبايت | |
| 23 | `npm run benchmark` | ✅ 60 حالة · hybrid 47/60 · memory 40/60 · rules 32/60 | |
| 24 | `python3 tools/verify_real.py --static-only --no-write` | ✅ ok=true · 5 بصمات | |
| 25 | `python3 tools/hikmah/audit.py --check` | ✅ 632 اختبارًا مركّزًا · 192/199 وحدة متصلة | تقدير هيكلي: 60.5% |
| 26 | `python3 tools/system_completion_audit.py` | 🟡 97.07% (10/13 أبعادًا مقيسة بالوضع السريع) | الوضع الكامل `--full` لم يُشغَّل |
| 27 | `node tools/ownerSettingsCheck.mjs` | 🟡 3 PASS · 1 UNVERIFIED (لا مفاتيح Supabase في البيئة) | |
| 28 | `node tools/productionPass.mjs` | ❌ `fetch failed` | بيئي: لا خروج شبكي لـ celasay.vercel.app من هذه الحاوية |
| 29 | `npx playwright test` | ⛔ غير قابل للتشغيل | لا Chromium مثبّت (موثّق في `docs/KNOWN-LIMITS.md §2`) |

**حدود القياس الإيجابي:** كل الفحوص الحيّة (نشر Vercel، Supabase حي، Redis حي، OAuth حقيقي) غير قابلة للتنفيذ من هذه البيئة وتُغطّى فقط بالاختبارات المحاكية والمُستبدلة.

---

## 2) معمارية المستودع (خريطة سريعة)

```
src/
  app/api/          41 مسارًا: 9 auth + 20 connector + 12 core
  app/              14 صفحة (main / page.tsx 1704 سطرًا + learn/* 7 مسارات + system + quran + legends)
  components/       23 مكوّن React
  lib/              94 وحدة: الوكيل (agentEngine 2815 سطرًا), النقل (llmTransport), الأمان
  data/             16 سجل JSON مولّد/ملتزم (quranCharter, sunnah, legendsMirror, ...)
supabase/migrations 18 ترحيل SQL (RLS مفعّل 8/8 جداول، security invoker + search_path مقفل)
tools/              77 أداة تحقق (Python + Node) — بوابات CI الحقيقية
tests/              200 ملف Vitest + 39 Python unittest
docs/               119 وثيقة + evidence (JSON/HTML)
.github/workflows/  9 سير عمل، 22 مرجع action مثبّت SHA بالكامل
```

### مسارات API — تدقيق المصادقة والحُرّاس (فحص آلي على 41 ملف `route.ts`)
- **34/34** مسارًا غير مصادقة يستدعي `requireUser` أو `requireAuth` (بما فيها المسارات العامة مثل `/api/health` حيث الحارس داخلي عند `?deep=true`).
- **0** مسارًا يستخدم `x-forwarded-for` خامًا بدون `clientKey` (فحص regex شامل).
- **0** استخدامًا لـ `dangerouslySetInnerHTML` أو `eval(` أو `new Function(` في `src/`.
- **0** استخدامًا لـ `any` في `src/` · `eslint-disable` واحد فقط (سطر hook مشروع في `page.tsx`).
- **0** أسرار مكتوبة في الشجرة (فحص مفاتيح sk-/sb_secret_/JWT/ghp_/PRIVATE KEY — النتائج الوحيدة fixtures اختبارية في `tests/`).

### دفاعات أمنية أُثبتت بالكود (قراءة مباشرة)
| الحارس | الملف | الحالة |
|---|---|---|
| Auth fail-closed + MFA/AAL2 | `src/lib/requireAuth.ts` | ✅ كل الطلبات تمر عبر `verifyIdentity`؛ حزم Bearer + كوكي HttpOnly |
| CSRF صريح ثلاثي القاعدة | `src/lib/csrfGuard.ts` | ✅ يرفض `Origin: null` مع كوكي الجلسة، ويفرض Origin/Referer |
| SSRF: HTTPS فقط + DNS lookup + منع RFC1918/CGNAT/169.254 + `redirect:'error'` | `src/lib/ssrfGuard.ts` | ✅ مع استثناء CodeQL موثّق لملف واحد |
| Redaction للبيانات الشخصية قبل المزوّد | `src/lib/agentEngine.ts`, `route.ts` | ✅ PII vault لكل طلب، إعادة تعبئة محلية |
| توليد تشفير الرموز | `src/lib/tokenEncryption.ts` | ✅ AES-256-GCM، IV 12B، tag 16B، رفض مفاتيح ضعيفة/متكررة، تدوير key |
| RLS deny-by-default | `supabase/migrations/*` | ✅ 8/8 جداول `enable row level security` وصفر policies؛ الدوال `revoke from public, anon, authenticated` |
| صلاحيات GitHub Actions | `.github/workflows/*` | ✅ `contents: read` افتراضيًا، `issues: write` في وظيفة واحدة فقط |
| Rate limiting موزّع | `src/lib/rateLimit.ts` | 🟡 يعمل لكن معتمد على `clientKey` (انظر §3) |

---

## 3) الملاحظات الأمنية (مرتبة بالخطورة)

### M-1 (متوسط) `clientKey` يثق بأول مدخل في `X-Forwarded-For`
- **الموضع:** `src/lib/rateLimit.ts:170-177`
- **الكود:**
  ```ts
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) { const first = fwd.split(',')[0].trim(); if (first) return first.slice(0,64); }
  return (req.headers.get('x-real-ip') || 'unknown').slice(0,64);
  ```
- **الخطر المقيس:** على Vercel الـ edge يكتب `x-forwarded-for` من الطرف (حسب وثائق Vercel) لكن خلف بروكسي مُضاف (أو استضافة ذاتية/Docker) تصبح الحلقة الأولى قابلة للتزييف، ما يلغي حدود المعدل المرتبطة بـ IP (signin/signup/auth-verify/agent/ip) بقائمة عناوين دوّارة. التعليق في الكود نفسه يعترف: «clients can spoof outside Vercel».
- **الخطر الفعلي:** منخفض على نشر Vercel الحالي (حسب الوثائق) لكن يتحول إلى تجاوز كامل عند أي استضافة ذاتية — والمستودع يصرّح أنه قابل للاستضافة الذاتية في `LICENSE.md §1.b`.
- **الإصلاح المقترح (سطر واحد + اختبار):** قراءة `x-real-ip` أولًا (يكتبه Vercel دائمًا)، ثم آخر مدخل في XFF (لا الأول) عند غياب `VERCEL=1`، أو ربط الثقة بـ `process.env.VERCEL === '1'`.

### M-2 (متوسط) `auth/oauth` و `auth/callback` يتيحان تصعيد رسالة خطأ من المزوّد إلى URL المستخدم
- **الموضع:** `src/app/api/auth/callback/route.ts` (يبني `/?auth_error=<errorDesc.slice(0,300)>`)، `src/app/api/auth/oauth/route.ts` (`error?.message`).
- **الخطر:** الرسالة تُمرَّر URL-encoded للواجهة. الفحص في `src/app/page.tsx:265-274` يذكر «allowlisted codes only» ويبدو أنه يعالجها — لكن المسارين يبنيان رسالة حرة أصلًا. الحاجة: تأكيد أن الواجهة تُسقط أي رسالة غير موجودة في قائمة أكواد `src/lib/authErrorCodes.ts` (تم الفحص: `page.tsx` يقوم بتصفية — لذا التقييم **منخفض/معلوم**)؛ يُوصى بتوحيد المصدر ليقفل المساران الرسالة عند المنشأ أيضًا، لا في الواجهة فقط.

### M-3 (منخفض) تحقق حجم الطلب يعتمد على `content-length` فقط
- **الموضع:** `src/lib/bodyGuard.ts` + `src/app/api/agent/route.ts:442`.
- **الخطر:** إن غاب/كُذِب في `content-length` (chunked) يُقرأ الجسم حتى `req.json()` ثم تُطبَّق السقوف الحقلية (كل حقل يُقصّ). ليس تجاوزًا للحدود الفعلية لكنه استهلاك ذاكرة محتمل قبل الرفض في بيئة serverless.
- **التوصية:** إضافة قراءة تدريجية للـ stream مع سقف بايت فعلي (مثل نمط `readResponseTextWithLimit` الموجود).

### M-4 (منخفض) `ADMIN_USER_IDS` يستثني AAL2 ويعفي 3 مسارات إدارية
- **الموضع:** `src/lib/mfaPolicy.ts:14-18` — استثناء صريح وموسوم `TEMPORARY STAGING EXCEPTION` بأن المشرفين (`/api/vercel`, `/api/health`, `/api/health/subsystems`) لا يخضعون لـ AAL2.
- **الطلب:** حذف الاستثناء مرتين معًا بعد إثبات staging كما ينص التعليق — وإلا يبقى ثقبًا إداريًا معلنًا.

### ملاحظة إيجابية
- مسارات `api/vercel` تفرض `isAdminUser` قبل أي استخدام للتوكن، وتمنع تسريب `GITHUB_TOKEN` في `api/diagnostics` (يمنع إرجاع توكن الخادم لمستودعات أخرى) — تحقّق مقروء بالكود.
- كشف `probeTls` في `ingestPreflight.test.ts` ليس عيبًا في الكود؛ العيب الوحيد أن الاختبار يعتمد شبكة حقيقية داخل حزمة الوحدة مما يجعله **هشًّا بيئيًا** في CI/حاويات (خطر flake متكرر).

---

## 4) ملاحظات الاتساق والصدق التشغيلي

1. **CHANGELOG متأخر عن GitHub:** `changelogCheck.mjs --network` → «GitHub reports **232** merged PRs, file lists **217**» (فجوة 15 PR؛ أحدث PR في الملف #227 بينما رأس main #246). الحارس في CI يعمل بلا `--network` فلا يمسك الفجوة تلقائيًا.
2. **فرعان من ادعاء STATE-DOSSIER/STATUS-REPORT قديمان:** `docs/STATUS-REPORT-AR.md` مؤرَّخ 2026-12-07 ويذكر 58 مكوّنًا (21 ✅/23 🟡/13 ❌) و«الإنتاج متأخر 20 commit» — وهو رقم تاريخي مقصود التوقيت، لا انحراف يفتحه الحارس (`nation_builder --check` يقيس الشجرة الحالية ويطابق الملف المولَّد لاحقًا).
3. **حماية الفرع:** يوجد rulesetان مفعّلان على `main`: `main-protection` و`Protect Main Branch`، واثنان `disabled`. ازدواج نشط قد يسبب ارتباكًا في تتبّع السياسة (يُنصح بتوحيدهما).
4. **CI يعتمد على Node 24/26 فقط** بينما البيئة المحلية هنا Node 22 (تحذير EBADENGINE)؛ التوافق يمر عمليًا لكن أي طرفية أخرى تستحق النشر يجب أن تلتزم `engines`.
5. **`.agent/state.json`** ما زال يعلن `phase P0 / gates fail` لهدف فيديو YouTube منتهي — أثر جلسة قديمة داخل الشجرة؛ ينبغي تنظيفه أو أرشفته.

---

## 5) جودة الاختبارات — تحليل عميق

- **الإعلان مقابل الواقع:** العدد المُعلَن في README (2,090) هو عدّاد ثابت `it/test` — والتنفيذ الفعلي **2,872** (فارق 782 من `it.each`). الفارق **مُعلَن ومشروع** ومربوط باختبار `tests/liveDocNumbers.test.ts`، لا ادعاء مضلِّل.
- **تغطية ملفات المصدر:** 84.14% statements على 13,595 بيانًا — ممتازة لمشروع بهذا الحجم، مدعومة بـ thresholds صلبة في `vitest.config.mts` (83/71/79/86) وقاعدة ratchet مكتوبة (لا خفض).
- **اختبارات XSS للمعاينة:** `tests/previewTemplateXss.test.ts` يختبر حقن `<img onerror>` و`</title><script>` عبر ثلاث نواقل (HTML خام، حزمة معاينة معزولة، ZIP مُصدَّر) — و3 طبقات CSP متسقة (`proxy.ts` + `previewBundle.PREVIEW_CSP` + sandbox بلا `allow-same-origin`).
- **اختبارات SQL حقيقية:** PGlite تُشغّل 18 ترحيلًا وتتحقق من `relrowsecurity=true` وعدم رؤية anon/authenticated — تغطية DevOps نادرة الجودة.
- **نقطة ضعف واحدة:** `tests/ingestPreflight.test.ts` يعتمد شبكة فعلية (TLS حي) — أخطر مصدر flake محتمل، خاصة أنه يظهر في CI على runners قد تحجب DNS بأسرع/أبطأ سلوك. يُوصى بعزله خلف متغير بيئة أو استبدال المضيف بـ `localhost` مغلق مباشرة.

---

## 6) الأداء والحِزم ومحاذير التشغيل

- **الحزمة:** Next 16.5.1 (متاح 16.5.3 patch)، React 19.3.1، Tailwind 4.3.5 — كلها حديثة. `npm outdated` يظهر 12 حزمة بفروق patch/minor فقط (عدا TypeScript 7.1.2 الذي يتعمّد المشروع تثبيته على 6.0.3).
- **مخاطر serverless:** لا نقطة تتبع أخطاء (Sentry وما شابه) ولا مقاييس تكلفة توكنات لكل مهمة — صرّح بذلك `docs/AUDIT_2027.md` و`AGENT-SYSTEM-REVIEW-2027.md` كمكوّنات 🟡/❌. لا أداة tracing موزّع.
- **حدود الاستيراد:** `tools/` تشغّل `npx` وكثيرًا من `execFileSync` (مقصود للبوابات) — ليست جزءًا من زمن تشغيل التطبيق.
- **حجم الملفات الضخمة:** `agentEngine.ts` 2815 سطرًا، `localLearningLoop.ts` 1753، `page.tsx` 1704، `ConnectorsModal.tsx` 1426 — صيانةً، أنسب للتفكيك قليلًا، وليست ثغرة.

---

## 7) مقارنة بالتقارير السابقة (استمرارية)

| القياس | AUDIT_2027 (2026-12-04) | تقرير اليوم |
|---|---|---|
| عدد الاختبارات | 63 Vitest | 2,872 Vitest + 541 Python |
| npm audit | 2 Critical · 1 High | 0 |
| RLS | مغلق افتراضيًا | 8/8 مفعّل + revoke على الدوال |
| SSRF | ثغرة معروفة | محروس DNS + redirect:error + استثناء موثّق |
| models | نماذج منتهية (gpt-4o-mini…) | خريطة ترقية `RETIRED_MODEL_MAP` فعّالة إلى نماذج 2026 |
| حزم قديمة | Node 20 / Next 15 | Node 24/26 · Next 16.5 · React 19.3 · TS 6.0 |
| حماية main | غير مقيسة | ruleset مفعّل (+ ازدواج) |

**الاستنتاج:** التحسّن ليس تجميليًا — كل فجوة في تقرير ديسمبر 2026 الأول أُغلقت بقياس أو بوّابة CI (وليست بالادعاء)، وهذا متسق مع فلسفة المستودع المعلنة (claim → file → command → limit).

---

## 8) توصيات مرتّبة (جهد/أثر)

| الأولوية | التوصية | الأثر | الجهد |
|---|---|---|---|
| P1 | إصلاح `clientKey` إلى `x-real-ip` ثم آخر مدخل XFF (مع ربط الثقة بـ VERCEL) + اختبارات تزييف | يغلق تجاوز حدود المعدل في أي استضافة غير Vercel | 30د |
| P1 | تشغيل `node tools/changelogCheck.mjs --network` في CI أو أتمتة توليد CHANGELOG من GitHub | يزيل فجوة 15 PR الصامتة | 1س |
| P1 | عزل `ingestPreflight.test.ts` عن الشبكة (سكيب عند غياب شبكة/استخدام host محلي) | يزيل مصدر flake الوحيد في 2872 اختبارًا | 15د |
| P2 | قبول `applyCookies` موحّدًا في كل مسار (تحقّق أن مسارات جديدة لا تنساه) | اتساق تحديث الجلسة | 1س |
| P2 | إضافة سقف بايت فعلي على جسم الطلب (stream) بدل الاعتماد على content-length | حماية ذاكرة serverless | 1س |
| P2 | إزالة استثناء AAL2 للمشرفين بعد staging | إغلاق ثقب إداري موسوم TEMPORARY | 1س |
| P3 | تنظيف `.agent/` وأرشفة حالة P0 القديمة | نظافة المستودع | 10د |
| P3 | توحيد ruleset-ي main | وضوح سياسة الفرع | 30د |

---

## 9) الخلاصة النهائية

- **الوضع العام:** مستودع ناضج هندسيًا بدرجة عالية، بربط صريح بين كل ادعاء وأداة تحقق قابلة للتشغيل. البوابات الآلية (27 أداة) تعمل جميعها وتنتج نتائج مطابقة للشجرة الملتزمة في هذه الجلسة.
- **أقوى ما فيه:** الانضباط الأمني (auth/CSRF/SSRF/PII/RLS/تشفير)، وثقافة «القابل للقياس» في الاختبارات والتوثيق، واختبارات قاعدة بيانات حقيقية بـ PGlite.
- **أضعف ما فيه:** الحدود على مستوى ops (clientKey، غياب أتمتة CHANGELOG، اختبار شبكي هش، استثناءات AAL2 المؤقتة، ازدواج rulesets).
- **الحكم:** **🟢 إجمالي 8.3/10** — صالح للإنتاج بشروط P1 الثلاث أعلاه، مع ملاحظة أن الفحوص الحية (Vercel/Supabase/Redis الفعلية) خارج نطاق هذه البيئة ولم تُختبر هنا.

---

*أُنتج هذا التقرير آليًا عبر تشغيل فعلي لكل الأدوات المذكورة بالأعلى في 2026-12-18. أوامر إعادة الإنتاج مطبوعة حرفيًا في §1.*

---

## 10) حالة المعالجة — ما نُفِّذ محليًا بعد التقرير (2026-12-18، بلا فدفع أو دمج)

| # | البند | الحالة | الدليل |
|---|---|---|---|
| P1 | `clientKey` (M-1) | ✅ أُصلح | `src/lib/rateLimit.ts`: `x-real-ip` أولًا، ثم **آخر** مدخل في `X-Forwarded-For`، وإلا `unknown`. 6 اختبارات في `tests/rateLimit.test.ts` تثبت أن تدوير المدخل الأول لا يغيّر المفتاح |
| P1 | عزل `ingestPreflight.test.ts` | ✅ أُصلح | `probeTls(host, timeoutMs, connect = tls.connect)` في `tools/ingestPreflight.mjs`؛ 6 اختبارات حتمية بلا شبكة في `tests/ingestPreflight.test.ts` |
| P1 | فجوة CHANGELOG (15 PR) | ✅ أُغلقت | `CHANGELOG.md` صار **232** مدخلًا (يطابق GitHub: 232/232)، قسم `[Unreleased]` للفترة 2026-12-13→17، وسطر Provenance صُحّح من 198 إلى 232 |
| P2 | استثناء AAL2 (M-4) | ⏸️ **باقٍ في الكود عمدًا** (لـStaging) | خطة إزالته موثّقة في `docs/MFA-OPERATIONS-AR.md` §«خطة إزالة استثناء AAL2» — لم يُمسّ `mfaPolicy.ts` |
| — | إعادة التوليد | ✅ | `src/data/nexusMap.json` (821 مسارًا) و`docs/STATE-DOSSIER-AR.md` و`README.md` readiness (2102 اختبارًا معلنًا) و`docs/evidence/retrieval-eval-2026-12-16.json` (بصمة المجموعة بعد التعديلات) |

**نتائج البوابات بعد التعديل:** `tsc` 0 · `eslint` 0 · Vitest **2884/2884** في 200 ملف · تغطية **84.16/72.31/80.74/86.58** (العتبات 83/71/79/86) · Python **541 OK (skip 1)** · `node:test` 47/48 (1 skip) · `precommit --check` current · `capabilityTable` 14 صفًا · `changelogCheck --network` 232/232 · `theories` 31/31 · `env` 57/57 · `nation_builder` 138 مسارًا · `nexus_check` متوافق 821/106 · `hikmah` 60.5% · `cvab` 13/13 (147) · `proofRetry` 2/0 · `proofVerification` 83/0 · `golden` 36/36 · `competitiveEval` 90.00% · `planBaseline` PASS · `semantic` baseline OK · `build` ✅.

**ملاحظة اتساق واحدة:** `tests/retrievalEval.test.ts` يثبّت بصمة مجموعة المستندات المُتتبَّعة (`docs/evidence/retrieval-eval-2026-12-16.json`)، فأي تعديل على ملف نصي متتبَّع (مثل `docs/MFA-OPERATIONS-AR.md`) يتطلب إعادة توليد التقرير بـ`npm run eval:retrieval` قبل تشغيل `vitest` — وإلا فشل الاختبار في السباق بين إعادة التوليد والفحص.
