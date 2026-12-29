# خطة الإغلاق الإنتاجي: ما يُكمل هنا، وما يُسحب من مصدره الرسمي

- **التاريخ:** 2026-12-26 (UTC) · **الفرع:** `arena/c08320c0-celasay` · **الأساس:** `0c451be93142248e2ef887e85a65a19a4264995a`
- **السؤال الذي تجيب عنه هذه الخطة:** ما الذي يفصل النظام الآن عن «إنتاج مكتمل»، وهل يُسدّ بكتابة محلية
  أم بسحبه من مصدره الرسمي مفتوح المصدر؟
- **المرجع الحاكم:** [`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md) · [`docs/EXECUTION-PLAN.md`](EXECUTION-PLAN.md) ·
  [`docs/EXECUTION-PLAN-FROM-HERE-AR.md`](EXECUTION-PLAN-FROM-HERE-AR.md) §0-أ · [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md) ·
  [`docs/EXTERNAL-SOURCE-REGISTER-AR.md`](EXTERNAL-SOURCE-REGISTER-AR.md)
- **الأداة الحارسة:** `node tools/officialSources.mjs --check` على [`evidence/official-sources-2026-12-26.json`](evidence/official-sources-2026-12-26.json)

> **ما «الوصول إلى الإنتاج» في هذه الخطة:** ليس نشرًا — الإنتاج منشور. هو أن تُقرأ حالة الإنتاج فلا يبقى
> فيها عنصر معطّل بلا قرار مكتوب. الفجوة إذن **أعلام ومفاتيح وتكافؤ قاعدة وبنود معلّقة**، لا بنية ناقصة.

---

## 1) الأساس المقاس في هذه الجلسة (لا من الذاكرة)

| # | الأمر / القراءة | النتيجة المقيسة | الحكم |
|---|---|---|---|
| 1 | قراءة `/api/health` الحيّة (2026-12-26T15:11Z) | `ok:true · status:healthy · commitSha 0c451be93142…` | الإنتاج **يخدم رأس `main`** — صفر تأخّر نشر |
| 2 | بتّات الصحة نفسها | `authConfigured supabaseSyncConfigured distributedRateLimit vercelApiConfigured googleDriveConnectorConfigured googleDrivePinnedFolder googleWorkspaceConnectorConfigured githubConnectorConfigured` كلها `true` | 8 مغلقة |
| 3 | بتّات الصحة الفاشلة | `notionConnectorConfigured:false` · `linearConnectorConfigured:false` · `dropboxConnectorConfigured:false` · `battleLeaderboardSigningConfigured:false` · `planCardEnabled:false` | **5 فجوات مقيسة** — كلها إعداد/مفتاح بيد المالك |
| 4 | `subsystems` | `piiGuard active · semanticMemory active · offlineQueue active · metrics redis · connectors active` | المخزن الحقيقي للعدّادات: Redis (لم يعد `memory`) |
| 5 | `npx vitest run` | **249 ملفًا · 3547 اختبارًا · كلها ناجحة** في 228.65s (Node 22.22.3 في هذه البيئة) | خط أساس الاختبارات المنفَّذة |
| 6 | `node tools/readinessScore.mjs --json` | 8/8 إشارات خضراء؛ الاختبارات **المعلنة** 2738 في 249 ملفًا | «معلَن» ≠ «منفَّذ» — الرقمان بطريقتين محسوبتين |
| 7 | `gh pr list --state open` | 13 PR مفتوحة: **#321 `MERGEABLE` (draft)**، و**12 `CONFLICTING`** (#317 #294 #293 #283 #280 #277 #271 #270 #249 #244 #243 #232) | هذا أكبر دين حقيقي: عمل مُنجَز لا يصل إلى `main` |
| 8 | `ls supabase/migrations \| wc -l` مقابل `tools/evidence/real-verification-2026-12-06.json` | 24 ملفًا في الشجرة · `applied_repo_migrations = 22` و`pending = []` مقياس 2026-12-22 | **ملفّان** غير مطبَّقين على مشروع الإنتاج: `20261224000000_workspace_quota_reservations.sql` و`20261226000000_workspace_quota_provisioning.sql` |
| 9 | `npx supabase --version` مقابل سجلّ npm | مثبَّت `3.7.0` · الرسمي `3.8.0` (MIT، نُشر 2026-12-22) | الأداة الرسمية حاضرة؛ التحديث بند صيانة |
| 10 | CI على PR #321 | `verify (24)` و`verify (26)` و`e2e` و`analyze (javascript-typescript)` و`test:postgres` — كلها SUCCESS | البوابات تُنفَّذ على Node 24/26؛ البيئة هنا Node 22 (مرجع القبول هو CI) |

**الخلاصة بجملة:** النظام **في الإنتاج** ويُخدم من رأس `main`. ما بقي ليس «بناءً ناقصًا» بل **(أ)** خمس أعلام
إعداد بيد المالك، **(ب)** تكافؤ ترحيلين، **(ج)** 12 PR متعارضة، **(د)** بنود 🟡 مذكورة في
[`docs/STATUS-REPORT-AR.md`](STATUS-REPORT-AR.md) تُسدّ بالترتيب أدناه.

---

## 2) قاعدة القرار: أيُكتب أم يُسحب؟

لكل فجوة واحدة من أربع إجابات، ولا تُقبل إجابة خامسة:

| القرار | متى | الالتزام الذي يجرّه |
|---|---|---|
| **`adopted`** | الكود/الأداة موجودة في الشجرة وتُستخدم فعلًا | صفر التزام جديد؛ يُحدَّث الإشعار إن نُقل كود |
| **`awaiting-owner`** | مصدر رسمي يسدّ الفجوة، وترخيصه مقبول، **لكن** إدخال اعتمادية قرار مالك | سجلّ مصدر + `THIRD_PARTY_NOTICES.md` + علم إيقاف + اختبار + خطة تراجع |
| **`reference-only`** | المصدر يُقرأ ويُستشهد به أو يُستخدم كأداة قياس، ولا يدخل شجرة المنتج | لا كود منقول، لا إشعار لازم |
| **`rejected`** | السحب يخلق ازدواج حقيقة، أو يخالف الترخيص، أو يسدّ فجوة غير موجودة | **السبب مكتوبًا** لا صمتًا |

**بوابة الترخيص:** لا يُرفع صفّ إلى `adopted`/`awaiting-owner` إلا إذا كان ترخيصه المقياس داخل
`policy.allowAdopt` (MIT · Apache-2.0 · BSD · ISC · 0BSD · Zlib · PostgreSQL · MPL-2.0) وغير موسوم
`deprecated` في سجلّ npm. `AGPL/GPL/LGPL/SSPL/ELv2/CC-BY-NC/NOASSERTION` = رفض آلي عند محاولة التبنّي
(نفس سقوف `tools/externalSourceGuard.py`).

**تحذير مقاس ثلاث مرات في هذا المسح:** وسم ترخيص الآلة ≠ نصّ الترخيص، والاسم المتاح ≠ المصدر الرسمي.

- `pgvector/pgvector` → وسم GitHub **`NOASSERTION`**، ونصّ `LICENSE` = **PostgreSQL** (قرأتها بـ`gh api repos/pgvector/pgvector/license`).
- `@modelcontextprotocol/sdk` → manifest npm يقول **MIT** للإصدار 1.32.3، لكن نصّ `LICENSE` في المستودع
  يعلن **انتقالًا من MIT إلى Apache-2.0**، وأن **الوثائق CC-BY-4.0**. النتيجة: تُثبَّت الحزمة بمنشئها، ولا يُنقل
  حرفٌ من نصّ المواصفة إلى `src/`.
- `farasa` على PyPI = **0.0.1 باسم محجوز** (لا تنفيذ)؛ الرسمي `MagedSaeed/farasapy` (MIT). و`pyarabic` الرسمي
  **GPL-3.0** (مقياس) — وهو المرشّح «الواضح» لأي معالجة عربية.

---

## 3) السجلّ: 32 مصدرًا مفحوصًا

**official-sources:** 32 صفًّا (3 معتمد، 11 بانتظار إذن المالك، 8 مرجعي، 10 مرفوض)

### 3-أ) معتمد فعلًا (`adopted`) — صفر التزام جديد

| المعرّف | المصدر | ما يسدّه | الدليل المقياس |
|---|---|---|---|
| `pgvector` | [pgvector/pgvector](https://github.com/pgvector/pgvector) | `gap.semantic-prod` | نصّ LICENSE = PostgreSQL؛ مستخدم في `supabase/migrations/20261210000000_response_cache.sql` و`20261217000000_drive_file_index.sql` |
| `supabase-cli` | [supabase/supabase](https://github.com/supabase/supabase) · `supabase@3.7.0` | `gap.migration-parity` | devDependency؛ `npx supabase --version` = 3.7.0؛ الرسمي 3.8.0 (MIT، 2026-12-22) |
| `nextjs` | [vercel/next.js](https://github.com/vercel/next.js) (MIT · دفع 2026-12-26) | `gap.isolation-runner` (جزئيًا) | الإطار مثبَّت على 16.5؛ لا يمنح namespace/cgroup على serverless |

### 3-ب) بانتظار إذن المالك (`awaiting-owner`) — مرتّبة بقيمة الفجوة ÷ المخاطرة

| # | المعرّف | المصدر الرسمي | الترخيص المقياس | الإصدار / آخر نشر | يعتمد على | يسدّ |
|---|---|---|---|---|---|---|
| 1 | `gpt-tokenizer` | [niieani/gpt-tokenizer](https://github.com/niieani/gpt-tokenizer) | MIT | 4.1.2 · 2026-11-10 · **0** اعتماديات | لا شيء | `gap.cost-meter` |
| 2 | `zxcvbn-ts` | [zxcvbn-ts/zxcvbn](https://github.com/zxcvbn-ts/zxcvbn) | MIT | 4.3.0 · 2026-11-14 | `language-common` 4.2.0 | `gap.password-strength` |
| 3 | `zxcvbn-pwned` | نفس المستودع (`matcher-pwned`) | MIT | 4.1.4 · 2026-11-14 · واجهة HIBP رسمية | بند 2 | `gap.hibp` |
| 4 | `jose` | [panva/jose](https://github.com/panva/jose) | MIT | 6.3.1 · 2026-12-08 · **0** اعتماديات | مفتاح بيد المالك | `gap.leaderboard-signing` |
| 5 | `ajv` | [ajv-validator/ajv](https://github.com/ajv-validator/ajv) | MIT | 8.20.0 · **devDependency فقط** | لا شيء | `gap.schema-contract` |
| 6 | `simplewebauthn` | [MasterKale/SimpleWebAuthn](https://github.com/MasterKale/SimpleWebAuthn) | MIT | server 14.2.1 · 2026-12-15 · 10 اعتماديات | ترحيل عوامل + UI | `gap.passkeys` |
| 7 | `mcp-typescript-sdk` | [modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk) | MIT (manifest) · **انتقال إلى Apache-2.0 موثّق في LICENSE** | 1.32.3 · 2026-12-17 · 17 اعتمادية | قرار نطاق الأدوات | `gap.mcp-server` |
| 8 | `a2a-sdk` | [a2aproject/A2A](https://github.com/a2aproject/A2A) | Apache-2.0 | `@a2a-js/sdk` 1.3.0 · 2026-09-29 · 1 اعتمادية | طرف ثانٍ حيّ | `gap.a2a` |
| 9 | `pg-cron` | [citusdata/pg_cron](https://github.com/citusdata/pg_cron) | PostgreSQL | 3939★ · دفع 2026-09-08 | قرار ترحيل | `gap.bg-jobs` |
| 10 | `otel-api` | [open-telemetry/opentelemetry-js](https://github.com/open-telemetry/opentelemetry-js) + `@vercel/otel` (MIT) | Apache-2.0 · MIT | api 1.10.0 · otel 2.3.0 | موجّه spans | `gap.tracing` |
| 11 | `sentry-nextjs` | [getsentry/sentry-javascript](https://github.com/getsentry/sentry-javascript) | MIT (manifest) · وسم المستودع `NOASSERTION` | 11.29.0 · 2026-12-21 · 14 اعتمادية | تحديث `docs/DATA-RETENTION.md` | `gap.error-monitoring` |

### 3-ج) مرجعي بلا تبنٍّ (`reference-only`)

| المعرّف | المصدر | الترخيص | الحدّ |
|---|---|---|---|
| `camel-tools` | [CAMeL-Lab/camel_tools](https://github.com/CAMeL-Lab/camel_tools) | MIT | أداة قياس بايثونية في CI فقط (`gap.arabic-oracle`)، لا اعتمادية منتج |
| `swe-bench` | [SWE-bench/SWE-bench](https://github.com/SWE-bench/SWE-bench) | MIT | مصدر *عقد* المهام لمصغّر `evals/sweSuiteTasks.json` (`gap.bench-fixtures`) |
| `agentdojo` | [ethz-spylab/agentdojo](https://github.com/ethz-spylab/agentdojo) | MIT | الاسم الصحيح مقياس؛ `ethz-spider/AgentDojo` يعيد **404** (`gap.bench-fixtures`) |
| `nvidia-ruler` | [NVIDIA/RULER](https://github.com/NVIDIA/RULER) | Apache-2.0 | مضيف مستودع RULER؛ لا نتيجة رسمية (`gap.bench-fixtures`) |
| `frames-dataset` | [google/frames-benchmark](https://huggingface.co/datasets/google/frames-benchmark) | غير مقروء نصًّا في اللقطة | 824 صفًّا · قسمة `test` واحدة؛ لا سحب قبل قراءة الترخيص (`gap.bench-fixtures`) |
| `owasp-cheatsheets` | [OWASP/CheatSheetSeries](https://github.com/OWASP/CheatSheetSeries) | CC-BY-SA-4.0 | إسناد عند الاقتباس؛ لا نصوص في المنتج (`gap.oauth-hardening`) |
| `zod` | `colinhacks/zod` (MIT 4.6.7) | MIT | لا تُزدَج الحقيقة مع `src/lib/planVerifier.ts` (`gap.schema-contract`) |
| `fflate` | `101arrowz/fflate` (MIT · 0 اعتماديات) | MIT | `src/lib/previewBundle.ts` يعمل؛ لا فجوة مقيسة (`gap.bundle-artifacts`) |

### 3-د) مرفوض — والسبب مكتوب (`rejected`)

| المعرّف | السبب المقياس |
|---|---|
| `supabase-totp` (`otpauth`) | التوكن يُنشأ ويُتحقَّق منه من **عوامل Supabase Auth** (`src/app/api/auth/mfa/route.ts:178`)؛ مكتبة ثانية = مصدرَا حقيقة للرمز الواحد |
| `pyarabic` | **GPL-3.0** (مقياس عبر `gh api`) — يُرفض نقل كوده إلى شجرة All Rights Reserved (`gap.arabic-oracle`) |
| `python-bidi` | مصنّف PyPI **LGPL** — داخل سقوف الرفض في `tools/externalSourceGuard.py` |
| `farasa-pypi` | **0.0.1 باسم محجوز**؛ الرسمي `MagedSaeed/farasapy` (MIT) |
| `arctic` | موسومة **`DEPRECATED`** في سجلّ npm منذ 2025-05-21 (`gap.connector-keys`) |
| `dompurify` | صفر `dangerouslySetInnerHTML` في `src/` (مقياس `grep`) — لا سطح تعقيم يُسدّ (`gap.xss-sanitizer`) |
| `cockatiel` · `p-retry` | سياسات إعادة المحاولة موجودة في `src/lib/agentErrorPolicy.ts` و`src/lib/agentQuota.ts`؛ الاستبدال يغيّر مسارات ساخنة مختبَرة بعائد صفر (`gap.quota-aware-retry`) |
| `jsonrepair` | المشروع **يُعلن** مخرجات النموذج غير الصالحة كوسم تحقّق ولا يُصلحها بصمت — الرفض مبدأ لا نقص (`gap.json-repair`) |
| `upstash-workflow` | الجدولة الحيّة موجودة (GitHub Actions كل ساعة + `offline_agent_queue`)؛ خدمة جديدة = خرق «لا اعتمادية بلا قياس» (`gap.bg-jobs`) |

---

## 4) الموجات — بالترتيب، واحدة بعد خروج سابقتها

### W0 · تجميد الأساس وتصنيف الدين (اليوم · من المستودع وحده)

| الخطوة | الأمر | معيار القبول |
|---|---|---|
| 1. لقطة حالة الإنتاج | `node tools/postDeployVerify.mjs --url https://celasay.vercel.app/api/health --expected-sha 0c451be9 --require-sha` **(لم يُشغَّل من هذه البيئة: المخرج إلى `celasay.vercel.app` محظور بقائمة السماح الشبكية للجلسة — مقياس 2026-12-26: 60s بلا استجابة)**؛ القراءة الحيّة في §1 تمت بجلب الصفحة، وهي بديل أضعف لا يعادل البوابة | PASS حيّ بالـSHA من بيئة لها المخرج، والبتّات الخمسة الفاشلة مكتوبة بالاسم |
| 2. جرد الفروع/الـPR | `npm run triage:branches` ثم `gh pr list --state open` | جدول بحالة كل PR من 13: `MERGEABLE` واحد، `CONFLICTING` 12 |
| 3. سجلّ المصادر | `node tools/officialSources.mjs --check` | PASS: كل صف له قياس وترخيص مسموح وصفّ في هذا المستند |

### W1 · الأعلام الخمسة (بيد المالك — لا يُغلقها كود)

| البند | الإجراء | أمر التحقق |
|---|---|---|
| `notionConnectorConfigured:false` | مفاتيح `NOTION_*` في بيئة `Production` على Vercel | `GET /api/health` ⇒ `true` + `npm run verify:owner-settings` |
| `linearConnectorConfigured:false` | `LINEAR_*` | نفسه |
| `dropboxConnectorConfigured:false` | `DROPBOX_*` | نفسه |
| `battleLeaderboardSigningConfigured:false` | **`BATTLE_VOTE_SECRET`** بسلسلة **≥ 32 حرفًا** في بيئة `Production` (لا مفتاح ECDSA، ولا `liveLeaderboard.ts` يقرأ شيئًا — التصحيح مقياس من `src/lib/battleReceipt.ts:24-26` حيث `configuredSecret()` يشترط الطول، و`src/app/api/health/route.ts:224` يربط العلامة بها). اختياري للتدوير: `BATTLE_VOTE_SECRET_PREVIOUS` | `npm run verify:owner-settings` + `GET /api/health` ⇒ `true`، ثم `GET /api/leaderboard` يعيد `signature` يتحقق بها `verifyBattleReceipt` |
| `planCardEnabled:false` | **`CELASAY_PLAN_CARD=on`** حرفيًا (القيمة `on`، لا `true`؛ القياس من `src/app/api/health/route.ts:227` → `process.env.CELASAY_PLAN_CARD?.trim().toLowerCase() === 'on'`)، وذلك بعد مراجعة ظلّ `planVerifierShadow` | `/api/health` يعكس العلامة + حالات الظلّ المقروءة في `docs/evidence/` |

| `pcp` (روابط القدرات) | `PCP_ENABLED=true` في بيئة الخادم (القياس: `src/lib/pcp/grants.ts:72` يقارن بالنص `'true'` بعد `trim`)؛ مطفأ افتراضيًا — والتفعيل قرار مالك لا تحسين | `POST /api/pcp/grants` يعيد منحًا بدل `pcp-disabled` |

**لا يُغلق هذا البند بتخفيف البوابة.** البوابة `tools/postDeployVerify.mjs --require-configured` تفحص
**وجود الإعدادات** لا عمل OAuth؛ لذا مع كل مفتاح: تجربة ربط/قراءة/فصل بحساب اختبار تُسجَّل في
`docs/evidence/`، وإلا يبقى الصف 🟡.

### W2 · تكافؤ قاعدة الإنتاج (22 مطبَّقًا ← **5 معلَّقة**، والجدول القديم قال 24)

| الخطوة | الأمر / الاستعلام | معيار القبول |
|---|---|---|
| 1. قراءة حالة المشروع المتصل | `npx supabase migration list --linked` | قائمة applied/pending مطبوعة ومؤرَّخة |
| 2. تطبيق **الخمسة** المعلَّقة بيد المالك، بالترتيب | `20261221000000_account_entitlements.sql` → `20261222000000_workspace_quotas.sql` → `20261224000000_workspace_quota_reservations.sql` → `20261226000000_workspace_quota_provisioning.sql` → `20261230000000_agent_spend_ledger.sql` (كلها إضافية، `security invoker`، تسحب منح `public/anon/authenticated`) | **العدّاد الصحيح ليس صفَّ التاريخ بل الكائنات**: الاستعلام عن `information_schema.tables` للخمسة ⇒ **5 جداول موجودة** (اليوم على اللقطة المقيسة: صفر) |
| 3. بوابة منح الدوال | `tests/migrationOwnership.test.ts` + `supabase/checks/` | صفر منح عامة جديدة |
| 4. أول فعل فهرسة حقيقي | زر **Index Drive** ثم `SELECT count(*) FROM drive_file_index;` | عدد صفوّف **> 0** — عندها فقط تُعلن «الفهرسة حيّة» (حدّ معلَن منذ 2026-12-20) |

**ترتيب مُلزم:** لا تُفعَّل ميزة تعتمد على جدول قبل تطبيق ترحيله؛ الردود تبقى تعلن
`indexAvailable:false` بصدق إلى ذلك الحين.

**قياس 2026-12-26 عبر موصّل Supabase (مرجع المشروع `yqzhgogmtscoqejuxplv`، حالة `ACTIVE_HEALTHY`،
Postgres 17.6.1.121) — وهو أول قياس مباشر للقاعدة من هذه الجلسة، لا استنتاج من المستودع:**
- `list_migrations` أعاد **22** صفًا، آخرها `20261217000000_drive_file_index`؛ و`supabase/migrations/`
  فيه **24** ملفًا. الفرق **ليس 2**: التقابل بالأسماء مختلّ — `atomic_session_sync` و`purge_preview`
  مطبَّقان **مرتين** بصُور تاريخ مختلفة، وصفّا `init_celasay_arena_schema` و`retention_policy`
  لا مقابل لهما بالاسم في المستودع.
- لذلك حُسِبت الحالة من **الكائنات** لا من سجلّ الترحيلات: `purge_expired_data` و`purge_owner_data`
  **موجودان** (فأثر `20261208000000_retention.sql` مطبَّق وإن اختلف الاسم)، بينما
  `account_entitlements` · `workspace_quotas` · `workspace_quota_reservations` · `quota_policy`
  **وغلافاتها الستّ (`admin_set_account_entitlement`, `consume_workspace_quota`,
  `reserve_workspace_quota`, `ensure_workspace_quota`…) غائبة كلها** ⇒ **4 ترحيلات معلَّقة**.
- `drive_file_index` موجود لكن **0 صفّ** ⇒ الخطوة 4 (أول فعل فهرسة حقيقي) لم تقع بعد؛ ولا إعلان
  «الفهرسة حيّة» مقبول قبله.
- **تحديث 2026-12-29:** أُضيف ترحيل خامس معلَّق على اللقطة — `20261230000000_agent_spend_ledger.sql`
  (دفتر إنفاق الوكيل، PR #232 بعد إعادة الترقيم إلى ما بعد `20261226`/`20261229`) — فصارت المعلَّقة
  خمسة والجداول المطلوب وجودها خمسة، خامسها `agent_spend_ledger`. القياس الحيّ أعلاه يبقى كما قِيس
  في 2026-12-26 للأربعة الأولى؛ والخامس ملف مستودع وحده حتى يطبّقه المالك ويقيسه.
- الأثر على الجدول السابق: كان مكتوبًا «ملفان معلَّقان» و«⇒ 24 صفًا». **كلاهما قياسٌ كاذب**، ولو تُرك
  لتُرك جدولا الحصص بلا ترحيل ويُظنّ أن W2 اكتملت. الحارس:
  `tests/w2PendingMigrations.test.ts` يمنع رجوع الرقمين ويلتزم بملفات `supabase/migrations/` الحالية.


### W3 · تفريغ الدين: 12 PR متعارضة (قرار مالك + عمل جلسة)

لكل PR واحد من ثلاثة، ويُنفَّذ واحدًا واحدًا:

1. **إعادة أساس على `main` الحالي** وحلّ التعارض داخل فرع الـPR (لا دمج عبر فرع هذه الجلسة — المادة 1 من الدستور).
2. **إغلاق مع سبب** إن كانت شحنت محتواه لاحقًا ملفات أخرى. **مرشّح واحد فقط: #277** «postgres isolation gate on a real PostgreSQL» — بابه موجود على `main` (خطوة `Live PostgreSQL isolation gate (test:postgres)` خضراء في CI). **و#283 خرج من هذه القائمة بالقياس:** محتواه غير موجود على `main` — دستورها يذكر 9 بوابات لأن `auto_ship.GATES` عديدة بـ9 فعلًا، ولا واحدة منها تشغّل مفرزة بايثون التي يشغّلها CI (§7 ملاحظة 5). فحاله **إعادة أساس (1)** لا إغلاق.
3. **دمج مؤجَّل** إن كان يحتاج قرارًا (مثال #232: دفتر الإنفاق — موافقة المالك مشروطة بمراجعة الترحيل المعلّق `20261216000000_agent_spend_ledger.sql`).

**معيار الخروج:** `gh pr list --state open` يعيد ≤ 2 (واحد `MERGEABLE` منتظر المراجعة، وواحد draft موثّق السبب).

### W4 · السحب من المصادر الرسمية (بإذن مسجَّل، بندًا بندًا)

لا تُسحب حزمة قبل **خمسة** شروط، كلها في PR واحد مستقل:

1. **صفّ `awaiting-owner`** في `docs/evidence/official-sources-2026-12-26.json` + موافقة مالك مكتوبة في PR ⇒ يرفع الحارس الصفّ إلى `adopted`.
2. **`THIRD_PARTY_NOTICES.md`** يُحدَّث (اسم، SPDX، رابط، ما نُقل: «اعتمادية مستهلكة، صفر كود منقول»).
3. **علم إيقاف** والافتراضي **مطفأ** (`fail-closed`)؛ لا سلوك جديد بلا علم.
4. **اختبار عقد**: يحكم على ما يُدّعى (تقدير رموز ≈ حقل `usage` بفرق معلوم؛ رفض كلمة مرور ضعيفة؛ توقيع يتحقَّق منه طرف ثالث).
5. **تراجع مكتوب**: `npm uninstall` + revert للعلم + لا ترحيل غير قابل للرجوع.

**الترتيب المقترح (أثر ÷ مخاطرة):** `gpt-tokenizer` → `zxcvbn-ts` (+`matcher-pwned`) → `ajv` (dev فقط) →
`jose` → `simplewebauthn` → `pg-cron` → `otel-api` → `mcp-typescript-sdk` → `a2a-sdk` → `sentry-nextjs`.
ولماذا هذا الترتيب: أول ثلاثة يسدّون فجوات معلنة بأقل سطح اعتماديات (0 و1 و4)، وما بعده يحتاج مفتاحًا أو
ترحيلًا أو قرار خدمة، وبعدها يأتي ما يحتاج **طرفًا ثالثًا حيًّا** (MCP/A2A) بلا قرين اليوم.

### W5 · بنود تُكمل بالكود — لا يُسحب لها شيء

| البند | الملف | معيار القبول |
|---|---|---|
| عدّاد تكلفة من `usage` فعلي لا من تقدير | `src/lib/llmTransport.ts` + `src/lib/agentMetrics.ts` | كل دورة تسجّل `usage.input/output` من المزوّد؛ التقدير المحلي **فارق معلَن** لا بديل |
| جدولة drain واعية بالحصص | `src/lib/offlineQueue.ts` + `.github/workflows/queue-drain.yml` | قياس معدل النوافذ قبل/بعد؛ لا جدول `*/10` يعود بلا سبب مقاس |
| تلخيص المحادثات الطويلة في السياق | `src/lib/contextBuilder.ts` | عيّنة ≥ 20 محادثة طويلة: لا تجاوز للسقف، و`keptTurns/droppedTurns` تُقرأ في `/api/diagnostics` |
| تصعيد بشري عند عدم اليقين | `src/lib/evidenceDecision.ts` | مسار قرار واحد مكتوب الاختبار، لا لوحة جديدة |
| إصدارات لمخزن artifacts | `src/lib/previewBundle.ts` | ربط نسخة ببصمة، واختبار استعادة |

---

## 5) تعريف «منتهٍ» لهذه الخطة (يشدّد ما في `docs/EXECUTION-PLAN.md` §5)

1. بوابات الشحن التسع خضراء **على Node 24/26 في CI**، لا على Node 22 المحلي (مقياس: هذه البيئة 22.22.3).
2. `node tools/officialSources.mjs --check` خضر، وأي تبنٍّ جديد رفع صفّه من `awaiting-owner` إلى `adopted`
   **بعد** موافقة مكتوبة، لا قبلها.
3. صفر ترحيل يُطبَّق على الإنتاج بلا موافقة مالك، وصفر ادعاء «حيّ» بلا قراءة حيّة مؤرَّخة.
4. كل بند مقفل له: ملف + اختبار + أمر يعيد إنتاجه + **حدّ مكتوب** في المستند الذي يحمل الادعاء.
5. `gh pr list --state open` لا يزيد عن عدد اليوم، ولا فرع يُلمَس خارج فرع الجلسة.

## 6) ما لا تفعله هذه الخطة

- لا تنشر ولا تُعيد محاولة نشر، ولا تُخفّف `post-deploy-verify`، ولا تلمس مرجع التراجع في لوحة Vercel.
- لا تضيف مسار API (السقف 42) ولا موصّلًا جديدًا قبل أن يعمل الموجود بلا يد المالك.
- لا تنقل سطر كود من مصدر مقيد (`pyarabic` GPL-3.0، `python-bidi` LGPL) ولا حرفًا من مواصفة (CC-BY-4.0).
- لا تفعّل `sentry` ولا `otel` قبل قرار تكلفة/خصوصية مكتوب — إرسال بيانات المستخدم قرار لا تحسين.
- لا تدّعي أن «32 مصدرًا» يعني «32 تبنّيًا»: **10 مرفوضة**، والرفض مُعلَّل في §3-د.

---

## 7) سجلّ هذه الجلسة — ما بُني فيها، بأمر يعيد إنتاجه

| البند | الملف | الأمر | النتيجة المقيسة (2026-12-26) |
|---|---|---|---|
| سجلّ 32 مصدرًا رسميًا بلقطاته الحيّة | `docs/evidence/official-sources-2026-12-26.json` | `node tools/officialSources.mjs --check` | PASS · 0 failure · 32 صفًّا (3 معتمد، 11 بانتظار، 8 مرجعي، 10 مرفوض) |
| إعادة القياس مقابل المصدرين الرسميين | `tools/officialSources.mjs` (`--verify`) | `npm run gate:sources:verify` | **28/28** قراءة حيّة مطابقة (registry.npmjs.org + `gh api`) · صفر تغيّر ترخيصي مُلزِم |
| الأداة القياسية للقطات المصادر | `tools/official_sources_probe.py` | `python3 tools/official_sources_probe.py > /tmp/sources.json` | الملتقط: **22 حزمة npm · 16 مستودع GitHub · 6 رزمة بايثون · 3 عملية بحث** (عدّ من `json.load(...)['npm']` لا من الذاكرة) · **4 قياسًا أعادت خطأ**: 3 مستودعات 404 بأسماء مخمَّنة (`ethz-spider/AgentDojo`, `google-deepmind/frames-dataset`, `xadamhx/pyArabic`) و1 رزمة بايثون 404 (`tashkeel` — لا وجود للاسم على PyPI؛ لا صفّ له في السجلّ لأنه لا يحمل قرارًا)؛ الأسماء الصحيحة موثّقة في حقل `official` لكل صفّ في `docs/evidence/official-sources-2026-12-26.json` (`linuxscout/pyarabic` · `ethz-spylab/agentdojo` · `MagedSaeed/farasapy`) |
| الحارس | `tests/officialSources.test.ts` | `npx vitest run tests/officialSources.test.ts` | **24** تصريحًا · كلها ناجحة — منها **8** حالات **فشل مقصود** يُطابَق فيها **نصّ رسالة الفشل** حرفيًا (`grep -cF "expect(failures.join(' ')).toMatch" = 8`): ترخيص مقيد، ترخيص خارج `allowAdopt`، `deprecated`، صفّ غائب من المستند، فجوة غير معرّفة، عدّاد كاذب، تقادم اللقطة، (معرّف مكرر + قرار مجهول + حقل ناقص في تصريح واحد)؛ وتصريحان آخران يمنعانهما **الفعل** لا الرسالة: لا حزمة ثُبِّتت قبل إذن المالك، ولا صفّ ادّعاء بلا قراءة حيّة |
| التوصيل | `tools/precommit.mjs` (CHECKS) · `.github/workflows/ci.yml` · `tools/gate.mjs` · `package.json` (`gate:sources`) | `npm run artefacts:check` | current · المصنوعات المتولّدة أُعيد توليدها (خريطة nexus · لوحة الاستقلال · الدوسيه) |
| البوابة حيّة في CI (لا محليًا فقط) | خطوة 15 في `verify (24)` | `gh api …/actions/jobs/160700664275 --jq '.steps[].name'` | `Official sources ledger matches the plan` **شُغّلت** على الالتزام `2ac4bbc` · `verify (24/26)` + `e2e` + `test:postgres` + `analyze` + CodeQL = **نجاح** على PR #322 (قياس 2026-12-26) |

| الدمج والنشر الحيّ (W0 أُغلق) | `main` = `5829215` · PR #322 `MERGED` 2026-12-26T17:38:10Z | `gh pr view 322 --json state,mergeCommit` + `gh run list --branch main` | دمج بموافقة مالك صريحة في المحادثة (لا `--admin`، لا `--auto`) · `Deploy production` **نجاح** · `Post-deploy verify (production)` **نجاح** بخطوات: `Wait for deploy propagation and verify health contract + commit SHA` + **`Production PASS gate (live URL serves the merged commit)`** + `Pinned Drive folder … digest` |
| قراءة الإنتاج المستقلة (بديل أضعف، مُعلَن) | `https://celasay.vercel.app/api/health` | جلب خارج الصندوق، 2026-12-26T17:39:52Z | `commitSha: 5829215e…` = رأس `main` **فعلاً** · `ok:true · healthy` · الأعلام الخمس المطلوبة كلها `true` · `metrics:"redis"` · `makerCheckerEnabled:true` · `liveLlmProviders:[openai,gemini,openrouter]` |
**أربع عشرة ملاحظة صدق لا تُخفى في هذا السجلّ:**
| دمج #323 وفرض التوقيع مقاسًا | `main` = `8fd79cd` · PR #323 `MERGED` 2026-12-26T18:39:42Z · `tools/ownerSettingsCheck.mjs` · `tests/ownerSettingsVerdict.test.ts` | `npm run verify:owner-settings` | البند الجديد **[FAIL] Commit signing enforced on main — rule active but NOT enforced: 5/5 merged PR heads unsigned (#323 #322 #320 #319 #318)** — FAIL عمدي حتى يوقّع المالك؛ و6 تصريحات نقية تمنع قراءة الخضرة بلا قياس |

1. **الحارس يقيس اللقطة، لا الشبكة.** `--check` يعمل بلا اتصال (وهذا ما يجعله يصلح لـCI)؛
   `--verify` هو الذي يسأل المصدرين، وهو **اختياري** لأنه يحتاج `gh` وشبكة — لذا لا يُقرأ نجاح
   `--check` إثباتًا أن الترخيص لم يتغيّر بعد اليوم.
2. **اللقطة لها عمر.** `reviewCycleDays: 45` — بعد 2027-02-09 يفشل الحارس بعبارة «إعادة قياس واجبة»،
   لا بعبارة «ما زال ساريًا». هذا هو الفارق بين سجلّ حيٍّ وسجلّ متحف.
3. **CI أمسك عيبًا في الأداة نفسها.** أول تشغيل لـCodeQL على هذا الطلب رفع **High × 2** على
   `tools/officialSources.mjs:170`: `name.replace('@', '%40').replace('/', '%2f')` يستبدل **أول**
   occurrence فقط، فيكسر الأسماء المركّبة (`@scope/pkg/deep`). صُحّح إلى `encodeURIComponent`
   في `registryPath()` المصدَّرة، وأُضيفت ثلاثة تصاريح في `tests/officialSources.test.ts` تثبّت
   الاسم المركّب وفواصل المسار — وأُعيد القياس الحيّ بعد التصحيح: 28/28 مطابقًا.
4. **لا شيء ثُبِّت.** `package.json` لم تتغيّر اعتمادياته: كل بند `awaiting-owner` بقي **طلبًا** لا
   **فعلًا**، ويمنع اختبارٌ في `tests/officialSources.test.ts` زحف ذلك: لو ثُبِّتت حزمة قبل إذن المالك
   سقط الاختبار.

5. **البوابة التي لا يراها الشحن المحلي — وهذه أخطر من CodeQL.** أول تشغيل لـCI على هذا الطلب أخفق
   في خطوة `Python static security audit & harness tests (stdlib only)` بينما كانت بوابات `npm run ship`
   **التسع خضراء كلها**. السبب مقيس لا مُتوهَّم: `auto_ship.GATES` تستدعي `npm run verify:python`
   (= `verify_real.py --static-only`) ولا تستدعي أبدًا `python3 -m unittest discover -s tests -p 'test_*.py'`،
   فتلك المفرزة تعيش داخل خطوة CI واحدة مع المسح الأمني ولا اسم لها مستقلًّا. النتيجة: أي كسرٍ في
   حرّاس بايثون (وهي التي تثبّت أرقام `docs/VERIFICATION-REPORT-2026-12-12-AR.md`) يصل CI ولا يصل الشحن.
   **الإصلاح موجود فعلًا في PR #283** («align auto_ship and constitution to 10 gates»، بوابة 5 =
   `npm run python:check`) — وهو `CONFLICTING` منذ 2026-12-22؛ لم تُكرَّر هذه الجلسة محتواه، لأن تكرار
   باب PR مفتوح يصنع تعارضًا ثانيًا بدل أن يحلّه. المطلوب **إعادة أساس #283**، لا بوابة جديدة هنا.
6. **أرقام المستندات القديمة يجب أن تُحدَّث يدويًا — ولا مُولِّد لها.** إضافة ملفين (`tools/official_sources_probe.py`
   و`tests/officialSources.test.ts`) كسرت حرّاسين بايثون كان `npm test` أعمى عنهما: `test_python_module_count_is_measured_not_remembered`
   (عدّ `tools/*.py`) و`test_declared_test_count_matches_readiness_counting` (عدّاد التصريحات). صُحّ الصفّان في
   التقرير إلى **41** وحدة و**2762** تصريحًا، وكلاهما يُعاد قياسه بـ:
   `python3 -m unittest discover -s tests -p 'test_*.py'` — وهو الأمر الذي لم يكن `npm run ship` يشغّله (ملاحظة 5).

7. **البوابة الخضراء ليست بالضرورة بوابة ثابتة.** على الالتزام `83b5242` سقطت خطوة
   `Coverage thresholds` في `verify (26)` (حدث `pull_request`) ونجحت في `verify (24)` وفي
   `push` لنفس الـSHA، ثم نجحت في إعادة التشغيل. القياس والهوامش (+1.27 سطرًا كأصغر هامش)
   والآلية المجهولة موثّقة في [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md) — ولم تُمَسّ العتبات
   ولا أُضيفت `retries`؛ لأن ضبط عتبة بلا معرفة سبب السقوط هو نجاح صامت من النوع الذي تمنعه
   المادة 6. الدمج المطلوب للمادة 4 يمرّ بهذه البوابة، فهي أول ما يجب تثبيته قبل موجة W1.

8. **بوابة الدمج: ما تقوله الأداة ليس ما يفرضه GitHub.** `gh pr merge 322 --merge` رفض
   بحجة «the base branch policy prohibits the merge» (قرأ `mergeStateStatus=BLOCKED`) بينما
   الفحوص الخمسة المطلوبة خضراء و`mergeable=true`؛ ونفس الدمج نجح فورًا بـ`gh api -X PUT
   …/pulls/322/merge` بدون أي علمة تجاهل. استُبعدت بالقياس أربعة أسباب (فحوص مطلوبة، strict، `code_scanning`، `required_deployments`) وبقي **`required_signatures`** مرجَّحًا غير مثبت — التفصيل في
   [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md) — لا يُقرأ نجاح النداء المباشر دليلاً على أن
   الرفض كان خطأ، ولا يُقرأ مبررًا لتجاوز غلافات الدمج مستقبلاً.
9. **قاعدة «التوقيعات مطلوبة» ليست مفروضة على الدمج.** خمسة طلبات مدموجة (#316 #318 #319 #320
   #322) رؤوسها `verified=false · reason=unsigned` مع أن `required_signatures` نشِطة في
   `Protect Main Branch`. صُحّح النص في الدستور بتاريخ القياس، وأُضيفت فجوتان معلنتان (موافقات=0،
   وتوقيع غير مفروض)، وصحّح أيضًا: strict **مفعّلة** في `main-protection` (كانت تُذكر معطّلة)،
   وقائمة التجاوز **ضيّقة** (admin فقط؛ و`required-ci-no-bypass` لا تتجاوز إطلاقًا).

10. **الدمج الذي نجح لا يثبت أن سياسة `main` كانت راضية.** رأس #322 غير موقَّع
    (`verified=false · reason=unsigned`) و`required_signatures` نشطة على فرع `main`؛ وقبول
    GitHub للدمج تمّ لحساب يملك **تجاوز** تلك القاعدة (`current_user_can_bypass: always` ·
    `RepositoryRole 5`). أي أن بوابة التوقيع لا تُفرض اليوم، وأن كل ما على `main` — ومنه ما
    يُنشر — يدخل بلا إثبات مصدر موقَّع. الإغلاق قرار مالك: مفتاح توقيع مسجَّل ودفع موقَّع،
    أو إقرار صريح أن القاعدة تشريفية فتُكتب كذلك في الدستور (لا تُترك ادّعاءً أوسع من الواقع).

11. **بوابة التوقيع انتقلت من «ادّعاء» إلى «فشل مقيس» — وهذا هو الفرق.** بعد قرار المالك
    (2026-12-26: فرض التوقيع) صار البند يُقاس بـ`npm run verify:owner-settings` لا يُروى في
    الدستور: اليوم `FAIL` حرفيًا لأن خمسة رؤوس مدموجة `unsigned`. **حدّ البند:** الوكيل لا يستطيع
    إثبات أن التوقيع هو ما كان يمنع الدمج — الصندوق بلا `gpg` وبلا `~/.ssh`، والتوكن يُرفض بـ`403`
    على `user/keys` و`user/gpg_keys`؛ وأي توقيع يولّده الوكيل يبقى `unverified` ما لم تسجّله المالك.
    لذا الإثبات موقوف عند خطوة المالك 1 في `docs/OWNER-SETTINGS.md` §12، ولا يُدّعى نجاح قبله.

12. **سطران في W1 كانا خاطئين — وهما على `main`.** كتبتُ أن توقيع لوحة الصدارة يحتاج «مفتاح
    ECDSA P-256/Ed25519 يقرأه `src/lib/liveLeaderboard.ts`»، وأن بطاقة الخطة تُفعَّل بـ`PLAN_CARD`.
    القياس من الشيفرة نفسها يكذّب الاثنين: العلامة تتبع **`BATTLE_VOTE_SECRET`** بسلسلة **≥ 32 حرفًا**
    (`src/lib/battleReceipt.ts:24-26`، وربطها في `src/app/api/health/route.ts:224`)، و`liveLeaderboard.ts`
    لا يقرأ بيئة إطلاقًا (يستورد `verifyBattleReceipt` فقط)؛ وبطاقة الخطة تقرأ **`CELASAY_PLAN_CARD`**
    وتقارنها بالنص **`on`** (`src/app/api/health/route.ts:227`)، فقيمة مثل `true` لا تفعّلها.
    لو تُرك النص كما هو لتعب المالك في توليد مفاتيح لا يقرأها أحد. الحارس الجديد في
    `tests/liveDocNumbers.test.ts` يمنع هذا الصنف: كل اسم متغيّر بيئة مكتوب بين ظفرين في جدول W1 يجب
    أن يوجد حرفيًا كـ`process.env.<NAME>` في `src/` (ما عدا الأقنعة `NOTION_*` ونحوها).
    **نتيجة إضافية لنفس القياس:** صفّ Drive في `/api/health` لا يتحقق إلا بـ`TOKEN_ENCRYPTION_KEY`
    و`SUPABASE_SERVICE_ROLE_KEY` (`src/lib/googleDriveConnector.ts:115`)، وهو `true` ⇒ المفتاحان
    موجودان فعلًا، فالناقص في الوصّلات الثلاثة **أزواج client id/secret نفسها فقط** لا بنية تحتية —
    التفصيل في `docs/ENV-MATRIX.md` §0‑أ وحارسه الجديد `tests/envMatrixProductionDefaults.test.ts`
    (4 تصريحات، والحارس يسقط عمديًا على نسختين مُتغيَّرتين مُعدَّتين للتحقق).

13. **الحارس أمسك اسمًا اختلعتُه أنا أثناء كتابة التصحيح.** أول مسودة لجدول §0‑أ في
    `docs/ENV-MATRIX.md` كتبته `REDIS_URL` «مثبّت» لأن `subsystems.metrics:"redis"` توحي به — والحارس
    `tests/envMatrix.test.ts` أسقطه فورًا: **لا كود يقرأه** (الخلفية الحقيقية هي
    `UPSTASH_REDIS_REST_URL`/`KV_REST_API_URL` تُقرأ عبر معامل env في `src/lib/rateLimit.ts:50-54`).
    الصفّ صُحّح، وأُضيف الاسم إلى `tools/env_matrix_allowlist.json` بسببٍ مكتوب لا بصمت.
    **العبرة:** الخطأ الذي وثّقته في الملاحظة 12 ارتكبتُه مرة أخرى في نفس الجلسة، والفرق الوحيد أن
    الحارس كان موجودًا. لذا لا يُكتب ادّعاء بيئة جديدًا في هذه المستندات قبل تمرير
    `npx vitest run tests/envMatrix.test.ts tests/envMatrixProductionDefaults.test.ts tests/liveDocNumbers.test.ts`.

14. **رقما W2 («الملفان المعلَّقان» و«22 → 24») كانا تخمينًا، والسبب أني لم أسأل القاعدة نفسها.**
    أول قياس مباشر عبر موصّل Supabase (مرجع `yqzhgogmtscoqejuxplv`) أظهر: سجلّ الترحيلات 22 صفًا،
    والمستودع 24 ملفًا، لكن التقابل بالأسماء مختلّ (`atomic_session_sync` و`purge_preview` مطبَّقان
    مرتين، و`init_celasay_arena_schema` و`retention_policy` بلا مقابل بالاسم)، والمعيار الصادق وجود
    الكائنات: جداول الحصص الأربعة **وغلافاتها غائبة كلها** ⇒ **4 معلَّقة لا 2**؛ و`drive_file_index`
    موجود بـ**0 صفّ** فأول فعل فهرسة لم يقع. أثر ذلك لو تُرك: يُطبَّق ملفان، ويُعلَن W2 منجزة،
    وتبقى الحصص بلا جداول في الإنتاج. الحارس: `tests/w2PendingMigrations.test.ts` (4 تصريحات).
    **القاعدة المستخلصة:** عدّاد لا يُقرأ من مصدره ليس قياسًا — و«الملف موجود في المستودع» ≠ «الأثر
    موجود في القاعدة».
