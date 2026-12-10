# تقرير التحقق الكامل — «سحر البرمجة ممزوجًا بسحر بايثون»

**الفرع:** `arena/88f9f874-celasay` · **الأساس:** `eadbf3b` (main)
**إصلاحات هذا الجلسة:** `40478fd` (الأدوات) · `2a984af` (التقرير) · `267ff9b` (مزامنة كتلة الجاهزية)
**العلاقات العامة:** [PR #194](https://github.com/celiaelazamey-arch/celasay/pull/194) — كل فحوصات CI خضراء: `verify (24)` 2m13s · `verify (26)` 2m51s · `e2e` 55s · `CodeQL` · `analyze`
**تاريخ القياس:** 2026-12-10 (UTC) · **البيئة:** Ubuntu sandbox · Python 3.11.2 · Node v22.22.3 · npm 10.9.8

---

## 0) الحكم في سطر واحد

> **GO — التحقق مكتمل بنسبة 100% (11 من 15 ادعاءً «صارم»، 4 «محدود بحدّ موثّق»، 0 فشل)**،
> مع كل بوابات الجودة خضراء، وكل أدوات بايثون الـ 43 تعمل، واثنان من الأعطال الحقيقية اكتُشفا **وأُصلحا** أثناء التحقق.
> ثم **أُغلق ثغرة CI واحدة** كشفها التشغيل نفسه (انحراف كتلة الجاهزية في README: 73 → 74 مستندًا)، وصار كل CI أخضر على Node 24 وNode 26 — أي أن تحفّظ «نسخة Node» في §8 لم يبقَ قائمًا.
> تبقى **حدود بيئة صريحة** (شبكة محجوبة، لا مفاتيح Supabase) — مسجّلة في §8 ولا تُقرأ نجاحًا.

---

## 1) ما طُلب وما جرى فعله

طُلب: «عبر سحر البرمجة ممزوج بسحر بيثون … تحقق ثم تقرير كامل».

فنُفِّذ مساران متوازيان، ثم تقاطعا:

| المسار | الأداة | ما يقيسه فعليًا |
|---|---|---|
| سحر البرمجة | Next 16.5 / React 19.3 / TS 6.0 | lint، typecheck، 1798 اختبار Vitest، تغطية، بناء إنتاجي، `npm audit`، بوابات دلائل (retry/CVAB/output) |
| سحر بايثون | 43 أداة stdlib بلا اعتماديات | فاحص تحقّق حقيقي، طبقات الفهم العربية L1–L5، مراجعة 58 مكوّنًا، نظرية الجمهورية، جرد Manus، مختبرات RSA/الشبكة/الكم |
| التقاطع | `verify_real.py --probe-local` | يشغّل بوابات Node وبوابة بايثون ثم **يضرب الخادم الحي** بنفسه ويقارن البصمات |

قاعدة عدم النجاح الصامت (من `AGENTS.md`): أي مجسّ فاشل يُسقِط الادعاء، والحدود تُعلن بحدّها — لا تُعمَّم.

---

## 2) البوابات — النتائج الحرفية

### 2.1 التثبيت والاعتماديات

```
npm ci  →  added 485 packages, audited 492, found 0 vulnerabilities  (18.8s)
⚠ EBADENGINE: package requires node ^24.0.0 || >=26.0.0 — current v22.22.3
```

التحذير **حقيقي** (اختلاف نسخة): لم يمنع التثبيت ولا البناء ولا الاختبارات في هذه الجلسة، لكنه يعني أن ما شُغّل هنا ليس نسخة CI بالضبط.

### 2.2 الفحص الساكن والأنواع

| البوابة | الأمر | النتيجة | التفصيل |
|---|---|---|---|
| Lint | `npm run lint` (`eslint .`) | ✅ 0 خطأ | 27s مع typecheck |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) | ✅ 0 خطأ | TS 6.0 strict |

### 2.3 اختبارات Vitest

```
Test Files  143 passed (143)
     Tests  1798 passed (1798)
  Duration  80.12s · 143 workers
```

