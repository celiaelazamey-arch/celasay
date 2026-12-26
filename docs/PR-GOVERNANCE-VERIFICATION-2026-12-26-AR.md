# تحقّق حوكمة الـPR وقائمة الإصدار — celasay (معيار 2027)

**تاريخ القياس:** 2026-12-26 (UTC) · **الفرع المقيس:** `arena/734b9549-celasay` · **SHA الأساس:** `14527b76ebebc99573ca58a13ca81a684213fdaf` (`main`، دمج PR #316) · **حالة الفرع:** بلا تغييرات وظيفية — هذا الملف وحده هو التغيير.

**بيئة القياس:** Ubuntu sandbox · Node `v22.22.3` (الحزمة تطلب `^24 || >=26` — تحذير `EBADENGINE` غير مُسقِط) · npm `10.9.8` · Python `3.11.2` · بلا مفاتيح مزوّدين · بلا وصول لـ Supabase الإنتاج · بلا `cdn.playwright.dev`.

> **قاعدة هذا التقرير:** لا بند يُختم بـ`PASS` لأن نيّته مكتوبة في الكود أو في مستند. كل سطر إمّا يقود إلى **أمر نُفِّذ ومخرجُه هنا**، أو **ملف:سطر**، أو يُكتب `UNVERIFIED` مع سبب الحجب صريحًا. وهذه القاعدة نفسها هي ما تفرضه مستودعات هذا الريبو (`verify_real.py`، `theories_gate.py`، `changelogCheck.mjs`).

---

## 0. الحكم المختصر

| الحكم | العدد | المعنى |
|---|---|---|
| ✅ مُثبت بالدليل | 8 | يوجد تنفيذ + اختبار/أمر ناجح في هذه الجلسة |
| 🟡 جزئي / مكافئ باسم آخر | 7 | الميكانيزم موجود لكن الصياغة المطلوبة (اسم العلم/الجدول/العقد) غير مطابقة |
| ❌ غائب عن الشجرة | 6 | `grep` = صفر نتيجة؛ لا يمكن اختباره فضلًا عن إثباته |
| ⛔ محجوب بالبيئة | 4 | لا بيئة/مفتاح/شبكة؛ مسجّل في §6 بسببٍ صريح |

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
| 4 | Vitest (كامل) | `npm test` | ✅ **244 ملفًا / 3489 اختبارًا** (209s) |
| 5 | Vitest (إعادة) | `npm test` | ✅ 244/244 · 3489/3489 |
| 6 | Vitest (الجولة الثالثة، داخل التغطية) | `npm run test:coverage` | ⚠️ **1 اختبار ساقط من 3489** — لم يتكرر في الجولتين التاليتين (تفاصيل §7.6) |
| 7 | التغطية | `npm run test:coverage` (إعادة) | ✅ `All files: 85.47% stmts · 74.55% branch · 83.28% funcs · 87.94% lines` |
| 8 | Python | `python3 -m unittest discover -s tests -p 'test_*.py'` | ✅ `Ran 544 tests … OK (skipped=1)` |
| 9 | node:test | `node tools/nodeTestSuite.mjs` | ✅ 9 ملفات · 102 اختبار · 101 نجح · 1 تخطٍّ · 0 فشل |
| 10 | البناء | `npm run build` | ✅ Next 16 (Turbopack)، 42 مسار API في الخريطة |
| 11 | حرّاس مركّزة | `vitest run` على 7 ملفات أمنية | ✅ **123 اختبارًا** (`pinnedFetch`، `security2027`، `claimIdempotency`، `makerChecker`، `realRedisFlag`، `rateLimit`، `mfaFlag`) |
| 12 | بوابات المستودع | `hikmah --check` · `env_matrix_audit` · `theories_gate` · `capabilityTable` · `changelogCheck` | ✅ 60.5% hikmah · 61/61 متغيّرًا · 31/31 مبدأً · 18 صفًا · 270 مدخلًا |
| 13 | تحقق حقيقي (ساكن) | `python3 tools/verify_real.py --static-only --no-write` | ✅ `ok: true` · 42 مسارًا · `missing_auth: []` · `missing_rate_limit: []` · `dangerous_patterns: 0` · `hardcoded_secrets: []` · `unpinned workflows: []` |
| 14 | تشغيلات GitHub | `gh run list` | ✅ CI + CodeQL + Deploy + Post-deploy = `success` على `main` عند `2026-12-26T10:01Z` |
| 15 | تنبيهات CodeQL | `gh api …/code-scanning/alerts` | ⛔ `403 Resource not accessible by integration` |
| 16 | تنبيهات الأسرار | `gh api …/secret-scanning/alerts` | ⛔ `403` |
| 17 | حماية الفرع | `gh api …/branches/main/protection` | ⛔ `403` |
| 18 | Playwright | `npx playwright install chromium` | ⛔ `ECONNRESET cdn.playwright.dev` — لا متصفح، لا E2E |
| 19 | بوابات الانحراف بعد إضافة هذا التقرير | `node tools/precommit.mjs` ثم `--check` · `nation_builder --check` · `capabilities:check` · `theories_gate` · `env_matrix` · `hikmah --check` | ✅ كلها خضراء بعد إعادة التوليد (`STATE-DOSSIER`, `nation-map.svg`, `nexusMap.json`, `autonomy-panel`, `retrieval-eval`)، و`README` انتقل من 137 إلى 138 مستندًا |
| 20 | Vitest بعد إضافة التقرير (الجولة الخامسة) | `npm test` + `node tools/nodeTestSuite.mjs` | ✅ 244/244 · 3489/3489 · node:test 101/102 (1 تخطٍّ) |

> **قيمة السطرين 19-20:** الريبو يمنع مستندًا «غير مسجَّل» — إضافة هذا التقرير أسقطت `nation_builder --check` و`nexus check` فورًا، وأُعيد توليد المشتقات حتى عادت خضراء، ثم أُعيد تشغيل الحزمة كاملة. هذا يعني أن كل رقم أعلاه صالح **للشجرة التي تحتوي هذا الملف**، لا لشجرة قبله.


---

## 3. البند ببند

### §1 — التوافق الخلفي وبوابة عدم الكسر

| البند | الحكم | الدليل | الفجوة |
|---|---|---|---|
| 1.1 لا تعديل مباشر على `main` أو متغيرات الإنتاج قبل المعاينة | ⛔ **غير مُتحقق** | تاريخ `main` يتقدّم بدمج PRs فقط (`14527b7`, `4ab5ef6`, `ce92b33` …)؛ لكن `gh api …/protection` = `403` | لا يمكن قراءة قاعدة الحماية. **والأخطر:** `vercel.json` يعطّل نشر Git لكل الفروع غير `main` (`deploymentEnabled.main: true` والبقية `false`، و`ignoreCommand` يتخطى غير `main`) ⇒ «معاينة Vercel قبل main» **غير ممكنة كسياسة راهنة**؛ `celasay.vercel.app` هو الإنتاج لا المعاينة |
| 1.2 لا كسر لمسار/Auth/`Elo` | ✅ | `verify_real`: 42/42 مسارًا مسجّلًا مصادقته وبوابة معدّله (`missing_auth: []`, `missing_rate_limit: []`)؛ 3489 اختبارًا تشمل `authRoutesCoverage`, `authGateBehaviour`, `apiAccessMatrix`, `liveLeaderboard`; بناء ناجح | E2E غير منفَّذ (§5.2) — «لم ينكسر» مُثبت على مستوى الوحدة والتكامل لا على مستوى المتصفح |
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
| 5.1 Vitest (أساس + حرّاس: اقتطاع، SSRF، `insufficient_context`، Idempotency) | 🟡 | ✅ الأساس: 3489/3489 في جولتين كاملتين. ✅ SSRF: `pinnedFetch.test.ts` + `security2027.test.ts:68-138`. ✅ الاقتطاع/الحدود: `agentGuardrails.test.ts:232,317,383`. ✅ Idempotency: `claimIdempotency.test.ts` | ❌ حارس `insufficient_context` غير موجود (لأن الحالة غير موجودة). ⚠️ جولة ثالثة سقط فيها اختبار واحد لم يتكرر (§7.6) |
| 5.2 Playwright (المسارات الأساسية + عدم كسر `Elo`/Auth) | ⛔ | 4 ملفات قائمة: `e2e/{account-isolation,auth-gate-flicker,onboarding,security-and-gate}.spec.ts`; CI يشغّلها على PRs | `npx playwright install chromium` فشل: `ECONNRESET cdn.playwright.dev`. **لم تُنفَّذ ولا اختبار واحد** |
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
7. **بوابات مستودع حقيقية** لا زخرفة: 3489 اختبارًا، 544 Python، 102 node:test، وبناء ناجح — كلها في الجلسة نفسها.

---

## 6. مخرجات غير مُتحقَّقة (UNVERIFIED) — الأسباب صريحة

| # | ما لم يُتحقق | السبب الدقيق | كيف يُغلق |
|---|---|---|---|
| U1 | تنبيهات CodeQL = 0 (بلا حرجة) | `gh api repos/.../code-scanning/alerts` ⇒ `403 Resource not accessible by integration` (صلاحية التوكن) | قراءة الصفحة `Security → Code scanning` بصلاحية `security_events`، أو تمرير `GITHUB_TOKEN` بـ`security-events: read` |
| U2 | Secret scanning على مستوى GitHub | `403` لنفس السبب | تمكين GitHub Secret Scanning + قراءة `/secret-scanning/alerts` |
| U3 | حماية فرع `main` (منع الدفع المباشر، الفحوص المطلوبة) | `403` | `Settings → Branches` أو توكن بصلاحية `administration` |
| U4 | Playwright / E2E (مسارات المستخدم + Auth + `Elo`) | `cdn.playwright.dev` محجوب في هذه البيئة (`ECONNRESET`) ⇒ لا Chromium | تشغيل `npm run test:e2e` في CI (موجود: وظيفة `e2e`) أو بيئة بها CDN |
| U5 | Delta حقيقي: Tokens/Request وLatency p95 قبل/بعد | لا مفاتيح مزوّدين ولا وصول إنتاج من هذه البيئة | قياس في Preview/Production بمفاتيح، مع خط أساس مثبّت على `14527b7` |
| U6 | تطابق مخطط الإنتاج (24 هجرة) | المصدر الوحيد المتاح حزمة أدلة 2026-12-06 (`live 16/24`)، ولا وصول لـ`fjvwinhmqrgpegcpkwwb` | `supabase/checks/PROD-READONLY-AUDIT.sql` على الإنتاج، ثم تحديث الحزمة |
| U7 | Kill Switch لمحرّك السياق/MCP/SLM | الكائن غير موجود (لا يمكن اختبار مفتاح لميزة لم تُكتب) | يُثبت بعد تنفيذ الميزة، بنفس نمط `realRedisFlag.test.ts` |
| U8 | `groq` كمسار failover | المزوّد غير مُنفَّذ في `src/` | تنفيذ المزوّد + اختبار 429/5xx رابع، أو حذف Groq من القائمة |
| U9 | التزامات موقّعة بالكامل | التزامات الفرع بلا `gpgsig` (عيّنة: `29744ac`, `84aab28`) | تفعيل `commit.gpgsign`/توقيع الويب، أو إلزام التوقيع في الحماية (U3) |

---

## 7. ملاحظات حوكمة إضافية كشفها الفحص (لم تُطلب، لكنها تُسقط ادعاءات)

**7.1 «معاينة قبل main» غير ممكنة كما هي مكتوبة.**
`vercel.json`: `deploymentEnabled` = `main: true` و`arena/**`, `feat/**`, `fix/**` … = `false`، و`ignoreCommand` يخرج 0 (تخطٍّ) لأي فرع غير `main`. فأي بند يقول «جرّب على Vercel Preview ثم ادمج» يصف بيئة غير موجودة في الإعداد الحالي. الحل: تشغيل Preview لفرع واحد محدّد (`deploymentEnabled` لذلك النمط) أو اعتماد CI + `post-deploy-verify` بديلًا معلنًا.

**7.2 `changelog:check` أخضر بينما السجل متأخر 20 PR.**
مخرج البوابة: `changelog: 270 entries, newest PR #296, structure OK` — و`main` على PR #316. البوابة (كما توثّق نفسها) **بنيوية بلا شبكة**، ومقارنة GitHub اختيارية (`--network`) ولا تُسقط افتراضيًا. أي «CI يمنع الدمج الصامت» هنا أضعف من عنوانه.

**7.3 CodeQL يستثني ملف العبور من `js/request-forgery`.**
`.github/codeql/codeql-config.yml` يستثني `src/lib/llmTransport.ts` مع مبرر مكتوب (الحاجز وقت تشغيل لا يعرفه الاستعلام). المبرر مقبول، لكن العبارة الصحيحة هي «CodeQL نظيف على بقية الشجرة» لا «CodeQL نظيف».

**7.4 توقيع الالتزامات غير شامل.** دمجات GitHub موقّعة (`verified: true`)، والتزامات العمل غير موقّعة. القائمة تطلب الكل ⇒ `NO` في سطر `Signed:`.

**7.5 تعارض بيانات الهجرات.** `verify_real` (من حزمة 12-06) يقول 8 هجرات معلّقة؛ `CHANGELOG` (#315, 2026-12-26) يقول 22/24/25 مطبَّقة. أحدهما قديم؛ لا حسم بلا قراءة حية.

**7.6 هشاشة قياس واحدة (تُعلن لا تُخفى).** من خمس جولات كاملة للحزمة (3489 اختبارًا لكل جولة): **أربع خضراء تمامًا، وواحدة سقط فيها اختبار واحد** (`test:coverage`، 3488/3489) — والجولتان التاليتان خضراوان. لم يُحفظ اسم الاختبار الساقط في تلك الجولة (المخرج كان مُرشَّحًا في الأنبوب). عمليًا: البوابة **ليست 5/5**؛ أي ادعاء «صفر فشل دائمًا» غير مُثبت. المطلوب: `--reporter=junit` محفوظ لكل جولة، ثم مطاردة التذبذب.

**7.7 الإعداد لا يطابق بيئة CI.** الحزمة تطلب Node `^24 || >=26` وCI يشغّل 24/26، بينما هذه الجلسة على 22.22.3 (`EBADENGINE`). كل النتائج أعلاه صحيحة **لهذه البيئة**؛ «مطابقة CI» تبقى غير مُتحقَّقة رسميًا.

---

## 8. الحد الأدنى للانتقال من `BLOCK` إلى `APPROVE (Shadow/Internal)`

مرتّب بترتيب الإسقاط، وكل بند بمعيار إثباته لا برأيه:

| P | المطلوب | معيار الإثبات (يُرفق بالـPR) |
|---|---|---|
| P0-1 | توقيع كل الالتزامات + إلزام التوقيع في حماية `main` | `git log --format='%H %G?'` = كل الصفوف `G`/`U` موثّق؛ ولقطة شاشة/`gh api` لقاعدة الحماية بعد منح الصلاحية (U3) |
| P0-2 | قراءة تنبيهات CodeQL/الأسرار وإرفاق العدّ | `code-scanning/alerts?state=open` = 0 حرجة (أو قائمة مُبرَّرة) + `secret-scanning/alerts?state=open` = 0 (U1, U2) |
| P0-3 | تشغيل E2E فعليًا في CI على هذا الـSHA | رابط تشغيل `e2e` أخضر على PR (U4) |
| P0-4 | حسم تطابق الهجرات مع الإنتاج | مخرج `PROD-READONLY-AUDIT.sql` بتاريخ اليوم (U6) |
| P1-1 | تنفيذ الأعلام الثلاثة **بأسمائها** أو تعديل القائمة لتسمية المكافئ | `grep` لكل علم = ملف تعريف + قراءة افتراضية `false` + اختبار «العلم مغلق ⇒ السلوك القديم حرفيًا» |
| P1-2 | طبقات السياق بأسماء وسقوف توكنات + `estimateTokens` حتمي | اختبار يثبت: تجاوز سقف طبقة ⇒ اقتطاعها وحدها، و`system_contract` لا يُقتطع أبدًا |
| P1-3 | `insufficient_context` كحالة إرجاع صريحة | اختبار: سياق غير موثّق ⇒ `insufficient_context` لا استشهاد مُختلق |
| P1-4 | Kill Switch لمحرّك السياق فوق Upstash | نفس نمط `realRedisFlag.test.ts` (مخزن HTTP حقيقي، TTL، fail-closed) |
| P1-5 | جدولا التدقيق بـRLS + سياسات `auth.uid()=user_id` **أو** تصحيح صياغة البند إلى نموذج deny-by-default القائم | هجرة + اختبار عزل بين مستخدمين |
| P1-6 | حذف `Groq` من §5.4 أو تنفيذه | اختبار failover رابع، أو قائمة معدّلة |
| P2-1 | قياس Delta حقيقي (Tokens/Request, p95) | تقرير قياس بتاريخه + خط أساس `14527b7` (U5) |
| P2-2 | `changelog:check --network` إلزامي في CI | فشل متعمّد مُثبت عند غياب مدخل PR |

---

## 9. القائمة معبّأة (جاهزة للإرفاق كما هي)

```markdown
# PR Governance & Release Checklist — celasay (2027 Standard)

Branch: arena/734b9549-celasay → main
Commit SHA: 14527b76ebebc99573ca58a13ca81a684213fdaf  (Signed: NO — الدمجات موقّعة، التزامات العمل لا)
Scope: توثيق/تحقق فقط — لا تغيير سلوك، لا هجرة، لا متغير بيئة
Target Environment: Vercel Preview (غير مُفعّل لهذا الفرع) | Supabase (fjvwinhmqrgpegcpkwwb — بلا وصول حي)

## 1. Backward Compatibility
- [~] بلا تعديل مباشر على main — تاريخ main يدمج PRs فقط؛ قاعدة الحماية غير مقروءة (403)
- [x] لم يُكسر مسار/Auth/Elo — 42/42 مسارًا مصادق (verify_real) · 3489 اختبارًا · build ناجح
- [x] لا DROP TABLE / TRUNCATE — 0/0 على 24 هجرة
- [ ] ff_context_engine_v2 / ff_mcp_guard_v1 / ff_slm_router_v1 — غير موجودة (0 تطابق)
- [~] Kill Switch عبر Upstash — موجود لـMFA والنشر ومُختبر ضد مخزن حقيقي؛ غير موجود لمحرّك السياق

## 2. Context & Cost
- [~] فصل الطبقات — سقوف حروف صريحة، بلا أسماء/حدود توكنات (agentEngine.ts:312-322)
- [ ] estimateTokens لكل طبقة — غير موجود (التقدير المتاح كلفة فقط: models.ts:607)
- [~] T0/T1/T2 — T0 وT1 وT2 موجودة كوحدات، بلا موجّه موحّد ولا علم
- [ ] Delta: Tokens/Request = UNVERIFIED · Latency p95 = UNVERIFIED (بلا مفاتيح)

## 3. RAG & Async
- [ ] insufficient_context — غير موجود؛ الأقرب وسوم استشارية لا تحجب
- [x] الفهرسة خارج مسار الحوار (قراءة فقط في الدردشة: driveIndex.ts:248)
- [ ] celasay_context_audit / celasay_mcp_execution_log — غير موجودين؛ RLS deny-by-default قائم على 12 هجرة، وauth.uid() غير مستخدم

## 4. MCP & Fail-Closed
- [x] SSRF allowlist — IP-pinning + redirect:error + حجب IPv6 المُحوَّل (123 اختبارًا)
- [~] read افتراضي مُثبت بالكود؛ humanApproved غير موجود (لا أدوات كتابة أصلًا)
- [x] Idempotency — UNIQUE(user_id, key) + طابور + حجوزات حصة
- [x] Fail-closed عند فقد Redis/التحقق — 3 نقاط مستقلة
- [ ] CodeQL/Secret alerts = UNVERIFIED (403) — تشغيل CodeQL نفسه success
- [ ] جميع الالتزامات موقّعة — NO

## 5. Proofs
- [x] Vitest 3489/3489 — 4 جولات خضراء من 5؛ ⚠️ جولة واحدة: 1 فشل غير متكرر
- [ ] Playwright — UNVERIFIED (cdn.playwright.dev محجوب)
- [x] Python 544 OK · node:test 101/102 (1 تخطٍّ) · بوابات المستودع خضراء
- [~] 429/5xx fallback — 3 مزوّدين مُثبتين (OpenAI/Gemini/OpenRouter)، Groq غير موجود

### UNVERIFIED (بأسبابها)
U1 تنبيهات CodeQL (403) · U2 Secret scanning (403) · U3 حماية الفرع (403) · U4 E2E (CDN محجوب)
U5 قياس Delta (بلا مفاتيح) · U6 تطابق الهجرات (بلا وصول حي؛ الحزمة عمرها 20 يومًا)
U7 Kill Switch لمحرّك السياق (الميزة غير موجودة) · U8 Groq (غير منفَّذ) · U9 توقيع شامل (غير مفعّل)

## 6. Final Release Decision
- [ ] APPROVE (Shadow/Internal)
- [x] HOLD / BLOCK — بنود حرجة في §1–§5 غير مُثبتة أو UNVERIFIED على مسار الإنتاج
      (السبب المختصر: نطاق §1.4/§2/§3.3 غير موجود؛ §4.5/§4.6 غير مُثبتين)
```

---

## 10. خلاصة في ثلاثة أسطر

1. **الشجرة نفسها سليمة ومقيسة**: 3489 اختبار Vitest + 544 Python + 102 node:test + بناء ناجح، وSSRF وfail-closed وidempotency في مستوى نادر.
2. **القائمة نفسها لا يمكن توقيعها**: نصف بنودها يصف مكوّنات غير موجودة على `14527b7`، واثنان من بنودها الحرجة محجوبان بصلاحيات الـAPI وتوقيع الالتزامات.
3. **القرار: `HOLD / BLOCK`** — لا لأنه «فشل»، بل لأن `APPROVE` هنا سيكون ادعاءً لا يقابله دليل، وهذا بالضبط ما تمنعه القائمة في §5 تحت عنوان «No Mocked Claims».
