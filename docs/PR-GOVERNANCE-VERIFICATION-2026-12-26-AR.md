# تحقّق حوكمة الـPR وقائمة الإصدار — celasay (معيار 2027)

**تاريخ القياس:** 2026-12-26 (UTC) · **الفرع المقيس:** `arena/734b9549-celasay` · **SHA الأساس:** `14527b76ebebc99573ca58a13ca81a684213fdaf` (`main`، دمج PR #316) · **حالة الفرع:** بلا تغييرات وظيفية في التطبيق — التغيير توثيقي + أداة قياس واحدة.

**المراجعة 3 (2026-12-26، بعد أول تشغيل CI على PR #317):** `e2e` نُفِّذ فعليًا ونجح ⇒ **U4 مُغلق**. الالتزام المقيس: `650ea55`. المراجعة 3 **لا تغيّر الحكم**: `HOLD / BLOCK` يبقى لأن P0-1 (تنبيهات الأمان) وP0-2 (توقيع) وP0-3 (هجرات) ما زالت مفتوحة.

**المراجعة 2 (2026-12-26، بعد إجراءات P0):** أُضيف دليل الصلاحية الحرفي لفجوات `403` (ترويسات الاستجابة)، وأُضيفت أداة قياس التوقيع `tools/commitSignatureAudit.mjs` مع 18 اختبارًا، وأُعيدت صياغة §9 إلى **«كما هو مبني»** بدلًا من قائمة تدّعي مكوّنات غائبة. الحكم لم يتغير: **`HOLD / BLOCK`**، لأن ما أُغلق هو *إثبات الفجوة* لا الفجوة نفسها.

**بيئة القياس:** Ubuntu sandbox · Node `v22.22.3` (الحزمة تطلب `^24 || >=26` — تحذير `EBADENGINE` غير مُسقِط) · npm `10.9.8` · Python `3.11.2` · بلا مفاتيح مزوّدين · بلا وصول لـ Supabase الإنتاج · بلا `cdn.playwright.dev`.

> **قاعدة هذا التقرير:** لا بند يُختم بـ`PASS` لأن نيّته مكتوبة في الكود أو في مستند. كل سطر إمّا يقود إلى **أمر نُفِّذ ومخرجُه هنا**، أو **ملف:سطر**، أو يُكتب `UNVERIFIED` مع سبب الحجب صريحًا. وهذه القاعدة نفسها هي ما تفرضه مستودعات هذا الريبو (`verify_real.py`، `theories_gate.py`، `changelogCheck.mjs`).

---

## 0. الحكم المختصر

| الحكم | العدد | المعنى |
|---|---|---|
| ✅ مُثبت بالدليل | 8 | يوجد تنفيذ + اختبار/أمر ناجح في هذه الجلسة |
| 🟡 جزئي / مكافئ باسم آخر | 7 | الميكانيزم موجود لكن الصياغة المطلوبة (اسم العلم/الجدول/العقد) غير مطابقة |
| ❌ غائب عن الشجرة | 6 | `grep` = صفر نتيجة؛ لا يمكن اختباره فضلًا عن إثباته |
| ⛔ محجوب بالبيئة | 3 | كان 4 قبل المراجعة 3؛ `U4` أُغلق بدليل CI. الباقي مسجّل في §6 بسببه |

**القرار النهائي (وفق §6 من القائمة نفسها): `HOLD / BLOCK`.**

سببان حرجان لا يقبلان التجاوز:

1. **§4.5 و§4.6 غير مُثبتين:** تنبيهات CodeQL/الأسرار لا تُقرأ عبر الـAPI (`403 Resource not accessible by integration`)، وتوقيع الالتزامات **ليس** شاملًا (نصف الالتزامات المقيسة بلا توقيع).
2. **نطاق القائمة غير موجود في هذه الشجرة:** `ff_context_engine_v2`، `ff_mcp_guard_v1`، `ff_slm_router_v1`، `celasay_context_audit`، `celasay_mcp_execution_log`، `insufficient_context`، `humanApproved`، `estimateTokens` لكل طبقة — كلها **صفر تطابق** على `14527b7`. القائمة تصف PR لم يُفتح بعد؛ لا تصف شجرة قائمة. توقيعها الآن يعني توقيع «PASS» على بنود لم يُكتب لها كود.

---

## 1. المنهج (لماذا هذه الأحكام قابلة للطعن لا للتجميل)

ثلاث طبقات قياس، لا واحدة:

- **طبقة حتمية (Tier 0):** `grep`/`rg` على الشجرة، عدّ الملفات، قراءة الهجرات، فحص توقيع الالتزامات عبر `git cat-file` و`gh api`.
- **طبقة تنفيذ (Tier 1):** تشغيل بوابات الريبو نفسها (`npm test`، `test:coverage`، `build`، `tsc`، `eslint`، `unittest`، `nodeTestSuite.mjs`، `hikmah`، `env_matrix`، `theories_gate`، `capabilityTable`، `changelogCheck`، `verify_real`).
- **طبقة شبكة/إنتاج (Tier 2):** قراءة تشغيلات GitHub (`gh run list`) وواجهات الأمان (`gh api … code-scanning/secret-scanning`) — وهنا ظهر الحجب.

كل رقم في هذا التقرير من الجولة نفسها، وليس منقولًا من تقرير سابق.

---

## 2. سجل الأدلة التجريبية (ما نُفِّذ فعلًا)

| # | البوابة | الأمر | النتيجة |
|---|---|---|---|
| 1 | تثبيت نظيف | `npm ci` | ✅ 484 حزمة، 17s (تحذير `EBADENGINE` فقط) |
| 2 | Lint | `npx eslint .` | ✅ نظيف، بلا مخرجات |
| 3 | Types | `npx tsc --noEmit` | ✅ `exit=0` |
| 4 | Vitest (كامل) | `npm test` | ✅ **3489 اختبارًا في 244 ملفًا** (209s) — قبل إضافة أداة القياس |
| 5 | Vitest (إعادة) | `npm test` | ✅ 244/244 · 3489/3489 |
| 6 | Vitest (الجولة الثالثة، داخل التغطية) | `npm run test:coverage` | ⚠️ **1 اختبار ساقط من 3489** — لم يُفسَّر ولم يُحفظ اسمه (المخرج مُرشَّح)؛ لم يتكرر (§7.6) |
| 7 | التغطية | `npm run test:coverage` (إعادة) | ✅ `All files: 85.47% stmts · 74.55% branch · 83.28% funcs · 87.94% lines` |
| 8 | Python | `python3 -m unittest discover -s tests -p 'test_*.py'` | ✅ `Ran 544 tests … OK (skipped=1)` |
| 9 | node:test | `node tools/nodeTestSuite.mjs` | ✅ 9 ملفات · 102 اختبار · 101 نجح · 1 تخطٍّ · 0 فشل |
| 10 | البناء | `npm run build` | ✅ Next 16 (Turbopack)، 42 مسار API في الخريطة |
| 11 | حرّاس مركّزة | `vitest run` على 7 ملفات أمنية | ✅ **123 اختبارًا** (`pinnedFetch`، `security2027`، `claimIdempotency`، `makerChecker`، `realRedisFlag`، `rateLimit`، `mfaFlag`) |
| 12 | بوابات المستودع | `hikmah --check` · `env_matrix_audit` · `theories_gate` · `capabilityTable` · `changelogCheck` | ✅ 60.5% hikmah · 61/61 متغيّرًا · 31/31 مبدأً · 18 صفًا · 270 مدخلًا |
| 13 | تحقق حقيقي (ساكن) | `python3 tools/verify_real.py --static-only --no-write` | ✅ `ok: true` · 42 مسارًا · `missing_auth: []` · `missing_rate_limit: []` · `dangerous_patterns: 0` · `hardcoded_secrets: []` · `unpinned workflows: []` |
| 14 | تشغيلات GitHub | `gh run list` | ✅ CI + CodeQL + Deploy + Post-deploy = `success` على `main` عند `2026-12-26T10:01Z` |
| 15 | تنبيهات CodeQL | `gh api -i …/code-scanning/alerts` | ⛔ `403` — والترويسات تحسم السبب: `X-Accepted-Github-Permissions: security_events=read` و`X-Oauth-Scopes:` **فارغة** ⇒ توكن تطبيق (App installation) بلا صلاحية `security_events`، لا «خطأ شبكة» |
| 16 | تنبيهات الأسرار | `gh api …/secret-scanning/alerts` | ⛔ `403` لنفس السبب؛ و`security_and_analysis: null` في بيانات المستودع ⇒ إعدادات الفحص غير مقروءة أصلًا بهذا التوكن |
| 17 | حماية الفرع | `gh api …/branches/main/protection` | ⛔ `403` (`administration` غائبة) — مع أن `permissions.admin: true` على مستوى المستودع، أي أن القيد في صلاحيات التطبيق لا في العضوية |
| 18 | Playwright | `npx playwright install chromium` | ⛔ `ECONNRESET cdn.playwright.dev` — لا متصفح، لا E2E |
| 19 | بوابات الانحراف بعد إضافة هذا التقرير | `node tools/precommit.mjs` ثم `--check` · `nation_builder --check` · `capabilities:check` · `theories_gate` · `env_matrix` · `hikmah --check` | ✅ كلها خضراء بعد إعادة التوليد (`STATE-DOSSIER`, `nation-map.svg`, `nexusMap.json`, `autonomy-panel`, `retrieval-eval`)، و`README` انتقل من 137 إلى 138 مستندًا |
| 20 | Vitest بعد إضافة التقرير (الجولة الخامسة) | `npm test` + `node tools/nodeTestSuite.mjs` | ✅ 244/244 · 3489/3489 · node:test 101/102 (1 تخطٍّ) |
| 21 | صلاحية تنبيهات الأمان (السبب الحرفي) | `gh api -i repos/…/code-scanning/alerts` | ⛔ `403` · `X-Accepted-Github-Permissions: security_events=read` · `X-Oauth-Scopes:` فارغة · `X-Oauth-Client-Id: Iv23lifFg4c9eT1T6hLC` ⇒ فجوة صلاحية تطبيق، قابلة للإغلاق من إعدادات التطبيق لا من الكود |
| 22 | قياس توقيع الالتزامات (أداة جديدة) | `node tools/commitSignatureAudit.mjs --max 6` | ✅ الأداة تعمل: `total=6 · merges=3 (signed=3) · work=3 (signed=0) · unsigned-work=3` — والثلاثة غير الموقّعة: `71bfe4a`, `29744ac`, `84aab28`؛ `--enforce` ⇒ `exit=1` |
| 23 | اختبار الأداة | `npx vitest run tests/commitSignatureAudit.test.ts` | ✅ 18/18 (كشف PGP/SSH، عدم اختلاق توقيع، `mergetag` ليس توقيعًا، سياسة الخروج) |
| 24 | الجولة النهائية بعد إعادة التوليد (R7) | `npm test` · `test:coverage` · `nodeTestSuite.mjs` · `unittest` | ✅ **245/245 ملفًا · 3507/3507 اختبارًا** · تغطية 85.47% · node:test 101/102 (1 تخطٍّ) · Python 544 OK (1 تخطٍّ) |
| 25 | **CI على PR #317** (أول تشغيل حقيقي) | `gh pr checks 317` + `gh api …/actions/jobs/…` | ❌ `verify (24)` و`verify (26)` فشلا عند **Typecheck**، و`e2e` فشل عند **Run Playwright E2E** — كلها في ~50-60 ثانية (سطر الخطوة من API، واللوغات محجوبة: `results-receiver`/`blob.core.windows.net`) |
| 26 | تشخيص السبب الجذري | `npm run typecheck` محليًا | ❌ ثم ✅: `tsc` أظهر 5 أخطاء في `tests/commitSignatureAudit.test.ts` (TS7006 معاملان بلا نوع، TS18048 `sig` قد تكون `undefined`) — **وهي أخطاء لم تكن موجودة لحظة تشغيلي المحلي السابق** لأن `tsc` جرى قبل إنشاء الملف. وبما أن `next build` يفحص `tests/` (tsconfig include = `**/*.ts`)، ففشل `e2e` كان **نتيجة واحدة** لفشل البناء الذي يشغّله `webServer` |
| 27 | بعد الإصلاح | `npm run typecheck` · `npm run build` · `npx vitest run tests/commitSignatureAudit.test.ts` | ✅ `tsc` نظيف · `next build` ناجح · 18/18 |
| 28 | **CI النهائي على PR #317** (`650ea55`) | `gh pr checks 317` | ✅ **كل الفحوص خضراء:** `verify (24)` 5m07s · `verify (26)` 6m08s · **`e2e` 1m19s** · `CodeQL` · `analyze` 1m17s · `Live PostgreSQL isolation gate` 36s · `Architecture evidence attestation` 9s |
| 29 | **إغلاق U4** | تشغيل `e2e` على PR | ✅ Playwright نُفِّذ فعليًا في CI على `650ea55` — 4 ملفات، مشروعا `desktop-chromium` و`mobile-chromium`، `webServer` بنى التطبيق وخدمه |
| 30 | فحص Vercel للنشر | `gh pr checks` | ℹ️ `Vercel Deployments … pass (0s)` — لا بناء معاينة لنشر الفرع، متسق مع §7.1 (الفحص يمرّ لأنه لا شيء يُبنى، لا لأن معاينةً أُنشئت) |
| 31 | **إعادة التشغيل على رأس التوثيق** (`50be0f6`) | `gh pr checks 317` | ✅ `verify (24)` 4m44s · `verify (26)` 5m51s · **`e2e` 1m08s** · `CodeQL` · `analyze` 1m11s · `postgres` 45s · `attestation` 6s — أي أن الأخضر ليس صدفة SHA واحد |

> **قيمة السطرين 19-20:** الريبو يمنع مستندًا «غير مسجَّل» — إضافة هذا التقرير أسقطت `nation_builder --check` و`nexus check` فورًا، وأُعيد توليد المشتقات حتى عادت خضراء، ثم أُعيد تشغيل الحزمة كاملة. هذا يعني أن كل رقم أعلاه صالح **للشجرة التي تحتوي هذا الملف**، لا لشجرة قبله.


---

## 3. البند ببند

### §1 — التوافق الخلفي وبوابة عدم الكسر

| البند | الحكم | الدليل | الفجوة |
|---|---|---|---|
| 1.1 لا تعديل مباشر على `main` أو متغيرات الإنتاج قبل المعاينة | ⛔ **غير مُتحقق** | تاريخ `main` يتقدّم بدمج PRs فقط (`14527b7`, `4ab5ef6`, `ce92b33` …)؛ لكن `gh api …/protection` = `403` | لا يمكن قراءة قاعدة الحماية. **والأخطر:** `vercel.json` يعطّل نشر Git لكل الفروع غير `main` (`deploymentEnabled.main: true` والبقية `false`، و`ignoreCommand` يتخطى غير `main`) ⇒ «معاينة Vercel قبل main» **غير ممكنة كسياسة راهنة**؛ `celasay.vercel.app` هو الإنتاج لا المعاينة |
| 1.2 لا كسر لمسار/Auth/`Elo` | ✅ | `verify_real`: 42/42 مسارًا مسجّلًا مصادقته وبوابة معدّله (`missing_auth: []`, `missing_rate_limit: []`)؛ 3507 اختبارًا (245 ملفًا) تشمل `authRoutesCoverage`, `authGateBehaviour`, `apiAccessMatrix`, `liveLeaderboard`; بناء ناجح | E2E غير منفَّذ (§5.2) — «لم ينكسر» مُثبت على مستوى الوحدة والتكامل لا على مستوى المتصفح |
| 1.3 لا أوامر تدميرية في الهجرات | ✅ | `DROP TABLE` = **0**، `TRUNCATE` = **0** على 24 هجرة؛ الموجود: 6 `drop policy if exists` (استبدال سياسات مفتوحة قديمة) + 1 `drop function if exists` بتوقيع قديم (مبرَّر في تعليق الهجرة لمنع غموض overload) | — |
| 1.4 الأعلام الثلاثة `OFF` افتراضيًا | ❌ **غائبة** | `grep -r ff_context_engine_v2\|ff_mcp_guard_v1\|ff_slm_router_v1` = 0 على `src/ tests/ tools/` | لا يوجد نظام أعلام في المشروع. المكافئ الوحيد: `CELASAY_PLAN_CARD` (opt-in صريح `=on`) و`CELASAY_MAKER_CHECKER` (افتراضي **ON** — عكس «OFF افتراضيًا») في `src/app/api/agent/route.ts:82,789,922` و`src/app/api/health/route.ts:227,230` |
| 1.5 Kill Switch عبر Upstash بلا Redeploy | 🟡 **موجود لكن لنطاق آخر** | `src/lib/mfaFlag.ts`: مفتاح `celasay:mfa:disabled` يُقرأ وقت الطلب، TTL أقصى 7200s، وفشل القراءة ⇒ `enforce` (fail-closed)؛ مُختبر ضد **مخزن HTTP حقيقي** لا mock (`tests/realRedisFlag.test.ts` + `tools/upstashStub.mjs`)؛ كذلك `VERCEL_DEPLOY_HALTED` في `src/lib/deployConsent.ts:142-145` | لا Kill Switch **لمحرّك السياق/MCP/SLM** لأن هذه المكوّنات غير موجودة؛ الموجود يحمي MFA والنشر فقط |

### §2 — هندسة السياق وضبط الكلفة

| البند | الحكم | الدليل | الفجوة |
|---|---|---|---|
| 2.1 فصل حتمي: ثابت غير قابل للاقتطاع مقابل طبقات متغيّرة | 🟡 | حدود صريحة في `src/lib/agentEngine.ts:312-322`: `MAX_HISTORY_TURNS=16`, `MAX_HISTORY_TURN_CHARS=4_000`, `MAX_CONTEXT_FILES=12`, `MAX_FILE_CONTEXT_CHARS=12_000`, `MAX_TOTAL_FILE_CONTEXT_CHARS=60_000`؛ وعزل ملفات العمل عن دور النظام بالكامل (`agentGuardrails.test.ts` §«prompt isolation») | الفصل قائم **بالحجم** لا **بالاسم/العقد**: لا توجد طبقات `system_contract` / `policy_guardrails` / `rag_citations` / `mcp_tool_schemas` / `conversation_window` كوحدات مستقلة بسقوف مستقلة. تقرير الريبو نفسه يصنّف «هندسة السياق» 🟡 (`docs/AGENT-SYSTEM-REVIEW-2027.md:37`) |
| 2.2 `estimateTokens` حتمي + سقف لكل طبقة قبل استدعاء المزوّد | ❌ | الموجود `estimateTokensCostMicroUsd` (`src/lib/models.ts:607`) — **تقدير كلفة للتقرير**، لا مقدّر توكنز لنص الموجّه ولا بوابة سقف | لا دالة `estimateTokens(text)` ولا `budget` لكل طبقة؛ السقوف بالحروف لا بالتوكنات. أي ادعاء «سقف توكنات» اليوم غير مُثبت |
| 2.3 توجيه هجين T0/T1/T2 | 🟡 | T0 حتمي بلا LLM: `src/lib/localArithmetic.ts`, `src/lib/localAlgorithmicTurn.ts`, `src/lib/cells/*`؛ T1 نموذج صغير محلي: `src/lib/localSmallGenerative.ts`; T2 frontier عبر `src/lib/llmTransport.ts`; التوجيه المقاس `src/lib/adaptiveRouter.ts` يعمل `shadow`/`canary` مع fallback صريح (`insufficient-samples`, `quality-floor-unmet`) | لا موجّه موحّد بتسمية T0/T1/T2 ولا علم `ff_slm_router_v1`. و`adaptiveRouter` **لا يستبدل** المسار الثابت إلا في canary بنطاق ضيق |
| 2.4 قياس Delta: Tokens/Request وLatency p95 قبل/بعد | ❌ **غير قابل للقياس هنا** | لا مفاتيح مزوّدين ولا وصول للإنتاج في هذه البيئة | لا رقم قبل ولا بعد. أي رقم يُكتب هنا سيكون مختلقًا — وهذا بالضبط ما تمنعه القائمة |
| (ملاحظة) تحكيم `Elo` | ✅ **لم يُستبدل** | `src/lib/liveLeaderboard.ts:95` — جدول Elo **حتمي** يُبنى من تصويتات A/B الحيّة المكتملة فقط؛ لا يوجد نموذج لغوي يحكم النتيجة (`grep judge/arbiter` في `src/lib` = مفاهيم تقييم أدلة لا تحكيم نماذج) | لا يوجد «نموذج تحكيم» لاختبار تكافؤه — البند يصف مخاطرة غير قائمة |

### §3 — تأصيل RAG والانضباط غير المتزامن

| البند | الحكم | الدليل | الفجوة |
|---|---|---|---|
| 3.1 `insufficient_context` صريح بدل الهلوسة | ❌ | `grep -ri insufficient_context` = **0**. الأقرب: وسوم `insufficient-evidence` في `src/lib/evidenceDecision.ts:592,625` — **استشارية ولا تحجب** (نصّها: «never blocks execution»)؛ و`src/lib/uncertainty.ts` طبقة خاملة «لا يستدعيها أي مسار إنتاج اليوم» | لا حالة رفض صريحة يُرجعها المسار عند غياب سياق موثّق. المسار الحالي يجيب أو يعلن «demo/fallback» |
| 3.2 فهرسة Drive/Colab خارج المسار الحرج | ✅ (للدردشة) | الفهرسة تُستدعى فقط في إجراء صريح `action: 'index-drive'` داخل `src/app/api/connectors/google-drive/route.ts:390,433,518`؛ ومسار الدردشة يستخدم **قارئًا** فقط `createDriveSearch` (`src/lib/driveIndex.ts:248`، ربطه في `agent/route.ts:481-482`)؛ والفهرس best-effort: غياب الجدول ⇒ `available:false` بلا رمي | لا فهرسة Colab في الشجرة أصلًا؛ ولا `waitUntil/after()` — أي فهرسة تُنتظر داخل طلبها الخاص (مقبول لأنها ليست مسار الحوار) |
| 3.3 جداول تدقيق + RLS + `auth.uid() = user_id` | ❌ للجدولين / 🟡 للنمط | `celasay_context_audit` و`celasay_mcp_execution_log` = **0 تطابق**. النمط القائم: 12 هجرة تُفعّل RLS، و`user_connectors`/`session_op_idempotency` **deny-by-default بلا أي policy** + `revoke ... from anon, authenticated` + service-role فقط. لا يوجد أي `auth.uid()` في الهجرات (`grep` = 0) | صياغة البند تفرض سياسات `auth.uid()=user_id`؛ الريبو يختار نموذجًا مختلفًا (service-role + owner-token). يجب إمّا تعديل صياغة البند أو إضافة السياسات. **والأهم:** لا جدولين جديدين لتدقيقهما |
| (ملاحظة) تطابق مخطط الإنتاج | ⛔ | `verify_real` يقرأ التطابق من حزمة أدلة **مؤرّخة 2026-12-06**: `live_applied_migrations: 16/24`، و8 ترحيلات «معلّقة» (`20261214…20261226`) | الحزمة عمرها 20 يومًا، وتشير إلى أن آخر 8 هجرات (منها `drive_file_index` و`workspace_quotas`) غير مطبَّقة على `fjvwinhmqrgpegcpkwwb` — بينما `CHANGELOG` (#315) يقول إن 22/24/25 مطبَّقة. **تعارض غير محسوم بلا وصول حي** ⇒ كل ما يتعلق بـ«الإنتاج مطابق للشجرة» يبقى `UNVERIFIED` |

### §4 — أمان MCP والفشل الآمن

| البند | الحكم | الدليل | الفجوة |
|---|---|---|---|
| 4.1 Allowlist ضد SSRF (عناوين داخلية) | ✅ **الأقوى في الملف** | `src/lib/ssrfGuard.ts`: HTTPS فقط، منفذ 443، لا credentials، لا query/fragment، حجب host خاص/محلي/metadata، **كل** سجلات DNS يجب أن تكون عامة، ثم **تثبيت IP** (resolve مرّة → lookup مخصّص) لإغلاق TOCTOU/rebinding، و`redirect:'error'` إلزامي؛ حجب `::ffff:` و`::a.b.c.d` والأشكال المكتوبة `2130706433`/`0x7f000001` | — (اختبارات 4.1 ضمن 123 اختبارًا ناجحًا: `isPinnedAddressBlocked`, `resolvePublicAddressesOnce`, rebinding proof) |
| 4.2 `read` افتراضي + `humanApproved` صريحة للكتابة | 🟡 | الأدوات في حلقة الوكيل **read-only بنيويًا** — يُقاس بحصر واردات المحرّك لا بجملة في الـprompt (`tests/loopToolsReadOnly.test.ts`)؛ مستويات صلاحية ثلاثية + اعتماد خطة (`src/lib/planVerifier.ts:21,56`)؛ مراجع مستقل fail-closed (`src/lib/makerChecker.ts`: `checker-rejected/malformed/timeout/unavailable/fingerprint-mismatch` + بصمة تربط الموافقة بالحمولة) | لا حقل `humanApproved` ولا أدوات `write/delete` في سطح MCP (`src/lib/cells/mcp.ts`: 5 أدوات قراءة، `readOnlyHint: true`). البند يوصف خطرًا غير موجود اليوم — **سقط سهوًا كـ«مُثبت» لأن القدرة غائبة لا لأن الحاجز مُختبَر ضد كتابة حقيقية** |
| 4.3 Idempotency Key (Redis أو `UNIQUE`) | ✅ جزئيًا | `supabase/migrations/20261207000000_claim_idempotency.sql`: `primary key (user_id, idempotency_key)` + `action in ('claim')` + deny-all RLS؛ `deriveIdempotencyKey` لطابور المهام (`agent/route.ts:302`); `src/lib/quotaReservation.ts` (مفتاح واحد لكل محاولة)؛ اختبار `claimIdempotency.test.ts` ضمن الـ123 | لا مفتاح تكرار على **تنفيذ أدوات MCP** (لا تنفيذ كتابة أصلًا). النطاق المعلن في الهجرة «claim فقط» — والريبو يوثّق ذلك بصدق |
| 4.4 Fail-Closed عند فشل Redis/التحقق | ✅ | `src/lib/rateLimit.ts:116-117` (تعطيل fail-open في SDK، والسباق الخارجي يسقط على حارس محلي **يفرض**)، `:159-161` (خطأ Redis ⇒ لا فتح)، `mfaFlag` (فشل قراءة ⇒ enforce)، `deployConsent` (`no-shared-store` ⇒ منع) | — |
| 4.5 CodeQL + Secret-Leak = PASS بلا تحذيرات حرجة | ⛔ **غير مُثبت** | CodeQL يعمل ويمرّ اليوم (run `success` على `main`)؛ `verify_real` يفحص الأسرار ساكنًا: `hardcoded_secrets: []`، `client_secret_reads: []`، `pattern_hits: 0`؛ `.github/workflows/*` كلها Actions مثبَّتة بـSHA (0 `unpinned`) | **`success` للتشغيل ≠ صفر تنبيهات**: `codeql-action/analyze` لا يُسقط المهمة على التنبيهات، و`gh api …/code-scanning/alerts` = **403**. كذلك `.github/codeql/codeql-config.yml` **يستثني** `src/lib/llmTransport.ts` من `js/request-forgery` بمبرر موثّق (المستثنى هو ملف العبور المقصود نحو `baseUrl` من المستخدم) — الاستثناء مقبول هندسيًا لكنه يعني أن «CodeQL بلا تحذيرات» ليس صفرًا مطلقًا |
| 4.6 كل الـCommits موقّعة تشفيريًا | ❌ | `14527b7` (merge) ⇒ `verified: true` موقّع بـGitHub web-flow؛ `4ab5ef6` (merge) ⇒ `gpgsig` موجود؛ **`29744ac` و`84aab28` ⇒ `gpgsig` = 0** | الالتزامات العادية على الفرع **غير موقّعة**. القائمة تطلب «جميع الـCommits» ⇒ شرط غير محقق |

### §5 — إثباتات تجريبية بلا ادعاءات مُحاكاة

| البند | الحكم | الدليل | الفجوة |
|---|---|---|---|
| 5.1 Vitest (أساس + حرّاس: اقتطاع، SSRF، `insufficient_context`، Idempotency) | 🟡 | ✅ الأساس: 3507/3507 في الشجرة النهائية (3489 قبل إضافة الأداة). ✅ SSRF: `pinnedFetch.test.ts` + `security2027.test.ts:68-138`. ✅ الاقتطاع/الحدود: `agentGuardrails.test.ts:232,317,383`. ✅ Idempotency: `claimIdempotency.test.ts` | ❌ حارس `insufficient_context` غير موجود (لأن الحالة غير موجودة). ⚠️ جولة ثالثة سقط فيها اختبار واحد لم يتكرر (§7.6) |
| 5.2 Playwright (المسارات الأساسية + عدم كسر `Elo`/Auth) | ✅ **في المراجعة 3** | 4 ملفات: `e2e/{account-isolation,auth-gate-flicker,onboarding,security-and-gate}.spec.ts`؛ **نُفِّذت في CI على `650ea55`: pass 1m19s** (تشغيل `51938851404`) | كان ⛔ في المراجعة 1-2 لغياب Chromium في sandbox الوكيل فقط |
| 5.3 فحوصات Python / CI Gates | ✅ | 544 unittest(`OK`) · 102 node:test(`fail 0`) · hikmah 60.5% · env 61/61 · theories 31/31 · capabilities 18 · changelog 270 · verify_real `ok:true` | — |
| 5.4 `429/5xx` Fallback بين OpenAI/Gemini/OpenRouter/**Groq** | 🟡 | السياسة موجودة ومقيسة: `isRetryableAutoProviderError` يقبل `400, 404, 429, ≥500` ويرفض المصادقة/الإلغاء (`src/lib/agentErrorPolicy.ts`); أدلة الفشل عبر المزوّدين في `security2027.test.ts:341,386,423,465`; ثلاثة مزوّدين فقط: `src/lib/models.ts:139` = `openai \| gemini \| openrouter` | **`groq` غير موجود في `src/` إطلاقًا** (`grep -r groq src/` = 0؛ يظهر فقط في `tests/envMatrix.test.ts` و`tools/env_matrix_audit.py`). بند رباعي لا يمكن أن يمرّ بثلاثة مزوّدين |
| 5.5 «UNVERIFIED» مُعلن لا مخفي | ✅ (لهذا التقرير) | §6 أدناه | — |

---

## 4. الالتباس الجوهري: القائمة تصف PR غير موجود

| العنصر المطلوب في القائمة | تطابقات في الشجرة | الحكم |
|---|---|---|
| `ff_context_engine_v2` | 0 | ❌ |
| `ff_mcp_guard_v1` | 0 | ❌ |
| `ff_slm_router_v1` | 0 | ❌ |
| `celasay_context_audit` | 0 | ❌ |
| `celasay_mcp_execution_log` | 0 | ❌ |
| `insufficient_context` | 0 | ❌ |
| `humanApproved` | 0 | ❌ |
| `estimateTokens(...)` لسقف طبقة | `estimateTokensCostMicroUsd` (كلفة فقط) | ❌ |
| Kill Switch لمحرّك السياق | `celasay:mfa:disabled` (MFA) · `VERCEL_DEPLOY_HALTED` (نشر) | 🟡 |
| مزوّد `Groq` | 0 في `src/` | ❌ |

**الترجمة الحوكمية:** إمّا (أ) أن القائمة تُرفَق بـPR قادم لم يُفتح بعد ⇒ تسليمها الآن بلا SHA و«Signed: YES» هو **تزكية شكلية**؛ أو (ب) أن القائمة مُقترحة كـ«معيار 2027» يُطبَّق بأثر رجعي على الشجرة ⇒ في هذه الحالة **يفشل الريبو في 6 بنود و4 غير مُتحقَّقة**، وهذا لا يُصلَح بتوقيع بل بكود.

---

## 5. ما هو موجود فعلًا ويستحق أن يُعتمد كأساس (لا يُرمى)

هذه ليست قائمة مجاملات؛ كلها أدلة نُفِّذت في هذه الجلسة:

1. **SSRF/IP-pinning** — من أقوى ما في الشجرة: إغلاق TOCTOU بـ`lookup` مثبَّت، وحجب أشكال IPv6 المُحوَّلة والـinteger/hex. 123 اختبارًا مركّزًا ناجحًا.
2. **Fail-closed** في ثلاث نقاط مستقلة: حدود المعدل، علم MFA، إذن النشر — كلها تسقط إلى «الأكثر تشددًا» عند فقد المخزن.
3. **Maker–Checker مستقل** ببصمة تربط الموافقة بالحمولة بالضبط (يمنع تعديل الحمولة بعد الموافقة).
4. **Kill switch مُثبت ضد مخزن HTTP حقيقي** (`tests/realRedisFlag.test.ts`) — لا mock؛ وهذا استثناء نادر جدًا في مشاريع مشابهة.
5. **حدود أدوات مقيسة بالكود** لا بالـprompt (`tests/loopToolsReadOnly.test.ts` يحصر واردات المحرك).
6. **RLS deny-by-default** في كل الجداول الحساسة + `revoke` للمجهولين.
7. **بوابات مستودع حقيقية** لا زخرفة: 3507 اختبارًا، 544 Python، 102 node:test، وبناء ناجح — كلها في الجلسة نفسها، وأحد الفشلين وُجد انحرافًا حقيقيًا فأُصلح.

---

## 6. مخرجات غير مُتحقَّقة (UNVERIFIED) — الأسباب صريحة

> **تحديث المراجعة 3:** `U4` أُغلق بدليل CI. **تحديث المراجعة 4:** `U5` انقسم — `U5a` (حمولة الطلب وكلفة بناء الموجّه) **مقيس** في `docs/evidence/context-delta.json`، و`U5b` (p95 عبر مزوّد حقيقي) **UNVERIFIED** لغياب المفاتيح. الباقي مفتوح بأسبابه: `U1/U2/U3` صلاحيات إدارية، `U6` وصول حي، `U7` ميزة غير موجودة (أصبحت موجودة خلف علم مطفأ)، `U8` مزوّد غير منفَّذ، `U9` مفتاح توقيع.

| # | ما لم يُتحقق | السبب الدقيق | كيف يُغلق |
|---|---|---|---|
| U1 | تنبيهات CodeQL = 0 (بلا حرجة) | `403` + ترويسة الاستجابة `X-Accepted-Github-Permissions: security_events=read` مع `X-Oauth-Scopes:` **فارغة** و`X-Oauth-Client-Id: Iv23lifFg4c9eT1T6hLC` ⇒ توكن تطبيق GitHub بلا صلاحية `security_events` | منح تطبيق GitHub صلاحية **Security events: Read** (أو PAT بـ`security_events`)، ثم `gh api repos/…/code-scanning/alerts?state=open` — الإجراء إداري بحت، لا يمسّ الكود |
| U2 | Secret scanning على مستوى GitHub | `403` لنفس السبب، و`security_and_analysis: null` في بيانات المستودع ⇒ الحالة نفسها غير مقروءة | تمكين Secret Scanning + Push Protection، ثم القراءة بنفس الصلاحية. **بديل قائم الآن:** الفحص المحلي في `tools/verify_real.py` أعطى `hardcoded_secrets: []` و`pattern_hits: 0` — يُغطّي الشجرة، لا تاريخ Git ولا أسرار ما بعد الدفع |
| U3 | حماية فرع `main` (منع الدفع المباشر، الفحوص المطلوبة) | `403` رغم `permissions.admin: true` على المستودع ⇒ القيد في صلاحيات التطبيق (`administration`) لا في العضوية | توكن/تطبيق بـ`administration: read`، أو لقطة من `Settings → Branches`. **بديل جزئي قائم:** تاريخ `main` (20 التزامًا) يدمج PRs فقط، و`deploy-production.yml` يرفض أي `GITHUB_REF` غير `refs/heads/main` |
| ~~U4~~ | ~~Playwright / E2E~~ | **مُغلق في المراجعة 3:** CI على PR #317 شغّل `e2e` على `650ea55` ⇒ `pass` في 1m19s (لم يكن حاجز CDN إلا في sandbox الوكيل) | — |
| U5a | Delta حمولة الطلب + كلفة بناء الموجّه | ~~غير مقيس~~ **مقيس** في P1-B: 1239.5→1100.83 توكن/طلب تحت سقف مُعلَن (−11.19%)، وكلفة بناء +73µs p95 | `docs/evidence/context-delta.json` + `tests/contextDelta.test.ts` |
| U5b | p95 الحقيقي عبر مزوّد (زمن الشبكة) | لا مفاتيح مزوّدين ولا وصول إنتاج من هذه البيئة | قياس في Preview/Production بمفاتيح، مع خط أساس مثبّت على `14527b7` |
| U6 | تطابق مخطط الإنتاج (24 هجرة) | المصدر الوحيد المتاح حزمة أدلة 2026-12-06 (`live 16/24`)، ولا وصول لـ`fjvwinhmqrgpegcpkwwb` | `supabase/checks/PROD-READONLY-AUDIT.sql` على الإنتاج، ثم تحديث الحزمة |
| U7 | Kill Switch لمحرّك السياق/MCP/SLM | الكائن غير موجود (لا يمكن اختبار مفتاح لميزة لم تُكتب) | يُثبت بعد تنفيذ الميزة، بنفس نمط `realRedisFlag.test.ts` |
| U8 | `groq` كمسار failover | المزوّد غير مُنفَّذ في `src/` | تنفيذ المزوّد + اختبار 429/5xx رابع، أو حذف Groq من القائمة |
| U9 | التزامات موقّعة بالكامل | التزامات الفرع بلا `gpgsig` (عيّنة: `29744ac`, `84aab28`) | تفعيل `commit.gpgsign`/توقيع الويب، أو إلزام التوقيع في الحماية (U3) |

---

## 7. ملاحظات حوكمة إضافية كشفها الفحص (لم تُطلب، لكنها تُسقط ادعاءات)

**7.1 قيود بيئة المعاينة (`vercel.json`) — «معاينة قبل main» غير مفعّلة حاليًا، وليس خطأً في التنفيذ.**
`vercel.json`: `deploymentEnabled` = `main: true` و`arena/**`, `feat/**`, `fix/**` … = `false`، و`ignoreCommand` يخرج 0 (تخطٍّ) لأي فرع غير `main`. فأي بند يقول «جرّب على Vercel Preview ثم ادمج» يصف بيئة غير موجودة في الإعداد الحالي. الحل: تشغيل Preview لفرع واحد محدّد (`deploymentEnabled` لذلك النمط) أو اعتماد CI + `post-deploy-verify` بديلًا معلنًا. **ولهذا فإن كل بند في القائمة يفترض «معاينة قبل main» يجب أن يُقرأ الآن: غير مفعّل — لا فاشل.**

**7.2 `changelog:check` أخضر بينما السجل متأخر 20 PR.**
مخرج البوابة: `changelog: 270 entries, newest PR #296, structure OK` — و`main` على PR #316. البوابة (كما توثّق نفسها) **بنيوية بلا شبكة**، ومقارنة GitHub اختيارية (`--network`) ولا تُسقط افتراضيًا. أي «CI يمنع الدمج الصامت» هنا أضعف من عنوانه.

**7.3 CodeQL يستثني ملف العبور من `js/request-forgery`.**
`.github/codeql/codeql-config.yml` يستثني `src/lib/llmTransport.ts` مع مبرر مكتوب (الحاجز وقت تشغيل لا يعرفه الاستعلام). المبرر مقبول، لكن العبارة الصحيحة هي «CodeQL نظيف على بقية الشجرة» لا «CodeQL نظيف».

**7.4 توقيع الالتزامات غير شامل — ومقيس الآن بأداة لا بالعين** `node tools/commitSignatureAudit.mjs --max 6` على هذا الفرع:

```
total=6 · merges=3 (signed=3)
work=3 (signed=0) · unsigned-work=3
unsigned: 71bfe4a · 29744ac · 84aab28
```

أي أن **كل** التزامات العمل في النافذة غير موقّعة، والدمجات الثلاثة موقّعة بـweb-flow من GitHub. الأداة تقرأ ترويسة `gpgsig`/`gpgsig-sha256` من كائن الالتزام مباشرة، فلا تحتاج ثنائية `gpg` (الغائبة في هذه البيئة: `error: cannot run gpg`) ولا شبكة — وهذا فرق بين **ادعاء** القياس و**أداة** قياس. الحدّ المعلن: الأداة تثبت **وجود** توقيع ونوعه، ولا تثبت صلاحيته؛ الصلاحية تُقرأ من `commits/{sha}.verification` على GitHub.

**7.5 تعارض بيانات الهجرات.** `verify_real` (من حزمة 12-06) يقول 8 هجرات معلّقة؛ `CHANGELOG` (#315, 2026-12-26) يقول 22/24/25 مطبَّقة. أحدهما قديم؛ لا حسم بلا قراءة حية.

**7.6 سجل الجولات: سقوطان، أحدهما كان انحرافًا حقيقيًا كشفته البوابات نفسها.** سبع جولات كاملة للحزمة:

| الجولة | الأمر | النتيجة | التفسير |
|---|---|---|---|
| R1 | `npm test` | ✅ 3489/3489 | خط أساس |
| R2 | `npm test` | ✅ 3489/3489 | إعادة تثبت الاستقرار |
| R3 | `test:coverage` | ⚠️ 3488/3489 | **لم يُفسَّر** — المخرج كان مُرشَّحًا في الأنبوب فلم يُحفظ اسم الاختبار؛ لم يتكرر |
| R4 | `test:coverage` | ✅ + تغطية 85.47% | — |
| R5 | `npm test` (بعد إضافة التقرير) | ✅ 3489/3489 | التقرير وحده لا يكسر شيئًا بعد تسجيله |
| R6 | `npm test` (بعد إضافة الأداة واختبارها) | ❌ فشلان | **ليس تذبذبًا:** `liveDocNumbers` (الوثيقة تقول 244 ملفًا والشجرة 245) و`gateCoverage`/`retrievalEval` (مشتقات قديمة) ⇒ البوابات كشفت انحرافًا حقيقيًا أحدثته إضافتي |
| R7 | بعد إعادة التوليد | ✅ 3507/3507 · تغطية 85.47% | إصلاح المشتقات ونصّ العدّاد (سطر 24 في §2) |
| R8 | **CI على PR #317** | ❌ `verify` (Typecheck) + `e2e` | أخطاء أنواع في ملف الاختبار الجديد (TS7006/TS18048). `e2e` سقط تبعًا لا استقلالًا: `webServer` يشغّل `npm run build`، و`next build` يفحص `tests/` |
| R9 | بعد إصلاح الأنواع | ✅ `tsc` + `build` + 18/18 محليًا | الدليل على أن السبب كان واحدًا لا اثنين |
| R10 | **CI على PR #317 بعد الإصلاح** | ✅ كل الفحوص خضراء (`verify 24/26` · `e2e` · `CodeQL` · `postgres` · `attestation`) | الجولة الوحيدة التي جمعت الحزمة كاملة + المتصفح + التحليل الساكن على SHA واحد |

الخلاصة الصادقة: **ليست 9/9**. ثلاثة سقوطات: (R3) بلا تفسير ولم يُحفظ مخرجه، (R6) انحراف مشتقات أحدثته إضافة التقرير، (R8) أخطاء أنواع أحدثتها إضافة الأداة واختبارها — والأخير كشفه CI لا القياس المحلي، لأن `tsc` جرى قبل إنشاء الملف. سقوطان من ثلاثة كانا **انحرافًا حقيقيًا في عملي** لا هشاشة في البوابات؛ والبوابات أسقطتهما كما وُضعت لتفعل. القاعدة المستفادة: `--reporter=junit` محفوظ لكل جولة، و`tsc`/`build` يُعاد تشغيلهما **بعد** آخر ملف يُضاف.

**7.8 درس مقيس: القياس المحلي يتقادم بمجرّد إضافة ملف — وCI هو الذي كشفه.** أمر `npx tsc --noEmit` الذي شغّلته في بداية الجلسة كان نظيفًا **لأنه جرى قبل إنشاء `tools/commitSignatureAudit.mjs` واختباره**. وبعد إضافتهما، صار `tsc` يُسقط خمسة أخطاء، وصار `next build` يفشل تبعًا (tsconfig يشمل `**/*.ts`)، فسقط `e2e` لأن `webServer` يبني التطبيق قبل تشغيله. الدرس العملي: ترتيب الأدلة جزء من الدليل — لا يُنقل «tsc نظيف» من لحظة سابقة إلى شجرة لاحقة. ولهذا أُعيد تشغيل `tsc` و`build` **بعد** آخر تعديل، وسُجّل الفشل هنا بالرقم لا بالاعتذار.

**7.7 الإعداد لا يطابق بيئة CI.** الحزمة تطلب Node `^24 || >=26` وCI يشغّل 24/26، بينما هذه الجلسة على 22.22.3 (`EBADENGINE`). كل النتائج أعلاه صحيحة **لهذه البيئة**؛ «مطابقة CI» تبقى غير مُتحقَّقة رسميًا.

---

## 8. ترتيب P0 / P1 للانتقال من `BLOCK` إلى `APPROVE (Shadow/Internal)`

عمود «الحالة» يفصل بين **ما أُغلق في المراجعة 2** (إثبات الفجوة أو أداة قياسها) و**ما يبقى على المالك** (صلاحية إدارية أو قرار). لا بند يُعتبر مغلقًا لأن أحدًا قال إنه مغلق.

### P0 — إغلاق الحوكمة (شرط مسبق لأي توقيع)

| # | المطلوب | معيار الإثبات | الحالة |
|---|---|---|---|
| P0-1 | قراءة تنبيهات CodeQL + Secret Scanning (أو استثناء إداري مكتوب) | `code-scanning/alerts?state=open` = 0 حرجة + `secret-scanning/alerts?state=open` = 0 (U1, U2) | 🟡 **السبب موثّق حرفيًا:** `X-Accepted-Github-Permissions: security_events=read` و`X-Oauth-Scopes:` فارغة ⇒ فجوة صلاحية تطبيق. الإغلاق إداري (منح Security events: Read)، لا كود |
| P0-2 | توقيع جميع التزامات العمل بـGPG/SSH | `node tools/commitSignatureAudit.mjs --ref origin/main --max 50 --enforce` = `exit 0` | 🟡 **أداة القياس جاهزة ومُختبرة** (18 اختبارًا، تقرأ `gpgsig` من الكائن بلا `gpg`)، والقياس الحالي: `work=3 (signed=0)`. التفعيل ينتظر مفتاحًا موثّقًا على الحساب — مفتاح يُولَّد داخل sandbox لا يصبح `verified` على GitHub |
| P0-3 | فحص حالة الهجرات الفعلية في `fjvwinhmqrgpegcpkwwb` | مخرج `supabase/checks/PROD-READONLY-AUDIT.sql` بتاريخ اليوم، ثم تحديث حزمة الأدلة | ⬜ مفتوح — لا وصول حي من هذه البيئة (U6). التعارض قائم: حزمة `2026-12-06` تقول 16/24، و`CHANGELOG #315` يقول 22/24/25 مطبَّقة |
| P0-4 | تشغيل E2E فعليًا على الـSHA | رابط تشغيل `e2e` أخضر على PR | ✅ **مُغلق:** PR #317 · تشغيل `51938851404` · `e2e pass 1m19s` على `650ea55` |

### P1 — توحيد النطاق (إزالة الالتباس بين «تقرير» و«خطة ترقية»)

| # | الخيار | الأثر | التوصية |
|---|---|---|---|
| P1-A | PR ترقية مستقل يضيف `ContextBuilder` + `MCP Guard` + `SLM Router` خلف أعلام (`ff_*`)، مع الهجرات وجدولي التدقيق | أكبر أثر: يفتح البنود الستة الغائبة، لكنه تغيير سلوكي يحتاج بواباته الخاصة (اقتطاع، SSRF، idempotency، `insufficient_context`) | **يُخطَّط كـPR منفصل**، لا يُخلط بهذا التوثيقي |
| P1-B | تفعيل Preview لفرع التطوير في `vercel.json` | يجعل «معاينة قبل `main`» ممكنة؛ لكنه يوسّع سطح متغيرات بيئة المعاينة، ويحتاج تعديل `ignoreCommand` أيضًا (اليوم يخرج 0 لأي فرع غير `main`) | **قرار مالك** — التفصيل في §7.1 |
| P1-C | إبقاء هذا التقرير «as-built» منفصلًا عن خطة الترقية | صفر مخاطرة، ويُبقي §9 صادقة | **المُعتمد في المراجعة 2** (هذا الملف) |

### لماذا يبقى `BLOCK` بعد إغلاق جزئي؟

لأن ما أُغلق هو **إثبات الفجوة** (صرنا نعرف سبب `403` بالحرف، ونقيس التوقيع بأداة)، بينما **الفجوة** نفسها (صلاحية إدارية + مفتاح توقيع + وصول حي للهجرات) لم تُغلق. تصنيف «مغلق» على بند لم يُغلق هو بالضبط الخطأ الذي تمنعه القائمة في §5.

---

## 9. القائمة «As-Built» — ما يُوقَّع عليه اليوم (لا ما نتمناه)

هذه هي القائمة بعد إعادة الصياغة: **لا بند يشير إلى مكوّن غير موجود على `14527b7`**. كل ما هو غائب انتقل إلى «ملحق أ» بوصفه *مؤجّلًا*، لا بندًا مُدّعى. الدليل المُرقَّم بين قوسين يحيل إلى جدول §2 أعلاه.

```markdown
# PR Governance & Release Checklist — celasay · AS-BUILT @ 14527b7

Branch: arena/734b9549-celasay → main
Commit SHA: 14527b76ebebc99573ca58a13ca81a684213fdaf   (Signed: NO — الدمجات موقّعة، التزامات العمل لا)
Scope: توثيق + أداة قياس واحدة — صفر تغيير في سلوك التطبيق، صفر هجرة، صفر متغير بيئة
Target Environment: الإنتاج celasay.vercel.app (المعاينة معطّلة لكل الفروع — §7.1) · Supabase fjvwinhmqrgpegcpkwwb (بلا وصول حي)

## 1. Backward Compatibility & Zero-Breakage
- [x] main يتقدّم بالدمج فقط (20 التزامًا: دمجات PRs) — وقاعدة الحماية غير مقروءة (403) ⇒ U3
- [x] لا كسر لمسار/Auth/Elo — 42/42 مسارًا مصادقًا (verify_real) · 3507 اختبارًا · build ناجح (13، 4، 10)
- [x] لا DROP TABLE / TRUNCATE على 24 هجرة — 0/0 (1.3)
- [x] حدود الأمان القائمة تعمل: SSRF بـIP-pinning · fail-closed ×3 · Maker–Checker · أدوات read-only بالكود (11)
- [x] E2E (Playwright) — نُفِّذ ونجح في CI: PR #317 · تشغيل `51938851404` · 1m19s (U4 مُغلق)
- ملاحظة: الأعلام ff_context_engine_v2 / ff_mcp_guard_v1 / ff_slm_router_v1 **ليست في هذه الشجرة** ⇒ ملحق أ

## 2. Context Engineering & Cost Discipline
- [x] سقوف سياق صريحة وحتمية بالحرف: 16 دورًا × 4000 · 12 ملفًا × 12000 · إجمالي 60000 (agentEngine.ts:312-322)
- [x] عزل ملفات العمل عن دور النظام بالكامل — agentGuardrails.test.ts (11)
- [ ] طبقات مسماة (system_contract / policy_guardrails / rag_citations / mcp_tool_schemas / conversation_window) — غير موجودة ⇒ ملحق أ
- [ ] estimateTokens حتمي لكل طبقة + سقف توكنات قبل استدعاء المزوّد — غير موجود (المتاح: تقدير كلفة models.ts:607) ⇒ ملحق أ
- [x] Tier 0 حتمي بلا LLM (localArithmetic / localAlgorithmicTurn / cells) · Tier 1 محلي (localSmallGenerative) · Tier 2 frontier (llmTransport)
- [ ] موجّه موحّد T0/T1/T2 بعلم ff_slm_router_v1 — غير موجود؛ الموجود adaptiveRouter بوضع shadow/canary ⇒ ملحق أ
- [x] Elo لم يُستبدل: جدول حتمي من تصويتات A/B الحيّة (liveLeaderboard.ts:95) — لا نموذج تحكيم ليُختبر تكافؤه
- [ ] Delta: Tokens/Request وLatency p95 — UNVERIFIED (بلا مفاتيح/إنتاج) ⇒ U5

## 3. RAG Grounding & Async Discipline
- [x] الفهرسة خارج مسار الحوار: تُستدعى فقط في action=index-drive؛ الدردشة تقرأ فقط (driveIndex.ts:248 · agent/route.ts:481)
- [x] RLS مفعّل على كل الجداول الحساسة بنموذج **deny-by-default** + revoke للمجهولين (12 هجرة)
- [ ] حالة insufficient_context صريحة — غير موجودة؛ الأقرب وسوم استشارية لا تحجب ⇒ ملحق أ
- [ ] جدولا celasay_context_audit / celasay_mcp_execution_log — غير موجودين ⇒ ملحق أ
- [ ] سياسات auth.uid() = user_id — **غير موجودة بالنموذج الحالي** (service-role + owner token)؛ البند يستلزم إمّا سياسات أو تصحيح صياغة ⇒ U/P1
- [ ] تطابق مخطط الإنتاج — UNVERIFIED (حزمة 2026-12-06: 16/24) ⇒ U6

## 4. MCP & Fail-Closed Security
- [x] SSRF/IP-pinning: HTTPS·443·بلا credentials·كل سجلات DNS عامة·تثبيت IP ضد rebinding·redirect:error — 123 اختبارًا (11)
- [x] أدوات الحلقة read-only **بنيويًا** (حصْر واردات المحرك) + اعتماد خطة + Maker–Checker ببصمة حمولة
- [ ] humanApproved صريح للكتابة — غير موجود؛ لا توجد أدوات write/delete أصلًا (سطح MCP = 5 أدوات قراءة) ⇒ ملحق أ
- [x] Idempotency: UNIQUE(user_id, idempotency_key) + طابور + حجوزات حصة (claimIdempotency)
- [x] Fail-Closed عند فقد Redis/التحقق في: حدود المعدل · علم MFA · إذن النشر
- [x] Kill Switch مُثبت ضد مخزن HTTP حقيقي: celasay:mfa:disabled (TTL ≤ 2h) + VERCEL_DEPLOY_HALTED
- [ ] CodeQL/Secret alerts = 0 — UNVERIFIED: 403 (security_events مطلوبة) ⇒ U1/U2
- [ ] جميع الالتزامات موقّعة — NO: المقيس work=3 signed=0 (71bfe4a · 29744ac · 84aab28) ⇒ U9

## 5. Empirical Proofs
- [x] Vitest: 245 ملفًا / 3507 اختبارًا في الشجرة النهائية (كان 3489 قبل أداة القياس) — التفاصيل والسقوطات في §7.6
- [x] التغطية: 85.47% stmts · 74.55% branch · 83.28% funcs · 87.94% lines
- [x] Python: 544 OK (1 تخطٍّ) · node:test: 101/102 · build + tsc + eslint نظيفة
- [x] حرّاس أمنية مركّزة: 123 اختبارًا (SSRF · 2027 security · idempotency · maker-checker · Redis حقيقي · rate-limit · MFA)
- [x] أداة قياس التوقيع: 18 اختبارًا (كشف PGP/SSH · mergetag ليس توقيعًا · سياسة الخروج) — ترفع العدّاد من 2680 إلى 2698
- [x] Playwright — **نُفِّذ ونجح في CI** على `650ea55` (PR #317 · تشغيل `51938851404` · 1m19s · desktop+mobile)
- [~] 429/5xx fallback: مُثبت لـ400/404/429/≥500 على **ثلاثة** مزوّدين (openai · gemini · openrouter) — Groq غير موجود ⇒ U8

### UNVERIFIED — بالأسباب (لا تُخفى في حاشية)
U1 تنبيهات CodeQL (403 · security_events) · U2 Secret Scanning (403) · U3 حماية الفرع (403)
~~U4 Playwright/E2E~~ **مُغلق بـCI** · ~~U5a Delta حمولة الطلب~~ **مقيس في ملحق ب-2** · U5b p95 المزوّد (بلا مفاتيح)
U6 تطابق الهجرات (بلا وصول حي؛ حزمة عمرها 20 يومًا) · U7 Kill Switch لمحرّك السياق (الميزة غير موجودة)
U8 Groq (غير منفَّذ) · U9 توقيع شامل (مفتاح غير موثّق على الحساب)

## 6. Final Release Decision
- [ ] APPROVE (Shadow/Internal Test Only)
- [x] HOLD / BLOCK — سببه الآن ثلاثة بنود فقط: P0-1 (تنبيهات الأمان غير مقروءة) · P0-2 (توقيع الالتزامات) · P0-3 (هجرات الإنتاج) + الملحق أ (نطاق غير مبني). E2E لم يبقَ سببًا.
```

### ملحق أ — مؤجّل إلى PR الترقية (لا يُدّعى هنا، ولا يُوقَّع عليه)

| # | العنصر الغائب عن `14527b7` | شرط إثباته عند تنفيذه |
|---|---|---|
| أ1 | `ff_context_engine_v2` | ملف تعريف علم + افتراضي `false` + اختبار «العلم مغلق ⇒ السلوك القديم حرفيًا» |
| أ2 | `ff_mcp_guard_v1` | نفس النمط + اختبار يثبت أن الحارس لا يعمل عند الإغلاق |
| أ3 | `ff_slm_router_v1` | نفس النمط + قياس Delta مثبت قبل/بعد |
| أ4 | `celasay_context_audit` | هجرة + RLS + اختبار عزل بين مستخدمين |
| أ5 | `celasay_mcp_execution_log` | هجرة + RLS + منع تسجيل الأسرار (اختبار يفشل عند تسريب سر) |
| أ6 | `insufficient_context` | اختبار: سياق غير موثّق ⇒ الحالة صريحة، لا استشهاد مُختلق |
| أ7 | `humanApproved` لأدوات الكتابة | اختبار: write بلا موافقة ⇒ رفض fail-closed |
| أ8 | `estimateTokens` لكل طبقة | اختبار: تجاوز سقف طبقة ⇒ اقتطاعها وحدها، والطبقة الثابتة لا تُقتطع |
| أ9 | مزوّد `Groq` | تنفيذ + اختبار 429/5xx رابع عبره، أو حذفه من القائمة الرباعية |

### ما الذي يجعل هذه القائمة صادقة ولا تُقرأ كتجميل؟

1. **لا عمود PASS لعنصر غائب:** الغائب انتقل إلى ملحق أ، والعناصر الغائبة لم تُعدّ ضمن المقام أصلًا.
2. **كل ✅ يحيل إلى رقم دليل** في §2 أو إلى `ملف:سطر`؛ ومن يريد الطعن يطعن في السطر لا في النبرة.
3. **الفشل مذكور بأرقامه:** `work=3 (signed=0)`، `403` بترويسة الصلاحية، `6/7` جولات خضراء واحدة منها انحراف حقيقي أُصلح — كلها مكتوبة، لا مُخفاة.
4. **القرار لا يُشتق من العدد:** `BLOCK` رغم 8 ✅، لأن البنود الحرجة (P0) هي التي تحكم.

### ملحق ب — P1-A/P1-B: باني السياق وتوصيله (علم مطفأ افتراضيًا)

هذا الملحق **لا يعدّل §9** ولا يرقّي أي بند فيه: §9 مثبّت على `14527b7`. ما هنا وصفُ عملٍ لاحق على فرع مستقل، ويُقرأ مع الفجوات المعلنة نفسها.

**الهوية والمكان**

| العنصر | القيمة |
|---|---|
| العلم | `FF_CONTEXT_ENGINE_V2` (مقابل `ff_context_engine_v2` في نص القائمة — التسمية في الكود بحروف كبيرة حسب عُرف `process.env`) |
| الافتراضي | **OFF**: `1`/`true`/`on`/`yes` وحدها تُفعّله؛ أي غياب أو قيمة أخرى ⇒ المسار القديم |
| الملف | `src/lib/contextBuilder.ts` (تخطيط `src/lib` مسطّح في هذا المستودع؛ لا `lib/ai/`) |
| الاختبارات | `tests/contextBuilder.test.ts` — 30 اختبارًا |
| النوع | دالة خالصة: بلا شبكة، بلا قاعدة بيانات، بلا مزوّد، بلا `process.env` إلا عبر معامل يُمرَّر |
| مسار الإنتاج | **غير موصول**: لا يستدعيها `/api/agent` ولا أي مسار؛ أثرها في الإنتاج = صفر حتى التوصيل والتفعيل |

**ما أُثبت بالاختبار (لا بالوصف)**

| # | الشرط | الإثبات |
|---|---|---|
| 1 | العلم مغلق ⇒ سلوك قديم حرفيًا | `mode='legacy'` والنص = الطبقات بترتيبها مفصولة بـ`\n\n` بلا اقتطاع ولا إسقاط ولا إعادة ترتيب — حتى مع ميزانية أصغر من المحتوى |
| 2 | الطبقتان الثابتتان لا تُقتطعان تحت أي ميزانية | `system_contract` و`policy_guardrails` تامّتان عند ميزانية 0 وعند تجاوز، مع ملاحظة `frozen-over-budget` بدل الاقتطاع |
| 3 | تقدير رموز حتمي | عدّ نقاط الترميز (`Array.from`) ÷ 4 بتقريب لأعلى؛ لا وقت ولا عشوائية ولا مكتبة — نفس المدخل ⇒ نفس المخرج |
| 4 | اقتطاع حسب الأولوية | `conversation_window` أولًا (يُحفظ ذيله = الأحدث)، ثم `rag_citations`، ثم `mcp_tool_schemas` (يُحفظ رأسها)؛ نافذة الإبقاء مُعلنة في `TRUNCATION_KEEP` وتُختبر بالأطراف لا بالمحاذاة |
| 5 | لا اقتطاع في منتصف محرف | القطع عند حدّ كلمة عربي/فاصل، وعدّ نقاط الترميز لا وحدات UTF-16 (لا يشطر إيموجي) |
| 6 | الميزانية غير الصالحة | `invalid-budget-treated-as-zero` صراحةً بدل NaN صامت |
| 7 | طبقة مجهولة | `unknown-layer-treated-as-variable:<id>` — تُعامَل متغيّرة ولا تُمنح حصانة الطبقة الثابتة |

**ما لم يفعله هذا العمل (يُقال قبل أن يُسأل)**

- **لم يُوصَّل بمسار الوكيل في P1-A** (وُصل في P1-B أدناه): لا تغيير في `agentEngine.ts` ولا في `/api/agent` وقتها ⇒ لم يكن هناك Delta في Tokens/Request ولا في p95؛ `U5` بقي `UNVERIFIED`.
- **لا جدول تدقيق**: `celasay_context_audit` (أ4) غير موجود؛ لا هجرة في هذا العمل (صفر SQL).
- **لا `insufficient_context`** (أ6)؛ الباني لا يعرف «لا سياق» — يعرف الحجم فقط.
- **لا RAG**: لا استرجاع ولا ترتيب استشهادات؛ الطبقة تُمرَّر جاهزة إن وُجدت.
- أ1 و أ8 إذن **مُنجَزان على مستوى الوحدة فقط**، ويبقيان مفتوحين بمعنى «موصول + مقيس».

**حارس التهيئة**: للمتغيّر صفٌّ في `docs/ENV-MATRIX.md`، ومُدرَج في `tools/env_matrix_allowlist.json` لأنه يُقرأ عبر ثابت مُصدَّر لا حرفيًا — المخرج: `مطابق — 61/61 متغيّرًا مقروءًا، 70 اسمًا موثّقًا، 15 موضع وصول غير مباشر`.

**أرقام الشجرة بعد التغيير (مقيسة، لا مقتبسة)**

| القياس | قبل | بعد |
|---|---|---|
| ملفات Vitest | 245 | 246 |
| اختبارات منفَّذة | 3507 | **3537** — كلها ناجحة (`Test Files 246 passed` · `Tests 3537 passed`) |
| تصريحات معلنة (عدّ `readinessScore.mjs` بلا حلقات) | 2698 | 2723 |
| التغطية (stmts/branch/funcs/lines) | 85.47 / 74.55 / 83.28 / 87.94 | 85.56 / 74.61 / 83.41 / 88.01 |
| Python | 544 OK (skipped=1) | 544 OK (skipped=1) |
| node:test | 101 نجاح / 1 تخطٍّ | 101 نجاح / 1 تخطٍّ |
| `tsc --noEmit` / `eslint .` / `next build` | نظيفة | نظيفة |
| `precommit -- --check` | current | current |
| `env_matrix_audit` | 69 اسمًا · 14 وصولًا غير مباشر | 70 اسمًا · 15 وصولًا غير مباشر |

**فخّان وقعا هنا ويُسجَّلان لا يُخفَيان**

1. **اختبار الاقتطاع كان معكوس الدلالة**: كُتب على `TRUNCATION_EDGE` («الطرف المحذوف») بينما الكود يحفظه؛ صُحِّح الاسم إلى `TRUNCATION_KEEP`، وأُعيدت كتابة الاختبار **بخاصية الأطراف** (`original.endsWith(kept)` للنافذة، `original.startsWith(kept)` للاستشهادات) بدل محاذاة السلسلة الحرفية التي كانت تُسقط الاختبار بتغيّر طول المدخل. الدرس: اختبار اتجاه الاقتطاع يجب أن يُصاغ بوصف «ما بقي»، لا «ما حُذف».
2. **تقرير eval الاسترجاع**: إضافة ملفَّين جديدين ثم `git add` غيّر حصيلة المتن من 894 إلى 896، فسقط `tests/retrievalEval.test.ts` **و**`tests/gateCoverage.test.ts` معًا (الثاني لأن `precommit --check` صار غير نظيف). الحل: `npm run precommit` **بعد** الإضافة إلى الفهرس، لا قبله — وهو نفس السبب الموثَّق في تعليق `tools/precommit.mjs`.

**CI على `740d645`** (تشغيل `51943290015`، PR #317): `verify (24)` 5m01s · `verify (26)` 4m21s · `e2e` 1m16s · `Live PostgreSQL isolation gate` 24s · `Architecture evidence attestation` 9s · `analyze` 59s · `CodeQL` نجح · `Vercel Deployments` pass 0s · `Supabase Preview` skipping. **الكل أخضر**، والتوقيع ما زال `Signed: NO` (P0-2 لم يُغلق).

### ملحق ب-2 — P1-B: توصيل الباني بالمسار + قياس Delta (U5)

**ما تغيّر في الشجرة**

| الملف | التغيير |
|---|---|
| `src/lib/agentEngine.ts` | تقسيم الموجّه النظامي إلى أربع طبقات مُصدَّرة (`buildLoopSystemLayers`) واختيار مسار واحد (`buildAgentSystemPrompt`) + حساب ميزانية معلن (`resolveSystemPromptBudgetTokens`) |
| `src/lib/contextBuilder.ts` | خياران فقط: `separator` (فاصل الطبقات) و`preserveOrder` (الأولوية تحكم الاقتطاع لا الإرسال) — لا تغيير في أي سلوك افتراضي |
| `tests/contextEngineV2.test.ts` | 15 اختبارًا: الإغلاق، التطابق البايتي، الضغط، الفشل المغلق، صيغة الميزانية، الحتمية |
| `tests/contextDelta.test.ts` + `docs/evidence/context-delta.json` | 5 اختبارات تُنتج ملف أدلة حتميًا (توكنات/طلب) وتطبع p50/p95 |
| `tools/precommit.mjs` | تسجيل مولّد تقرير Delta قبل تقرير الاسترجاع |

**أين تم التوصيل بالضبط**

`runAgentLoop` (وهو ما يناديه `POST /api/agent`) صار يبني رسالة النظام من نقطة واحدة:
`messages[0]` عند التهيئة و`refreshSystemInstruction` عند تحميل مخطط أداة جديد — كلتاهما عبر `buildAgentSystemPrompt`. الميزانية تُحسب مرة واحدة لكل دورة من سقف سياق الطراز المُختار:
`budget = safeContextLimitTokens(model) − 2048 (احتياطي الرد) − tokens(الطلب)`، والسقف الاحتياطي 128000 حين لا يُعلن الطراز سعته.

**البرهان: الإغلاق لا يغيّر بايتًا**

| الحالة | ما قيس | النتيجة |
|---|---|---|
| العلم مغلق | الموجّه النظامي **كما وصل المزوّد فعلًا** (جسم `fetch`) مقابل `buildLoopSystemInstruction` | مطابق حرفيًا |
| العلم مغلق | هل بُني كائن طبقات أو قياس؟ | لا: `mode='legacy'`، `tokens=null`، `notes=[]` — الإغلاق يعود إلى الدالة القديمة نفسها |
| العلم مفتوح بسعة كافية (10⁶ توكن) | نفس المقارنة | مطابق حرفيًا أيضًا ⇒ التفعيل لا يغيّر شيئًا قبل أن تضيق الميزانية |
| تقسيم الطبقات نفسه | مقارنة مع تنفيذ HEAD قبل التقسيم على 24 توليفة (لغتان × مجموعتا أدوات × ثلاث حالات تحميل × عقدان) | صفر فرق بايت |
| العلم مفتوح تحت ضغط | الطبقتان الثابتتان | تامّتان: الموجّه يبدأ بـ`system_contract` وينتهي بـ`policy_guardrails`، والمقتطع هو كتالوج الأدوات وحده |
| العلم مفتوح مع سقف لا يكفي للكتالوج | الفشل المغلق | يعود المسار القديم وتُعلَن `fallback-crippled-context` — لا يُرسَل عقد مشوّه |

**قياس U5 (الملف: `docs/evidence/context-delta.json`)**

المنهج: 12 طلبًا (عربي/إنجليزي، قصير/طويل) × تقدير حتمي (codepoints ÷ 4) لما يُرسَل فعلًا إلى المزوّد.

| السيناريو | Tokens/Request (متوسط) | الدلتا |
|---|---|---|
| قبل (legacy) | 1239.5 (أقصى 1246) | خط الأساس |
| بعد — سعة كافية | 1239.5 | **0.00%** (لا انحدار) |
| بعد — سقف ضغط مُعلَن (الثابت + عقد النية + 30) | 1100.83 (أقصى 1108) | **−11.19%** |

زمن **بناء** الموجّه (n=300، ميكروثانية/نداء، يُطبع ولا يُخزَّن لأنه غير حتمي):

| المسار | p50 | p95 |
|---|---|---|
| legacy | 3.63µs | 6.00µs |
| v2 | 41.32µs | 78.97µs |

أي أن كلفة التفعيل المحلية ≈ **+73µs في p95** — أصغر من زمن أي نداء مزوّد بثلاثة إلى أربعة أرقام عشرية من حيث النسبة، لكنها **ليست صفرًا** ولا تُقدَّم على أنها كذلك.

**حدود هذا القياس (ما لا يقوله)** — مهم قبل قراءة الجدول:

- **لا يقيس زمن المزوّد** (لا مفاتيح، ولا نداء شبكة من هذه البيئة) ⇒ p95 الحقيقي للمستخدم `U5b` **يبقى `UNVERIFIED`**.
- لا يقيس `usage` المُعاد من المزوّد؛ الرقم تقدير حتمي لحجم الحمولة، وقد يختلف عن فاتورة المزوّد.
- سقف الضغط **سقف أدلة مُعلَن** لا سقف طراز حقيقي؛ ما يثبته أن الاقتطاع يقع على الكتالوج وحده وأن الفرق قابل للقياس.
- لذلك `U5` يُغلق **جزئيًا**: `U5a` (حمولة الطلب + كلفة البناء المحلية) **مقيس وموثَّق بملف**، و`U5b` (p95 عبر مزوّد حقيقي) **UNVERIFIED بسببه** — ولا يُرقّى حكم `HOLD / BLOCK` بسبب هذا القياس.

**سطح الخطر (military engineering)**: التفعيل يضيف قرارًا واحدًا في مسار ساخن (بناء الموجّه)، والفشل مغلق في الحالة الوحيدة التي تفسد العقد (كتالوج مُسقَط). التراجع = إزالة متغيّر بيئة واحد، بلا هجرة وبلا نشر.

**حدود الأمان (military engineering)**: سطح الهجوم المُضاف = صفر (دالة خالصة بلا I/O)؛ نصف قطر الانفجار عند خطأ = صفر ما دام العلم OFF وغير موصول؛ التراجع = لا شيء (لا نشر، لا هجرة، لا مفتاح).

## 10. خلاصة في ثلاثة أسطر

1. **الشجرة سليمة ومقيسة**: 3507 اختبار Vitest (بعد إضافة أداة القياس) + 544 Python + 102 node:test + بناء ناجح، وسقوف سياق وأمن (SSRF/IP-pinning، fail-closed ×3، Maker–Checker، RLS deny-by-default) في مستوى نادر.
2. **القائمة صارت as-built**: §9 لم يبقَ فيه بند يدّعي مكوّنًا غائبًا؛ الغائب (9 عناصر) في «ملحق أ» مع شرط إثبات كل واحد، والفجوات الحرجة موثّقة بحروفها (`403` + `security_events` · `work=3 signed=0` · `16/24` هجرة).
3. **القرار: `HOLD / BLOCK`** — البنود الحرجة P0 (صلاحية تنبيهات الأمان · توقيع الالتزامات · حسم الهجرات) لم تُغلق، وإغلاق **إثبات** الفجوة ليس إغلاقًا للفجوة.