- **0 فشل، 0 تخطٍّ.**
- داخلها بوابات ذهبية عربية: `INTENT 0.95` (أرضية الانحدار 0.925) مع إخفاقين صريحين مطبوعين: `اعمللي زرار للدفع` و`مش فاهم الجزء ده` — **مطبوعان لا مخفيان**، وهو السلوك الصحيح لأرضية انحدار.
- `NUMBERS 1` و`NORMALIZE 1` بلا إخفاقات.
- اختبار أداء الظل: 10 آلاف بناء حزمة ⇒ < 1ms لكل استدعاء.

### 2.4 التغطية مقابل العتبات

| المقياس | المقيس | العتبة (`vitest.config`) | الحكم |
|---|---:|---:|---|
| Statements | 81.75% | 78% | ✅ |
| Branches | 70.08% | 65% | ✅ |
| Functions | 76.48% | 69% | ✅ |
| Lines | 84.06% | 80% | ✅ |

ملاحظة نزاهة: `src/lib/cells/examples.ts` و`src/types/arena.ts` عند 0% (ملفات تعريف/أمثلة) — وهي ضمن المتوسط العام لا مخفية.

### 2.5 سلسلة التوريد

`npm audit` → **0 ثغرات** على 492 حزمة.

### 2.6 البناء الإنتاجي

```
next build  → ✓ compiled · 45/45 صفحة ثابتة · 39 مسار API · Proxy (Middleware)
routes: /api/* 39 (auth 6 + محروسة 33) + /api/health + /api/health/subsystems
        /، /system، /tools/diff، /manus-tour، /preview-tab، robots.txt، sitemap.xml
```

### 2.7 بوابات الدلائل (Node)

| البوابة | الأمر | النتيجة |
|---|---|---|
| إعادة المحاولة | `npm run proof:retry` | ✅ PASS — 2 passed / 0 failed، SHA مطابق |
| CVAB | `npm run gate:cvab` | ✅ PASS — 13/13 حالة · 135 فحصًا |
| تحقّق المخرجات | `npm run proof:verify` | ✅ PASS — 65/65 |
| البوابة الدلالية | `npm run gate:semantic` | ✅ **0 تمرير خاطئ**؛ أفضل عتبة 0.9387 تُخدم 9/16 متكافئًا (62.5% عند 0.9386 بـ10/16 مع خطر) |
| أساس L3 (Node) | `npm run probe:l3` | ✅ 34/34 صحيح · 0 unknown · **0 نية خاطئة** على 7 أسر (ambiguous/greeting/latin-mixed/negation/priority/unknown-gap) |
| إعدادات المالك | `npm run verify:owner-settings` | 🟡 3 PASS (private reporting، 13 topic، ruleset `main-protection`) + **1 UNVERIFIED**: تعطيل التسجيل الذاتي في Supabase يحتاج `NEXT_PUBLIC_SUPABASE_URL` |
| تقرير الدلالة | `npm run probe:report` | ⛔ exit 2 — «غير مهيأ: يتطلب NEXT_PUBLIC_SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY» (سلوك صحيح: لا يقيس = لا ينجح) |
| e2e | `npm run test:e2e` | ⛔ محليًا لم يُشغَّل (لا متصفحات Playwright ولا شبكة لتنزيلها) · ✅ **على CI**: `e2e` = pass في 55s على `desktop-chromium` + `mobile-chromium` (PR #194) |

---

## 3) بايثون — 43 أداة، لا واحدة «تنجح صامتة»

### 3.1 مجموعة الاختبارات

```
python3 -m unittest discover -s tests -p 'test_*.py'
Ran 256 tests in 9.457s — OK (skipped=1)
```

(كانت 256/OK قبل التغييرات، ثم سقطت اختبارات «مطابقة ملف الدولة» بعد تعديلي ملفّين — فأُعيد توليد الدوسيه فعادت خضراء: هذا **الاختبار يعمل**، لا يعطي نجاحًا مجانيًا.)

### 3.2 فاحص التحقّق الحقيقي — الوضع الساكن

```
python3 tools/verify_real.py --static-only --no-write   →  ok: true  (0.77s)
```

| الفحص | النتيجة الفعلية |
|---|---|
| مسارات API | **39** مسارًا · 6 سطح مصادقة · **0 بلا مصادقة** · **0 بلا حدّ معدل** · 0 جلب غير آمن |
| أنماط خطرة | 0 قراءة `client_secret` في العميل · **0 إصابة نمط** |
| أسرار مكتوبة | **0** (ملف واحد مسموح صراحة: `tests/sentinelNotify.test.ts`) |
| سير عمل GitHub | 7 ملفات · 17 `uses` · **0 غير مثبَّت** · 0 ناشر غير موثوق · 0 بلا مهلة · 0 تعبير `run` خطير |
| دليل إعادة المحاولة | 2 ناجح / 0 فاشل · SHA مطابق |
| الترحيلات | 15 في المستودع · 14 مطبَّق حيًّا · **1 معلَّق**: `20261214000000_purge_preview.sql` · غير مُعلَن كمنجَز ✅ |
| قاعدة البيانات | 8 جداول · **RLS رفض افتراضي على كلها** · **صفر منح عام** · 0 `security definer` |
| بصمات الشجرة | 5/5: العنوان في layout، البوابة في AuthModal، النداء المتزامن مملوك فقط، health يكشف commitSha، كل API افتراضيًا `no-store` |

### 3.3 طبقات الفهم العربية L1–L5 (`tools/layers.py --json`)

| الطبقة | المصدر | القياس | الحكم |
|---|---|---|---|
| **L1** تطبيع + تقطيع | `arabicNormalizer.ts` | 14 صيغة → **5 مفاتيح فريدة** · ثابت عند الإعادة · «مُحَمَّد/محمّد/مــحــمــد» ⇒ `محمد` · أرقام ٢٠٢٧ ⇒ 2027 | ✅ |
| **L2** ترتيب معجمي | `search.ts` | حتمي · «مدرسة» و«مدرسه» يعطيان نفس الترتيب (3.5 / 2) · الجذع يوحّد المدرسة/المدرسين · استعلام فارغ = ترتيب أصلي | ✅ |
| **L3** النية | `intent.ts` | **12/12 = 1.00** ذهبيًا · إعادة صياغة بلا كلمة مفتاحية ⇒ `unknown` (خسارة آمنة) · Node: 34/34 و0 خاطئ | ✅ |
| **L4** الأرقام المنطوقة والمبالغ | `numbers.ts` | أرقام **6/6** · مبالغ **4/4** · حارس العملة: `without_guard=5.0` مقابل `with_guard=null` (لا يسرق رقمًا من سياق غير مالي) | ✅ |
| **L5** ميزانيات السياق والحلقة | `agentEngine.ts` | `LOOP_MAX_STEPS=5` · `LOOP_BUDGET_MS=45000` · `MAX_CONTEXT_FILES=12` · 60k حرف سياق · احتياطي الحلقة 15s | ✅ |

**الحدود المعلنة حرفيًا في الأداة نفسها:** ؤ/ئ لا تُوحَّد عمدًا؛ الجذع خفيف ويخطئ؛ L2 لا يفهم النفي («مطعم ليس مدرسة» قد يرفع المطعم)؛ L3 قواعد كلمات مفتاحية؛ L4 لا يغطي المليار والكسور النادرة؛ L5 «أرقام حدود لا أرقام جودة». و`not_measured_here`: **استدلال النموذج الخارجي لا يُقاس محليًا**.

### 3.4 مراجعة 58 مكوّنًا (`agent_system_review.py`)

```
المكونات: 58 | ✅ 21 | 🟡 23 | ❌ 13 | ➖ 1 | ناقص P1 قابل للتنفيذ: 0
```

- مراجعة **كل** مجسّات الأدلة الـ58 (وجود ملفات + regex): **58/58 صحيحة الآن**.
- وزنيًّا: 21 مكتمل + 23 جزئي ⇒ ~57% نضج وظيفي، أما الوظائف الحرجة (أمان، حدود، نية عربية، P1) فصفر نواقص قابلة للتنفيذ.

### 3.5 نظرية الجمهورية والدوسيه

| الأداة | النتيجة |
|---|---|
| `theories_gate.py --check` | ✅ **31/31 مبدأً مطبَّقًا بعلامته** |
| `nation_builder.py --check` | ✅ **132 مسارًا مُتحقَّقًا** · 14 محطة · 14 حافة |
| `docs/STATE-DOSSIER-AR.md` | 523 ملفًا · 76 مجلدًا · 117,868 سطرًا · 173 ملف اختبار · **0.99 سطر اختبار لكل سطر برمجة** (أرقام التوليد قبل إضافة هذا التقرير نفسه؛ الدوسيه يُعاد توليده بـ `--write` ويحرسه اختبار مطابقة) |

### 3.6 المختبرات العلمية (تعمل فعلًا، لا تُدَّعى)

| الأداة | ما أُثبت في هذه الجلسة |
|---|---|
| `quantum_lattice_lab.py shor --n 15` | لكل `a` الدور الصحيح والعوامل **(3,5)**؛ و`a=14` يطابق المرجع أيضًا لكنه لا ينتج عاملًا — والحالة **معلنة** كحالة شور الكلاسيكية لا مخفية |
| `quantum_lattice_lab.py lwe` | معادلات 1→6: المرشحون 51 → 9.4 → 2.67 → 1.32 → 1.02 (تقلّص كمّي مُقاس، بلا شبكة) |
| `rsa_cli.py generate` | مفتاح 512-بت تعليمي، `p`,`q`,`d`,`φ` متسقة، e=65537 |
| `text_diff.py` | فرق سطر بكلمة على ملفين عربيين — JSON حتمي، بلا كتابة |
| `tls_pq_probe.py github.com` | `CLASSICAL_ONLY · X25519` **مع تحذير صريح**: OpenSSL 3.0.20 هنا لا يدعم MLKEM، فالنتيجة تُثبت ما تفاوض عليه هذا العميل فقط، **لا** غياب الهجين عند الخادم |
| `manus_pdf_inventory.py --self-test` | فك رموز `0102→'مر'`، `1011→'اب'`، ورفض شجرة صفحات فارغة — PASS |

---

## 4) الفحص الحي المحلي (البناء نفسه، لا وصفه)

شُغِّل `npm run start` على `0.0.0.0:3000`، ثم:

```
python3 tools/verify_real.py --probe-local --no-write
[4/5] فحص next start المحلي… ✅ PASS
التغطية: 100% (صارم: 11/15) · محدود: C2, G1, G2, G3 · فشل: 0
القرار: GO — تحقق مكتمل 100% مع 4 حدود موثقة صراحة
```

### 4.1 ما ضُرب فعليًا بالطلبات

| الطلب | النتيجة المقيسة |
|---|---|
| `GET /api/health` | 200 · `{"ok":true,"status":"healthy","commitSha":null,...}` · `Cache-Control: private, no-store` · `CSP: default-src 'none'; frame-ancestors 'none'` |
| `POST /api/agent` بلا جلسة | **401** `{"ok":false,"error":"unauthorized"}` |
| `GET /api/connectors/notion/status` · `GET .../connect` | **401** (لا تسريب حالة تهيئة لغير المصرّح) |
| `GET /api/leaderboard` | **401** |
| `GET /api/github?url=http://169.254.169.254/...` (محاولة SSRF) | **401** — لم يصل للجلب أصلًا |
| `GET /api/auth/session` | **503** `auth-not-configured` + `user:null` (تسمية صادقة، لا نجاح كاذب) |
| `POST /api/auth/signin` (بجسم 300KB وبأصل غريب) | 503 قبل التحقق — الحارس يسبق التحليل |
| `GET /` | 200 · 9,571 بايت · CSP بـ **nonce فريد**: 3 طلبات ⇒ 3 nonces مختلفة |
| `GET /robots.txt` | `Disallow: /api/`، `/preview-tab/`، Sitemap صحيح |
| `GET /sitemap.xml` | URL واحد بـ `lastmod` اليوم |
| `GET /system` | 200 · `GET /nope-xyz` | 404 |

### 4.2 الترويسات الأمنية (مقيسة لا موثّقة)

`Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` · `X-Content-Type-Options: nosniff` · `X-Frame-Options: SAMEORIGIN` · `Referrer-Policy` · `Permissions-Policy` (camera/mic/geo/payment/usb مرفوضة) · `COOP: same-origin-allow-popups` · `CORP: same-origin` · `X-DNS-Prefetch-Control: off` · `X-Permitted-Cross-Domain-Policies: none`.

---

## 5) بطاقة الادعاءات الـ15 (كما أنتجها المحرّك)

| # | الادعاء | الحالة |
|---|---|---|
| L1 | بوابات الجودة المحلية: lint + typecheck + Vitest + readiness + build + audit | ✅ verified |
| S1 | المسح الأمني الثابت وسلسلة التوريد (auth+rateLimit، 0 أسرار، 100% SHA) | ✅ verified |
| C1 | تكامل GitHub حقيقي (REST عام + حراسة slug + `redirect:'error'`) | ✅ verified |
| C2 | المحرك الخارجي LLM حقيقي | 🟡 verified-bounded — **لا استدعاء توكن حي (بلا إنفاق)** |
| C3 | بث SSE + إلغاء فعلي عبر AbortController | ✅ verified |
| C4 | وضع Battle بمزوّدين مختلفين A≠B | ✅ verified |
| C5 | Supabase ذرّي + RLS رفض افتراضي + idempotency | ✅ verified (14 ترحيلًا حيًّا) |
| C6 | Vercel API مهيأ بتسمية صادقة | ✅ verified |
| C7 | المعاينة الحية معزولة (opaque-origin + CSP بلا شبكة) | ✅ verified |
| C8 | موصّلات OAuth الخمسة بعقد status موحّد | ✅ verified |
| G1 | تتبّع نسخة Production (`commitSha` + `--expected-sha`) | 🟡 bounded — التطابق الحرفي أُثبت خارج هذا الصندوق |
| G2 | حدّ معدل موزّع + تغطية سطح المصادقة | 🟡 bounded — الإثبات عبر مثيلات Serverless متعددة مؤجَّل |
| G3 | تصلّب المصادقة الحيّة وإعدادات المالك | 🟡 bounded — 3 إعدادات مالك في GitHub تحتاج مفاتيح |
| F1 | بصمات الشجرة وحتمية دليل إعادة المحاولة | ✅ verified |
| P1 | البناء الإنتاجي المحلي الحي (401 + nonce فريد + HSTS) | ✅ verified |

---

## 6) **عطلان حقيقيان اكتُشفا وأُصلحا في هذه الجلسة**

هذا هو مكسب «سحر البرمجة»: التحقق لم يكتفِ باللون الأخضر، بل وجد عطلين يعيشان في المستودع.

### 6.1 `tools/ingestPreflight.mjs` كان ينهار بدل أن يطبع الاستخدام

```
$ node tools/ingestPreflight.mjs
usage: node tools/ingestPreflight.mjs <video-url> [--json]
TypeError: main(...).then is not a function     ← ثم مخرجات مكدّس
```

السبب: `main()` يعيد `1` (رقمًا) عند غياب الرابط لا `Promise`.
**بعد الإصلاح** (سطر واحد: `Promise.resolve(main(process.argv)).then(...)`):

| الحالة | قبل | بعد |
|---|---|---|
| بلا رابط | انهيار + مكدّس | exit **1** + سطر استخدام فقط |
| `https://github.com` | — | exit **2** «BLOCKED» مع خطة `CANT` لكل خطوة (العقد 2 = لم يُقس ≠ نجاح) |

### 6.2 مجسّ دليل بائت كان يُسقِط مكوّنًا صحيحًا ويوقف بوابة النشر

- `verify_real --static-only` أخبر أن 58 مكوّنًا بخير، لكن `deploy_gate.py preflight` **فشل**:
  `agent_system_review.py` يقول `❌ P1: عدّاد تكلفة لكل مهمة بسقف صارم — النمط /MAX_OUTPUT_TOKENS/ غير موجود في src/lib/agentEngine.ts`.
- الحقيقة: `MAX_OUTPUT_TOKENS` **موجود**، لكن في `src/lib/llmTransport.ts:101` (`max_completion_tokens` / `max_tokens`)، لا في `agentEngine.ts`.
- أُعيد فحص **كل** المجسّات الـ58 برمجيًا: **58/58 صحيحة** بعد تصحيح هذا الواحد فقط ⇒ الباقي سليم، والخلل كان في أداة المراجعة لا في الكود.
- **بعد الإصلاح** (الإشارة إلى `llmTransport.ts` + `arabicCell.ts` حيث `costCap` فعليًا):
  `المكونات: 58 | ✅ 21 | 🟡 23 | ❌ 13 | ➖ 1 | ناقص P1 قابل للتنفيذ: 0`، وأُعيد توليد `docs/AGENT-SYSTEM-REVIEW-2027.md` (فرق سطر واحد) و`docs/STATE-DOSSIER-AR.md` (أرقام الأسطر).

### 6.3 البوابة النهائية بعد الإصلاحين (على شجرة نظيفة)

```
python3 tools/deploy_gate.py preflight
OK   0 git diff --quiet
OK   0 git diff --cached --quiet
OK   0 python3 -m unittest discover -s tests -p test_*.py
OK   0 python3 tools/verify_real.py --static-only --no-write
OK   0 node --test tests/readinessScore.test.mjs      (# pass 13)
OK   0 python3 tools/agent_system_review.py --no-write
verdict = GO · stage = preflight
```

### 6.4 عطل ثالث كشفه CI لا الصندوق المحلي

أول تشغيل لـ CI على PR #194 **فشل** في `verify (24)` و`verify (26)` عند الخطوة
«Readiness block is reproducible (no drift)»، بينما كل ما شُغّل محليًا كان أخضر.

- السبب: إضافة هذا التقرير إلى `docs/` رفعت عدّاد المستندات من **73 إلى 74**،
  وكتلة الجاهزية داخل `README.md` تحمل هذا العدّاد وتُولَّد آليًا؛ فصار
  `node tools/readinessScore.mjs --write README.md` يُنتج فرقًا ⇒ البوابة تفشل عمدًا.
- الإصلاح: تحديث الكتلة (`73 / 10` → `74 / 10`) ثم إعادة توليد الدوسيه ومزامنة الكوميت.
- **النتيجة بعد الإصلاح:** `verify (24)` ✅ 2m13s · `verify (26)` ✅ 2m51s · `e2e` ✅ 55s ·
  `analyze (javascript-typescript)` ✅ · `CodeQL` ✅ — **كل الفحوصات خضراء.**

الدرس نفسه: البوابات التي تفشل بسبب **توثيق** لا بسبب **كود** هي بوابات حقيقية — هذه المرّة أمسك الدليل الحرفي بالانحراف.

---

## 7) مقارنة مع تقرير 2026-12-06 (ما تغيّر فعلًا)

| المؤشر | 2026-12-06 | اليوم 2026-12-10 |
|---|---:|---:|
| اختبارات Vitest | 916 | **1,798** (+882) |
| مسارات API | 35 | **39** |
| ملفات سير العمل / `uses` مثبَّت | — / 14 | 7 / **17** |
| ترحيلات مطبَّقة حيًّا | 8 | **14** (+1 معلّق مُعلَن) |
| مكوّنات مسجّلة | 58 | 58 (21 ✅ / 23 🟡 / 13 ❌ / 1 ➖) |
| ادعاءات البطاقة | 6 أساسية | **15** (11 صارم + 4 محدود · 0 فشل) |
| اختبارات بايثون | 256 | 256 (OK، 1 تخطٍّ) |

---

## 8) الحدود الصريحة — ما **لم** يُقَس هنا (ولا يُقرأ نجاحًا)

1. **الشبكة محجوبة في الصندوق**: `verify_real` لم يستطع جلب حزمة أدلة الإنتاج (`TLS/SSL connection has been closed` عند `https://celasay.vercel.app/api/health?v=…`). كل ما يخص الإنتاج هنا **مشتق من الشجرة + أدلة محفوظة**، لا من نداء حي.
2. **لا مفاتيح/إعدادات**: `authConfigured=false`، `supabaseSyncConfigured=false`، `distributedRateLimit=false`، `liveLlmProviders=[]`، كل الموصّلات `unconfigured`. لذلك: `auth/session` ⇒ 503، و4 ادعاءات «محدودة».
3. **لا متصفحات Playwright** ⇒ `e2e` لم يُشغَّل محليًا؛ و**شُغِّل على CI ونجح** (55s، مشروعا سطح المكتب والهاتف).
4. **نسخة Node (أُغلقت)**: محليًا 22.22.3 مقابل `engines ^24 || >=26` ⇒ تحذير EBADENGINE فقط. لكن CI شغّل نفس الشجرة على **Node 24 وNode 26** وكلاهما أخضر، فالفجوة الآن محصورة في الصندوق لا في المستودع.
5. **ترحيل معلّق**: `20261214000000_purge_preview.sql` في المستودع وغير مطبَّق حيًّا (مُعلَن، وليس «منجَزًا»).
6. **C2 بلا إنفاق**: لا استدعاء LLM مدفوع في جلسة التحقق؛ التوصيل والحدود مختبرة.
7. **G2**: الحدّ الموزّع مُهيَّأ، لكن إثباته السلوكي يحتاج مثيلات Serverless متعددة (مؤجَّل).
8. **e2e/verify:owner-settings**: 3 PASS + 1 UNVERIFIED (تعطيل التسجيل الذاتي) يحتاج مفاتيح Supabase.
9. **مراجعة الأدوات نفسها**: أداة `probe:report` تخرج بـ 2 بلا مفاتيح — أي أنها لا تدّعي نجاحًا، وهذا صحيح لا خطأ.

---

## 9) الخطوات التالية المقترحة (مرتبة بالأثر)

| # | الإجراء | لماذا الآن |
|---|---|---|
| 1 | تطبيق `20261214000000_purge_preview.sql` حيًّا ثم `verify_real --live-only` | إزالة الترحيل المعلّق الوحيد، وإغلاق فجوة طازجية الدليل |
| 2 | تشغيل `verify_real --probe-local` في CI بمفاتيح Supabase (secrets) | يحوّل 4 «محدودة» إلى «صارمة» بلا إنفاق |
| 3 | دمج PR #177 (TOTP MFA اختياري) | مسار أمان مفتوح منذ 2026-12-09 |
| 4 | تشغيل `npm run test:e2e` على Node 24 مع المتصفحات | يغطّي ما لم يُقَس هنا |
| 5 | عدّاد تكلفة لكل مهمة من `usage` الفعلي | المكوّن الجزئي P1 الوحيد المرصود في الأمان/التكلفة |
| 6 | تنزيل Node 24 في الصندوق أو تثبيت `engines` | إزالة EBADENGINE من سجل التحقق |

---

## 10) إعادة التوليد — الأوامر كما نُفِّذت

```bash
# بايثون
python3 -m unittest discover -s tests -p 'test_*.py'
python3 tools/verify_real.py --static-only --no-write
python3 tools/verify_real.py --probe-local --no-write
python3 tools/layers.py --json
python3 tools/agent_system_review.py --no-write
python3 tools/theories_gate.py --check
python3 tools/nation_builder.py --check
python3 tools/manus_pdf_inventory.py --self-test
python3 tools/quantum_lattice_lab.py shor --n 15
python3 tools/quantum_lattice_lab.py lwe
python3 tools/tls_pq_probe.py github.com
python3 tools/deploy_gate.py preflight

# Node
npm ci && npm run lint && npm run typecheck && npm test && npm run test:coverage
npm audit --audit-level=high && npm run build
npm run proof:retry && npm run gate:cvab && npm run proof:verify
npm run gate:semantic && npm run probe:l3 && npm run verify:owner-settings
```

---

## 11) خاتمة صادقة

المستودع **ليس** «كل شيء مكتمل»: 13 مكوّنًا غير موجود، و23 جزئيًّا، وترحيل معلّق، و4 ادعاءات إنتاجية محدودة بحدّها.
لكنه **مُتحقَّق منه بلا كذب**: كل رقم أعلاه إما خرج من أداة شُغّلت في هذه الجلسة، أو وُسم صراحةً بأنه «مشتق من أدلة محفوظة».
والأهم: أداتا التحقق نفساهما لم تُتركا معصومتين — عُطِّلت انهيارات `ingestPreflight`، وصُحِّح مجسّ بائت كان يُسقِط مكوّنًا سليمًا ويوقف بوابة النشر.

> **القرار: GO للفرع `arena/88f9f874-celasay`** بشرط إبقاء الحدود الثمانية في §8 مرئية في أي تقرير لاحق.
