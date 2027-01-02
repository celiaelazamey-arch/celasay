# Celasay · AI Workspace

**A private AI workspace for chat, coding, sandboxed previews, and cloud session sync.**

[![CI](https://github.com/celiaelazamey-arch/celasay/actions/workflows/ci.yml/badge.svg)](https://github.com/celiaelazamey-arch/celasay/actions/workflows/ci.yml)
[![CodeQL](https://github.com/celiaelazamey-arch/celasay/actions/workflows/codeql.yml/badge.svg)](https://github.com/celiaelazamey-arch/celasay/actions/workflows/codeql.yml)

**Live:** https://celasay.vercel.app — sign-in is mandatory (private workspace).

**خريطة النظام الكاملة:** `/system/map` — واجهات المنتج وREST API وقاعدة البيانات والتكاملات والأمان، عبر `GET /api/nexus` الموثّق. جرد مصدر لا يدّعي فحص إعدادات الإنتاج الحية؛ انظر [`docs/NEXUS-MAP-AR.md`](docs/NEXUS-MAP-AR.md).

**روابط وكيل PCP (Pirate Context Protocol):** رابط HTTPS واحد قابل للإلغاء يفتحه أي وكيل ويب فيقرأ الصفحة الأولى و`HELP`/`NEXT` ضمن وحداتٍ يمنحها المالك — المرحلة الأولى قراءة فقط (هوية النشر · ملخص الخريطة · فهرس التعلم · الخلايا العربية · حالة الموصلات) ببصمة SHA-256 في Redis القائم، خلف `PCP_ENABLED` المطفأ افتراضيًا وبلا أي تكلفة إضافية. الخطة الكاملة للمراحل والاستبعادات الدائمة: [`docs/PCP-INTEGRATION-PLAN-AR.md`](docs/PCP-INTEGRATION-PLAN-AR.md).

**Evaluating this repo?** Start with [`docs/compliance/README.md`](docs/compliance/README.md): claim → file → reproduction command → limit, plus `npm run proof:retry`. Licensing: [`LICENSE.md`](LICENSE.md) §3.

**الحكمة · تدقيق المكوّنات** — `npm run hikmah:audit` يحلّل مسارات استيراد TypeScript ويشغّل اختبارات مركّزة. تعرض `/system#hikmah` آخر لقطة محفوظة، لا حالة الإنتاج الحية. [منهج القياس وحدوده](docs/HIKMAH-AR.md).

**ميثاق النظام المستلهم من القرآن الكريم والسنة النبوية** — [مقتطفات الصحيحين](src/data/sunnah.json) في `/system#sunnah` — [المبادئ ومراجع الآيات](src/data/quranCharter.json) تظهر في `/system#charter`. هذه تطبيقات هندسية اجتهادية، لا نصوص آيات ولا فتاوى. [القرارات وحدود التنفيذ والاختبارات](docs/QURAN-CHARTER-AR.md).

**جسر surahquran.com** — فهرس قرآني مرجعي (114 سورة · 8 روايات · 8 كتب تفسير · روابط الصوت والخدمات) مبني من [لقطة موثقة](docs/evidence/surahquran-capture-2026-12-13.md) من surahquran.com بمحرك بايثون (`tools/surahquran_engine.py`) وبوابة `--check` تعيد البناء بايتًا ببايت. «آية اليوم» حتمية (نفس التاريخ = نفس المرجع) معروضة كمرجع ورابط — لا نصوص آيات ولا تفسير. الفهرس في [`/quran`](src/app/quran/page.tsx) وبطاقة في `/system#quran`. [النطاق والحدود](docs/QURAN-SOURCES-AR.md).

**مرآة العظماء** — دروس هندسية من مقال «أعظم المبرمجين في العالم» ([codingmirror](https://codingmirror.com/article/top-programmer-in-the-world)): 12 عظيمًا في طبقتين معلنَتَين — الادعاء كما نُشر بتاريخه (بما فيه ما هو محل نظر تحريري، موثّق في [ملاحظات التحرير](docs/LEGENDS-MIRROR-AR.md))، ودرس اجتهادي **مربوط بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check` (مطبَّق/جزئي/غائب كما في theories_gate). المرآة في [`/legends`](src/app/legends/page.tsx) وبطاقة في `/system#legends`.

**سحر بايثون · كيف بدأ الذكاء الاصطناعي؟** — مسار تعليمي نظامي من وثائقي «ما بعد الصفر» (الجزء الأول، 21:45): 11 عصرًا من 1943 إلى سؤال «هل تفهم الآلة؟» موسومة بسوية مصدرها (النص المفرّغ في اللقطة ينقطع عند ELIZA 1966 — معلن لا مخفي)، وكل عصر مربوط بمختبر بايثون قياسي في `tools/ai_history_labs/` **بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check` — تشغيل المختبر برهان العصر. المسار في [`/learn/ai-history`](src/app/learn/ai-history/page.tsx) وبطاقة في `/system#ai-history`. [النطاق والحدود والتمارين](docs/AI-HISTORY-PYTHON-MAGIC-AR.md).

**سحر بايثون · داخل الشبكة العصبية** — تتمة المسار من الحلقة الثالثة «الشبكة العصبية» لسلسلة «عقل في ضيافة الغندور» (وايدبوت، 21:36): 9 فصول بفواصل الوصف الرسمية من حادثة 2018 إلى البيانات والدقة، موسومة المصدر (النص المفرّغ ينقطع عند حديث الذكاء الفائق — معلن لا مخفي)، وكل فصل مربوط بمختبر بايثون قياسي في `tools/neural_network_labs/` **بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check`. المسار في [`/learn/neural-network`](src/app/learn/neural-network/page.tsx) وبطاقة في `/system#neural-network`. [النطاق والحدود والتمارين](docs/NEURAL-NETWORK-PYTHON-MAGIC-AR.md).

**سحر بايثون · قوانين أساطير البرمجة الأربعة** — تتمة ثانية من حلقة «هل تتوقف عن تعلم البرمجة؟ حللت 80 ساعة من كلام أساطير البرمجة» (Python Arabic Community، 21:49): 9 فصول بفواصل الوصف الرسمية من الأصوات المتصارعة الثلاثة إلى الحكم النهائي وإفصاح الرعاية، موسومة المصدر (النص المفرّغ ينقطع في فصل الـ80 ساعة — معلن لا مخفي)، وكل فصل مربوط بمختبر بايثون قياسي في `tools/legend_laws_labs/` **بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check` — بوابة إجماع (≥3 أساطير)، وفحص القوانين الأربعة كودًا، وتدقيق جنائي يعيد حساب توقيتات الوصف، ومحاكاة نسيان الوكيل بالسجل الخارجي. المسار في [`/learn/legend-laws`](src/app/learn/legend-laws/page.tsx) وبطاقة في `/system#legend-laws`. [النطاق والحدود والتمارين](docs/LEGEND-LAWS-PYTHON-MAGIC-AR.md).

**سحر بايثون · خريطة الطريق إلى مهندس ذكاء اصطناعي** — تتمة ثالثة من حلقة IT Dose «إزاي تبدأ في الذكاء الاصطناعي وتبقى AI Engineer؟ | Roadmap 2026» (12:15): 12 فصلًا بفواصل الوصف الرسمية من حيرة البداية والتعريف والتخصصات إلى الخطوات الخمس (رياضيات، Python، بيانات وSQL، Machine Learning، Deep Learning) والبورتفوليو وسؤال الاستبدال، موسومة المصدر (النص المفرّغ ينقطع عند فصل 04:11 — معلن لا مخفي)، وكل فصل مربوط بمختبر بايثون قياسي في `tools/ai_roadmap_labs/` **بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check`. المسار في [`/learn/ai-roadmap`](src/app/learn/ai-roadmap/page.tsx) وبطاقة في `/system#ai-roadmap`، والكل مجمّع في فهرس النظام الموحّد [`/learn`](src/app/learn/page.tsx). [النطاق والحدود والتمارين](docs/AI-ROADMAP-PYTHON-MAGIC-AR.md).

**سحر بايثون · الأداة الصح في المكان الصح** — تتمة رابعة من حلقة أحمد ممدوح «وفّر 5 سنين من عمرك كانت هتضيع مع الأدوات الخطأ» (21:53): 6 فصول بترتيب أجندة النقاط الخمس المعلنة (مقدمة الادعاءات، مقارنة ChatGPT/Gemini/Claude/DeepSeek/Grok، العروض التقديمية، الفيديو والكورسات، توليد الصور، الربح والأخطاء)، موسومة المصدر (النص المفرّغ ينقطع في منتصف جملة Claude — معلن لا مخفي، والحلقة بلا فصول زمنية منشورة فلا ختم زمنيًّا مُخترعًا)، وكل فصل مربوط بمختبر بايثون قياسي في `tools/right_tool_labs/` **بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check`: توجيه أداة بمصفوفة قدرات، ومُدقِّق خصوصية برومبت بالخانات الثلاث، وبطاقات نماذج أمينة للقطة مع مدقّق خطوات ساقطة، وسلاسل بيانات للعروض والتوليد بفحوص تغطية، وحساب توفير بوسوم أساسه. المسار في [`/learn/right-tool`](src/app/learn/right-tool/page.tsx) وبطاقة في `/system#right-tool`، والكل مجمّع في فهرس النظام الموحّد [`/learn`](src/app/learn/page.tsx). [النطاق والحدود والتمارين](docs/RIGHT-TOOL-PYTHON-MAGIC-AR.md).

**سحر بايثون · رحلة الزيرو: نجاح بلا شهادة** — تتمة خامسة من حلقة بودكاست بترولي مع أسامة الزيرو (2:49:58): 20 فصلًا بفواصل الوصف الرسمية من تشويقة «الوسيط» والبدايات بلا مال، ومنتدى عالم الزيرو والمستثمر السعودي، والأسبوع الأول في السعودية ومحاولة سوق كوم وإغلاق الشركة وانتقالاتها، إلى مهارة البحث والأتمتة والدعم الليلي وسيرفرات مؤتمتة وحساب استهلاك، فجامعة الإمام وقناة اليوتيوب، ثم تأثير الذكاء والفايب كودنج والأساسيات والأخطاء والتكاليف الخفية وهوس المثالية — موسومة المصدر (النص المفرّغ ينقطع عند المستثمر السعودي — معلن لا مخفي)، وكل فصل مربوط بمختبر بايثون قياسي في `tools/elzero_journey_labs/` **بملف حقيقي وعلامة نصّية** تثبّتها بوابة `--check`: دفتر بدايات من النص بأرقامه الوحيدة المعلنة، وبحث بدرجات صرفية وعجز معلن، وأتمتة بنقطة تعادل وفوترة استهلاك، وكاشف «وسيط سطحي» بثلاثة أسئلة ومصنّف فايب/نو كود، ودفتر تكلفة خفية يقلب ترتيب الأرخص، وبوابة نشر بعتبة جودة. المسار في [`/learn/elzero-journey`](src/app/learn/elzero-journey/page.tsx) وبطاقة في `/system#elzero-journey`، والكل مجمّع في فهرس النظام الموحّد [`/learn`](src/app/learn/page.tsx). [النطاق والحدود والتمارين](docs/ELZERO-JOURNEY-PYTHON-MAGIC-AR.md).

**المجلس الاستشاري:** وضع `council` يُرسل المشكلة إلى ثلاثة مقاعد (معماري · مدقق أمني · مصمم تجربة) كلٌّ يرى برّيفًا مختلفًا، ثم قرار واحد معلَّل بقاعدة مكتوبة في الكود — لا بالانطباع. التفاصيل والحدود: [`docs/COUNCIL-MODE-AR.md`](docs/COUNCIL-MODE-AR.md).

**الخريطة النظرية:** [`docs/AI-THEORY-TO-SYSTEM-AR.md`](docs/AI-THEORY-TO-SYSTEM-AR.md) — 33 مبدأً هندسيًا من 1950 إلى 2027، منها **31 مربوطًا بملف وعلامة نصّية** في هذه الشجرة (يُتحقَّق منها بـ`python3 tools/theories_gate.py --check`)، والمبدآن 3 و28 معلنان **غير مطبَّقين** لا مخفيان.

**Arabic cell suite (v0.2.0):** deterministic Arabic NLP cells (normalize, rank, intent, spoken numbers) live in [`src/lib/cells/`](src/lib/cells/README.md) with their own README, `LIMITATIONS.md`, and golden-eval gate — pure functions, zero new dependencies, mirrored in stdlib Python under `tools/arabic_*.py`.

```bash
git clone https://github.com/celiaelazamey-arch/celasay && cd celasay && npm ci && npm run dev
```

Stack: **Next.js 16.5 (Turbopack) · React 19.3 · TypeScript 6.0 (strict) · Tailwind 4.3 · ESLint 10 (flat) · Vitest 5.1 · Node 24/26**

> **Honesty principle:** anything called "real" in this repo is proven live; anything simulated is
> labelled **Demo** in code *and* in the UI. See the claim table below.
>
> ⚠️ **License:** proprietary — **all rights reserved** ([`LICENSE.md`](LICENSE.md)). Reading and
> self-hosting for internal use are allowed; **redistribution and commercial use require a written
> license**. It is *not* open source, and no dependency is re-licensed by this notice.

<!-- readiness:begin -->

**Readiness proven from the tree (8/8)** — generated by `node tools/readinessScore.mjs`.

| | Signal | Measured | Evidence |
|---|---|---|---|
| ✅ | اختبارات معلنة (ثابتة بلا حلقات) | 2884 / 250 | `262 ملفات في tests/` |
| ✅ | مسارات API محمية بـ requireUser | 100% | `37/37 مسار (+7 سطح مصادقة مستثنى صراحةً)` |
| ✅ | بوابات CI مفعّلة | 12 / 12 | `.github/workflows/ci.yml` |
| ✅ | actions مثبّتة بـ SHA | 100% | `27/27 مرجع في 9 ملف` |
| ✅ | موصّلات بعقد status موحّد | 5 / 5 | `src/app/api/connectors/*/status/route.ts` |
| ✅ | حدود موثقة صراحة | 3 / 1 | `docs/real-verification-2026-12-05.md §9` |
| ✅ | مستندات + SECURITY + CONTRIBUTING | 144 / 10 | `docs/*.md + SECURITY.md + CONTRIBUTING.md` |
| ✅ | مكوّنات تحمل وسوم صدق صريحة | 3 / 1 | `src/components/*.tsx` |

> 2884 اختباراً في 262 ملفاً — **معلنة** لا منفَّذة؛ العدد المنفَّذ يطبعه Vitest.

<!-- readiness:end -->

<!-- capabilities:begin -->

**Capability status (19 verified · 1 reported · 0 absent)** — generated by `node tools/capabilityTable.mjs`.

| Status | Capability | Evidence (file) | Command | Limit |
|---|---|---|---|---|
| ✅ verified | Local completion + code-edit benchmark | `tools/localBenchmark.ts`<br>`tools/benchmark.mjs`<br>`tests/benchmarkRegression.test.ts` | `npm run benchmark` | A named 60-case corpus, not SWE-bench; timings are local CPU, not site latency. |
| ✅ verified | Benchmark regression gate in CI (before/after baseline) | `.github/workflows/ci.yml`<br>`docs/evidence/phase8-local-completion-report.json`<br>`tests/benchmarkRegression.test.ts` | `npm run benchmark -- --baseline <file>` | Compares counts only; it has no timing threshold. |
| ✅ verified | Production health contract (commit SHA served) | `src/app/api/health/route.ts`<br>`tools/postDeployVerify.mjs`<br>`tests/postDeployVerify.test.ts` | `node tools/postDeployVerify.mjs --url https://celasay.vercel.app/api/health` | Requires network access to the live deployment. |
| ✅ verified | Output verification shown to the user (invalid JSON, rejected paths, truncation) | `src/components/VerificationBadge.tsx`<br>`tests/verificationEvidence.test.ts`<br>`docs/evidence/output-verification.json` | `npx vitest run tests/verificationEvidence.test.ts` | Checks the pending patch; it never executes generated code. |
| ✅ verified | Agent eval corpus (27 tasks, offline) | `evals/agentTasks.json`<br>`tests/agentEval.test.ts`<br>`docs/evidence/agent-eval.json` | `npm run eval:agent` | Measures output-contract honesty, not LLM quality; no model is called. |
| ✅ verified | 2027 benchmark mini-suite (safety & retrieval: AgentDojo · ToolSandbox · MRCR) | `evals/benchmarkSuiteTasks.json`<br>`tests/benchmarkSuite.test.ts`<br>`docs/evidence/benchmark-suite-report.json` | `npm run eval:benchmarks` | Local deterministic miniatures of three standards (28 tasks): measures defensive contracts, not benchmark scores or model quality. |
| ✅ verified | GAIA & τ-bench agent-loop mini-suite (multi-step + policy, offline) | `evals/agentSuiteTasks.json`<br>`tests/agentSuite.test.ts`<br>`docs/evidence/agent-suite-report.json` | `npm run eval:agents` | Nine scripted scenarios through the real runAgentLoop: measures step-order, feedback, and policy contracts of the system, not benchmark scores or model quality (the model is scripted; no provider, no network). |
| ✅ verified | SWE-bench miniature (fail→pass detector + patch contract, isolated) | `evals/sweSuiteTasks.json`<br>`tests/sweSuite.test.ts`<br>`evals/fixtures/swe-mini/`<br>`docs/evidence/swe-suite-report.json` | `npm run eval:swe` | Eight scripted tasks on a bundled mini-repo: measures detector honesty, patch-application guards, and process isolation — candidate patches are never executed (D1); no SWE-bench score, no model quality, no network. |
| ✅ verified | Golden public suite | `tools/golden/run-public.mjs`<br>`docs/evidence/golden-public-report.json`<br>`tests/goldenRunner.test.ts` | `npm run eval:golden` | Public corpus only; the private holdout is not in this repo. |
| ✅ verified | CVAB core benchmark | `tools/cvab.mjs`<br>`docs/evidence/cvab-report.json`<br>`tests/repoConsistency.test.ts` | `npm run gate:cvab` | Deterministic local cases; no external provider is invoked. |
| ✅ verified | Retry proof (no double write after a lost response) | `tools/proofRetry.mjs`<br>`docs/evidence/retry-proof.json`<br>`tests/repoConsistency.test.ts` | `npm run proof:retry` | The transport is simulated; no TLS or proxy is exercised. |
| ✅ verified | Isolated, network-free local execution benchmark | `tools/localBenchmark.ts`<br>`tests/localTaskCompletionBenchmark.test.ts` | `npx vitest run tests/localTaskCompletionBenchmark.test.ts` | Blocks fetch/WebSocket and CLI sockets; it is not an OS sandbox. |
| ✅ verified | PCP capability links (read-only, revocable, zero added cost) | `src/lib/pcp/catalog.ts`<br>`src/lib/pcp/grants.ts`<br>`src/lib/pcp/connectorReads.ts`<br>`src/app/api/pcp/0.5/[cap]/[...path]/route.ts`<br>`tests/pcpGrants.test.ts`<br>`tests/pcpDispatch.test.ts`<br>`tests/pcpConnectorReads.test.ts`<br>`docs/PCP-INTEGRATION-PLAN-AR.md` | `npx vitest run tests/pcpGrants.test.ts tests/pcpDispatch.test.ts tests/pcpClient.test.ts tests/pcpConnectorReads.test.ts` | Phases 1–2: Reader/entry/HELP/NEXT plus field-picked connector and session reads (no tokens or account IDs in output) over existing Redis, behind PCP_ENABLED (off by default); agent.ask, NBL writes, LP, owner UI, and durable grants remain later owner-gated phases spelled out in the plan. |
| ✅ verified | Live LLM provider calls (BYOK) | `src/lib/llmTransport.ts`<br>`src/lib/models.ts`<br>`tests/localLearningLoop.test.ts` | `npm run dev` | Needs the operator’s own provider key at runtime; the offline tests cover egress guards, not a live call. |
| ✅ verified | Supabase session sync with atomic writes | `supabase/migrations/20261204000000_atomic_session_sync.sql`<br>`tests/supabaseAtomic.test.ts` | `npx vitest run tests/supabaseAtomic.test.ts` | PGlite locally, not a live Supabase project. |
| ✅ verified | Quran source register (surahquran.com snapshot + offline gate) | `tools/surahquran_engine.py`<br>`src/data/surahquran.json`<br>`docs/evidence/surahquran-capture-2026-12-13.md`<br>`tests/surahquran.test.ts` | `python3 tools/surahquran_engine.py --check` | Metadata and links only — no verse or tafsir text; the live --update path needs network access to surahquran.com and is unexercised in the build env. |
| ✅ verified | Legends mirror (article claims + anchored engineering lessons) | `tools/legends_mirror.py`<br>`src/data/legendsMirror.json`<br>`docs/evidence/codingmirror-legends-capture-2026-12-13.md`<br>`tests/legendsMirror.test.ts` | `python3 tools/legends_mirror.py --check` | Claims stay as published (2021 article) — no verified bios; lessons are ijtihad anchored to files in this tree; the live --update path needs network access to codingmirror.com and is unexercised in the build env. |
| 🟡 reported | Public evaluation package for buyers | `docs/compliance/README.md` | `npm test` | Not an audit, a pentest, or legal advice. |
| ✅ verified | RULER & FRAMES local retrieval mini-suite (10 tasks, offline) | `evals/rulerFramesTasks.json`<br>`tests/rulerFramesSuite.test.ts`<br>`docs/evidence/ruler-frames-report.json` | `npm run eval:ruler-frames` | Local deterministic miniatures (6 RULER + 4 FRAMES) using character budgets and local sources only; no official scores, million-token windows, external sources, model quality, or production retrieval quality. |
| ✅ verified | Executable system-capability layer (ffmpeg · sqlite3 · jq · rg; zsh & PowerShell devcontainer-declared) | `tools/system_tools.py`<br>`tests/systemTools.test.ts`<br>`tests/test_system_tools.py`<br>`.devcontainer/install-tools.sh`<br>`.devcontainer/README.md` | `npm run tools:probe` | Executes real binaries found on PATH and reports missing ones as missing — no stubs or mocks. In this workspace ffmpeg 9.0.2 and sqlite3 3.38.2 are real and tested end-to-end (read-only SQL query, media probe and thumbnail extraction); jq and rg are available. zsh and PowerShell stay devcontainer-declared (blocked here by restricted network and missing .NET SDK) and are never reported available until their own --version passes. |

> `verified` = the file, a test and the command all exist in this tree. `reported` = declared but
> not fully evidenced here. `absent` = no evidence file exists. A doc edit cannot promote a row;
> `node tools/capabilityTable.mjs --check` fails CI when this table and the tree disagree.
> `verified` هنا = وجود ملف واختبار وأمر في الشجرة — لا يساوي ختم `EXISTS_VERIFIED`
> ذا الشروط الستة في [`docs/CELIA-ENGINEERING-LAWS-AR.md`](docs/CELIA-ENGINEERING-LAWS-AR.md) §1.

<!-- capabilities:end -->

**متانة التخزين على serverless:** [`docs/DURABILITY-STORAGE-AR.md`](docs/DURABILITY-STORAGE-AR.md) — `src/lib/storage.ts` تخزين متصفح لا خادم، والشرائح الخادمية الحقيقية (Redis بـTTL وSupabase) موصوفة بحدودها، وما لم يُقس لا يُدّعى.

**ما بقي غير منفَّذ وخطته التنفيذية:** [`docs/EXECUTION-PLAN.md`](docs/EXECUTION-PLAN.md) — أربع موجات، كل بند بمعيار قبول قابل للتحقق، وما يحتاج المالك مفصول عمّا يُغلق من المستودع.

**خطة الإغلاق الإنتاجي (2026-12-26):** [`docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md`](docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md) — الفجوة **مقيسة من الإنتاج الحيّ** (الإنتاج يخدم رأس `main`؛ 5 أعلام إعداد، ترحيلان غير مطبَّقين، 12 PR متعارضة)، و**سجلّ 32 مصدرًا رسميًا** فُحص تراخيصه حيًّا: 3 معتمد، 11 بانتظار إذن المالك، 8 مرجعي، 10 مرفوض بالسبب. تُحرَّس بـ`npm run gate:sources`.

**عقد التنفيذ الآمن v1 (مواصفة قيد المراجعة، بلا Runner):** [`docs/CELASAY-EXECUTION-CONTRACT-V1-AR.md`](docs/CELASAY-EXECUTION-CONTRACT-V1-AR.md) — شبكة وأسرار محظورة افتراضيًا، حدود موارد صلبة، موافقة مرتبطة بالبصمة، وسجل تحقق مستقل. سجّل [`ADR-0001`](docs/adr/0001-local-execution-isolation-ar.md) قرار **NO-GO** المعتمد على البيئة الحالية؛ وحددت [`Isolation Qualification v1`](docs/ISOLATION-QUALIFICATION-V1-AR.md) شروط التأهيل، بينما يثبت [`Isolation Target Manifest v1`](docs/ISOLATION-TARGET-MANIFEST-V1-AR.md) هوية VM واحدة قبل جمع Q1–Q13. تبقى بوابة التنفيذ مفتوحة.

**Task Lifecycle v1 (ظل تدقيقي غير منفّذ):** [`src/lib/taskLifecycle.ts`](src/lib/taskLifecycle.ts) يربط بصمات عقد النية والخطة ومراجعة المحاذاة وقرار الدليل في التسلسل `RECEIVED → CONTRACTED → PLANNED → SHADOW_REVIEWED → EVIDENCE_REVIEW → CLOSED`، مع `PAUSED` و`CANCELLED` و`NEEDS_REVIEW`. سجل الأحداث متسلسل ببصمات SHA-256، يعيد البناء بالمراجعة بعد الانقطاع، ويدعم idempotency وموافقة محددة القرار/النطاق/العقد. لا توجد حالة `RUNNING`، والموافقة تحمل دائمًا `grantsExecution: false`؛ كما أن السلسلة تحتاج مرساة خارجية موثوقة لإثبات عدم استبدالها بالكامل.

**Evidence Provenance v1:** لا تجعل بصمة المحتوى أو تسمية `sourceType` الدليل قويًا. يتطلب `PROVEN` توقيع ECDSA P-256 صالحًا على المحتوى والمصدر وروابط الادعاءات ونتيجة التحقق، مقابل مفتاح ثقة يقدمه المستدعي من خارج الدليل. وتُربط المراجعة البشرية أيضًا بمراجع محدد ونطاق وقرار؛ غياب التوقيع أو تطابق الهوية/النطاق يُبقي النتيجة `UNPROVEN`.

**صفحة توثيق مستقلة** ([`/manus-tour`](src/app/manus-tour/page.tsx)): جولة من مستند وصفي مرقّم (7 صفحات) إلى شاشة واحدة: ثلاث مناطق، وجرد مكوّنات كل صف فيه دليله، وما لم يرد نصياً يُعلن «غير متحقَّق» بدل حسابه. الأرقام تُولَّد بأداة بايثون قياسية من الملف نفسه، واختبار Vitest يعيد تشغيل نفس الأمر ويفشل إن انحرف التقرير الملتزم عن المستند الـPDF الملتزم: `python3 tools/manus_pdf_inventory.py --pdf public/docs/manus-interface-tour-2026-12-07.pdf --out src/data/manusPdfReport.json`.

توزيع العمل على ثلاث حالات (مكتمل / لم يكتمل / لم يبدأ) بنِسَب مئوية وأدلة حيّة: [`docs/STATUS-REPORT-AR.md`](docs/STATUS-REPORT-AR.md).

**ملف الدولة (سردي):** [`docs/STATE-DOSSIER-AR.md`](docs/STATE-DOSSIER-AR.md) — المستودع كدولة مستقلة:
جغرافيا، دستور، عملة، سكان، وتاريخ أزمات. كل رقم فيه مقيس من الشجرة، ويتولّد بـ
`python3 tools/nation_builder.py --write`؛ بوابة `--check` تفشل إن انحرف الملف أو استُشير فيه إلى مسار غير موجود.
وفيها **خريطة تدفّق** للطلب (`docs/assets/request-flow.svg`) لا يُرسم سهم فيها يدويًا: كل حافة مشروطة بعلامة
موجودة في الشيفرة، فإعادة ترتيب `src/app/api/agent/route.ts` تُغيّر الخريطة أو تفشل البوابة.
ويطبع `python3 tools/nation_builder.py --diff` حركة الدولة بين أي مرجعين (مضاف / محذوف / مُعاد تسميته، وفرق لكل إقليم).
وعدّ الأسطر يمرّ بقطع 1 MiB بدل قراءة كل ملف كاملًا: على ملف 373 MiB قِيست الذروة **28 MiB مقابل 759 MiB**، والناتج مطابق حرفيًا لكل ملف في الشجرة.
وفصل «فلسفة الأتمتة» في الملف نفسه يقيس الكتائب والبوابات والجدولة من `.github/workflows/`، ويعلن فجواته.
تقرير الجاهزية التفصيلي قبل الإصلاحات (54/100) وخطة المعالجة: [`docs/AUDIT_2027.md`](docs/AUDIT_2027.md).
تقارير التحقق الحقيقي: [`docs/real-verification-2026-12-06.md`](docs/real-verification-2026-12-06.md) (الأحدث — 6 ديسمبر 2026) و[`docs/real-verification-2026-12-05.md`](docs/real-verification-2026-12-05.md)، وأداة التحقق الذاتية [`tools/verify_real.py`](tools/verify_real.py).

---

## ما هو حقيقي وما هو توضيحي

| الميزة | الحالة | التفاصيل |
|---|---|---|
| تكامل **GitHub** | ✅ حقيقي (قراءة عامة) | `/api/github` يجلب بيانات المستودع وآخر الـ commits من GitHub REST API العام، ويفشل بصدق عند التعطل |
| **المحرك الخارجي LLM** | ✅ حقيقي | نماذج 2027: `gpt-6-luna` (OpenAI)، `gemini-3.6-flash` (Gemini)، `claude-sonnet-4-6` / `claude-sonnet-5-5` (عبر OpenRouter). اختيار النموذج في الواجهة يُرسل فعلياً للمزوّد مع سجل المحادثة ومحتويات الملفات (بحدود حجم). الوضع `agent` يعمل **بحلقة أدوات حقيقية** (plan ← execute ← verify): حتى 5 خطوات قراءة-فقط (`read_file` + خلايا عربية)، بميزانية 45s وقائية وكاشف حلقات ببصمة canonical، وكل حد يُعلن برمز صادق |
| **البث المباشر SSE + الإيقاف** | ✅ حقيقي | وضع `Direct` يبث توكنات المزوّد فورياً (SSE)؛ زر **إيقاف** يُلغي الطلب فعلياً عبر `AbortController` حتى المزوّد. وضع `Agent` يستخدم JSON للتحقق الذري من ملفات المشروع ثم يعرض الرد تدريجياً |
| وضع **Battle** | ✅ حي عند توفر مزوّدَين | عند توفر **مزوّدين مختلفين** (مثلاً `GEMINI_API_KEY` + `OPENAI_API_KEY` أو `OPENROUTER_API_KEY`) تُستدعى نماذج مختلفة فعلاً (A ≠ B). إذا هبطت الجاهزية عن مزوّدين يُعزل العرض القالبي ولا تدخل أصواته لوحة الصدارة الحية |
| **حفظ واستعادة Supabase** | ✅ حقيقي | عبر `/api/supabase` والدالة الذرية `sync_owned_session` (`service_role` فقط). استعادة الجلسات والرسائل والملفات تلقائياً عند الدخول من جهاز جديد |
| **Vercel** | ✅ حقيقي (برابط/توكن) | رابط استيراد بنقرة واحدة دائماً؛ استدعاءات API المباشرة تتطلب `VERCEL_TOKEN` — وبدونه يعرض «غير متصل» بصدق |
| **Google Drive** | ✅ حقيقي (OAuth 2.0 + PKCE) | ربط فعلي بحساب المستخدم بعد موافقته عبر `/api/connectors/google-drive/*` — نطاق `drive.file` (ملفات التطبيق فقط) + `drive.metadata.readonly` (بيانات وصفية فقط — أسماء/أنواع/روابط بلا محتوى) + `userinfo.email`، والروابط القائمة تحتاج إعادة موافقة واحدة لالتقاط النطاق الوصفي؛ الرموز تُخزَّن مشفَّرة (AES-256-GCM) في `user_connectors` (RLS) |
| **Notion** | ✅ حقيقي (OAuth 2.0) — غير مهيأ بعد | مسار موحّد كامل (`status/connect/callback/disconnect`) مع تخزين مشفَّر في `user_connectors`؛ يتطلب `NOTION_CLIENT_ID`/`NOTION_CLIENT_SECRET` في Production — وحتىها يعرض «غير مهيأ» بصدق |
| **حساب GitHub (OAuth)** | ✅ حقيقي (OAuth — هوية فقط) — غير مهيأ بعد | ربط الحساب بنطاقَي `read:user user:email` فقط؛ رموز غير منتهية تُخزَّن مشفَّرة مع **إبطال فعلي عند الفصل**؛ يتطلب `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` |
| **Linear (OAuth + PKCE)** | ✅ حقيقي (OAuth2 + PKCE S256) — غير مهيأ بعد | نطاق `read` فقط؛ زوج مُدوَّر (وصول 24 ساعة + تجديد 30 يوماً) بتشفير كامل وإبطال فعلي للزوج عند الفصل؛ يتطلب `LINEAR_CLIENT_ID`/`LINEAR_CLIENT_SECRET` |
| **Dropbox (OAuth + PKCE)** | ✅ حقيقي (OAuth2 + PKCE S256) — غير مهيأ بعد | نطاق `account_info.read` فقط؛ `token_access_type=offline` بزوج مُدوَّر مشفَّر وإبطال فعلي للزوج عند الفصل (`/2/auth/token/revoke`)؛ يتطلب `DROPBOX_CLIENT_ID`/`DROPBOX_CLIENT_SECRET` |
| **المعاينة الحية** | ✅ حقيقي (HTML/CSS/JS) | تغليف الملفات في iframe بـ `sandbox="allow-scripts"` (بدون `allow-same-origin`) وCSP صارمة تمنع كل الشبكات (`connect-src 'none'`). ملفات `.tsx/.ts` بدون `index.html` تعرض إشعاراً صادقاً بأنها تحتاج Bundler |
| **تنقية PII قبل النماذج** | ✅ حقيقي | `piiGuard` يستبدل البريد والهواتف (المصرية/الدولية) والرقم القومي والبطاقات (Luhn) والأسرار برموز `[KIND_n]` قبل أي استدعاء خارجي في `/api/agent` — بما فيه السجل والملفات — ويستعيدها محلياً في الرد (حتى أثناء البث)؛ الـ vault لا يغادر الطلب، وسطر إفصاح بلا قيم يظهر في الطرفية |
| محرك الوكيل **المدمج (`builtin`)** | ℹ️ fallback محلي معلَن | مولّد قوالب حتمي يبقى بديلًا عند تعذر المزوّد الخارجي؛ لا يُقدَّم كنموذج LLM ولا تُخلط مواجهاته مع القياس الحي |
| **لوحة الصدارة** | ✅ حية | `/api/leaderboard` يجمع أحدث 5,000 صوت A/B مخزن في Supabase (حد 20MB)، ويتحقق من إيصال HMAC يربط الزوج الحي ويمنع إعادة احتسابه داخل نافذة التجميع، ثم يحسب Elo حتميًا ويستبعد المواجهات القالبية |
| **وحدة التشخيص** | ✅ حقيقية للقراءة فقط | `ls`/`cat`/حالة مساحة العمل تقرأ الحالة الفعلية؛ `git log`/`checks`/`health` تقرأ GitHub والصحة الحية عبر مسارات مصادقة ومحدودة المعدل. لا يوجد shell حر ولا مخرجات نجاح مختلقة |
| **Google Workspace** (Gmail, Calendar, Docs, Sheets, Slides) | ✅ منفّذ — يتطلب OAuth | موافقة تدريجية: Gmail قراءة + إنشاء مسودة بلا إرسال؛ Calendar/Docs/Sheets/Slides قراءة فقط. الرموز مشفرة، والواجهة تعرض الحالة والبيانات الحية فقط بعد موافقة المستخدم |
| **Notion / GitHub OAuth / Linear / Dropbox** | ✅ موصّلات حقيقية — تتطلب إعداد Production | عقود `status/connect/callback/disconnect` وتخزين رموز مشفّر؛ Linear يعرض المهام قراءة فقط وDropbox يقرأ هوية الحساب. لا تُعلن `connected` قبل الإعداد والموافقة |

---

## نموذج الأمان (مسار أ — 2027)

0. **تسجيل الدخول إجباري (Fail-Closed)**: كل مسارات `/api/agent`، `/api/vercel`، `/api/supabase`، `/api/github` تستدعي `requireUser` أولاً (401 بدون توكن صالح، 503 إن لم تُهيأ مفاتيح Supabase أو تعذّر التحقق). **ملاحظة:** في مشروع Supabase جديد يكون التسجيل الذاتي مفتوحًا افتراضيًا؛ أما مشروع الإنتاج الحالي فمُتحقَّق منه حيًا أن التسجيل الذاتي معطَّل (`disable_signup=true` — قياس 2026-12-19 من إعدادات Auth، ويُعاد التحقق في أي وقت بـ `npm run verify:owner-settings`). إن نُقل التطبيق إلى مشروع جديد فعطِّل «Allow new users to sign up» في إعدادات Supabase Auth قبل دعوة أي مستخدم، وإلا صار إنشاء الحسابات مفتوحًا للعامة.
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
| `SUPABASE_SERVICE_ROLE_KEY` | للمزامنة السحابية | من **Supabase → Settings → API Keys**: يُفضّل المفتاح السري الحديث (Secret API key — يُرسل في `apikey` فقط) أو `service_role` JWT القديم |
| `NEXT_PUBLIC_SUPABASE_URL` | اختياري | الافتراضي `https://yqzhgogmtscoqejuxplv.supabase.co` |
| `GEMINI_API_KEY` | اختياري | تشغيل `gemini-3.6-flash` الحقيقي (مستقل عن OpenAI) |
| `OPENAI_API_KEY` | اختياري | تشغيل `gpt-6-luna` الحقيقي |
| `OPENROUTER_API_KEY` | اختياري | تشغيل Claude Sonnet 4.6 / 5.5 وبقية النماذج عبر OpenRouter |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | موصى به للإنتاج | رابط **REST** (`https://...upstash.io`) وتوكنه للحدود الموزّعة (أو `KV_REST_API_*` تلقائياً من Vercel Marketplace) |
| `VERCEL_TOKEN` | اختياري | استدعاءات Vercel API المباشرة |
| `TOKEN_ENCRYPTION_KEY` | **إلزامي** | مفتاح تشفير AES-256-GCM (≥16 حرفاً) لصيغة `v1:iv:tag:ct` — بدونه تُرفض مسارات الموصّلات |
| `ADMIN_USER_IDS` | للمشرفين | معرّفات مفصولة بفواصل لبوابات الإدارة (`/api/vercel`، `?deep=true`، `/api/health/subsystems`) |
| `CRON_SECRET` / `SENTINEL_SECRET` | اختياري (للمراقبة والتصريف) | سرّان متكافئان: يحميان `POST /api/agent/queue/drain` (تصريف كامل) و`GET /api/health/subsystems`، ويقرأ Sentinel أحدهما كسر GitHub Actions. غيابهما = no-op صادق لا نجاح وهمي |
| أزواج OAuth الخمسة | اختياري | `GOOGLE_CLIENT_ID/SECRET` · `GITHUB_CLIENT_ID/SECRET` · `NOTION_CLIENT_ID/SECRET` · `LINEAR_CLIENT_ID/SECRET` · `DROPBOX_CLIENT_ID/SECRET` — القيم في لوحة Vercel فقط، وكل callback في `docs/*-connector-setup.md` |
| `NEXT_PUBLIC_SITE_URL` | اختياري | `metadataBase` للروابط القانونية (الافتراضي `https://celasay.vercel.app`) |

### تهيئة Supabase

تحتوي `supabase/migrations/` على **أربعة وعشرون ملف ترحيل**: توثّق اللقطة التاريخية 16 على `yqzhgogmtscoqejuxplv` ثم سُجّل `purge_preview` هناك بالإصدار `20261213070932`. ترحيلات `20261215000000_personal_workspace.sql` و`20261216000000_semantic_probe_daily_permissions.sql` و`20261217300000_drive_file_index.sql` (فهرس Drive الدلالي، جلسة 2026-12-19) غير مطبّقة على اللقطة `yqzh`، وكذلك `20261221000000_account_entitlements.sql` غير موجود هناك (بينما قِيس `account_entitlements` مطبّقًا باستعلام المالك على الإنتاج `fjvwinhmqrgpegcpkwwb` في 2026-12-21)؛ ويُضاف هنا الترحيل الثاني والعشرون `20261222000000_workspace_quotas.sql` (سقف حصة تراكمي غير دوري لكل حساب في شريحة 2A)؛ ويُضاف هنا الترحيل الثالث والعشرون `20261224000000_workspace_quota_reservations.sql` (دفتر حجوزات الحصص وعقد الاسترداد/التحرير المتماثل G4) — ملف محلي لم يُطبَّق على أي مشروع حي بعد — وبعد دمج PR #274 قاس المالك باستعلام قراءة فقط واحد (14 بندًا مطابقة) في SQL Editor يوم 2026-12-22 تسجيله في `schema_migrations` وتطبيقه على مشروع الإنتاج `fjvwinhmqrgpegcpkwwb` (مطبّق من أصل 22 ملفًا هناك بحسب `supabase_production_live`، وRLS مفعّل بصفر سياسات ومنح `service_role` وحدها بلا `DELETE` و`EXECUTE` للدالة `security invoker` لـ`service_role` وحدها)، بينما تبقى اللقطة `yqzh` عند 16 مطبّقة و6 معلّقة بالاسم ولا يوجد على اللقطة `workspace_quotas`؛ ويُضاف الترحيل الرابع والعشرون `20261226000000_workspace_quota_provisioning.sql` (سياسة سقف واحدة `quota_policy` ودالة `ensure_workspace_quota` لبذر الحصة عند أول استخدام) — ملف في المستودع وحده جلسة 2026-12-26، ووجوده لا يثبت تطبيقه على `fjv`. فصلُ اللقطة عن الإنتاج مقصود، ولا يثبت الثاني صلاحيات العرض هناك. [دليل التفعيل](docs/TENANT-ROLLOUT-AR.md). اثنان منها (`20261203145012_harden_rls_and_owner_token.sql` و`20261208000328_fix_rows_today_revoke.sql`) **مستعادان بايتًا ببايت** من `supabase_migrations.schema_migrations` بعد أن طُبِّقا يدويًا بلا ملف — وهما يغلقان فجوة RLS/تصاريح كانت تجعل أي مشروع جديد يُبنى من الشجرة بلا تصلّب. والباقي موثّق: `claim_idempotency` منذ 2026-12-06 بجدول `session_op_idempotency` وتوقيع `sync_owned_session` ذي 8 معاملات، ثم `retention_policy` (`20261206185216`) الذي أضاف `purge_expired_data` و`purge_owner_data` بصلاحية `service_role` وحدها، ثم `purge_user_data` (`20261207092035`)، ثم `response_cache` (الذاكرة الدلالية `vector(128)` + فهرس HNSW + `match_response_cache` بعتبة 0.92)، و`offline_agent_queue` (سحب ذرّي + إعادة جدولة)، وإغلاق صلاحيات الدوال العامة، و`semantic_probe_samples`. أما `purge_preview` فيضيف دالتي preview/execute للمحو المحكوم بلا جدول جديد، ويبقى `PURGE_OPS_ENABLED=false`. **تنبيه قائم:** بيانات التطبيق السابق تخص المشروع أعلاه، بينما مصادقة الإنتاج على مشروع آخر — انظر `docs/ENV-MATRIX.md` §12-ب.

الترحيل الثالث عشر `20261212000000_semantic_probe_samples.sql` (عينات قياس الكاش الدلالي: أرقام وبصمات فقط، بلا نصوص ولا معرّف مستخدم) طُبّق حيًا 2026-12-07، وجدولته `celasay-semantic-probe-purge` (03:45 UTC) تُفرّغ ما تجاوز 30 يومًا. الترحيل الرابع عشر `20261213000000_function_public_execute.sql` أغلق ثقبًا حقيقيًا كشفه القياس الحي: **default privileges في Supabase تمنح `anon` و`authenticated` صلاحية `EXECUTE` على كل دالة جديدة في `public`**، فبقيت `semantic_probe_rows_today` و`match_response_cache` قابلتين للاستدعاء رغم أن الترحيل السابق «سحب» الصلاحية (من الدور الخطأ). بعد الإصلاح: `anon_exec = false` و`auth_exec = false` و`svc_exec = true` على الدوال الثلاث (مُقاس). لم يكن هناك تسريب — الجداول محميّة بـ `revoke` + RLS بصفر سياسات، ونداء `anon` يفشل بـ `42501` — لكن الصلاحية التي لم نمنحها لا يجوز أن تبقى مفتوحة. الحارس الدائم: `tests/migrationOwnership.test.ts`.

تنبيه تشغيلي عند إعادة التطبيق من نسخة عمل جديدة: نفّذ `supabase link --project-ref <ref>` أولاً، وإلا استهدف CLI قاعدة Docker المحلية (`Target: local stack`) وأظهر نجاحاً دون لمس السحابة. **حذف بيانات المستخدم («احذف بياناتي»):** مسار `POST /api/supabase/purge` خلف `requireUser`،
بخطوتين (رمز تأكيد موقّع بمهلة 60 ثانية ثم تنفيذ)، وبحدّ **2 محاولات/ساعة/مستخدم**، وبفحص
نفس-الأصل (CSRF) قبل الحدّ. الزرّ في الإعدادات معطّل حتى يُكتب فعل الحذف بيد المستخدم.
التفاصيل والحدود الصريحة (لا يحذف حساب Auth ولا بيانات المتصفح ولا يُبطل OAuth لدى المزوّد):
[`docs/DATA-RETENTION.md`](docs/DATA-RETENTION.md) §3-ب. **لم يُستدعَ الحذف على بيانات إنتاج
فعلية بعد** — الدليل المختبَر محلي على PGlite عبر `tests/purgeUserData.test.ts`. لمشروع جديد طبّق ملفات الترحيل بالترتيب عبر `npx supabase db push` أو SQL Editor.

### تهيئة Upstash Redis

لا يحتاج التطبيق أي Schema داخل Redis — مكتبة `@upstash/ratelimit` تنشئ مفاتيحها تلقائياً تحت البادئة `celasay:rl:*`:

1. **عبر Vercel Marketplace (الأسهل):** من مشروع Vercel → **Storage / Marketplace → Upstash (Redis)** → أنشئ قاعدة **Free** بالاسم الموصى به **`celasay-ratelimit`** في **`us-east-1`** واربطها بالمشروع لبيئتي Production وPreview. يدعم التطبيق متغيرات `KV_REST_API_*` و`UPSTASH_REDIS_REST_*` التي يحقنها Vercel تلقائياً.
2. **يدوياً من Upstash Console:** أنشئ قاعدة Redis: الاسم **`celasay-ratelimit`**، الإقليم الأساسي **`us-east-1` (AWS — نفس إقليم Supabase `yqzhgogmtscoqejuxplv` وVercel `iad1`)**، **بدون Read Regions** (النافذة المنزلقة أحادية الإقليم تكفي ولا تحتاج نسخ قراءة) → من قسم **REST API** انسخ `UPSTASH_REDIS_REST_URL` (يبدأ بـ `https://`، **وليس** `rediss://`) و`UPSTASH_REDIS_REST_TOKEN` إلى Vercel Environment Variables.
3. **التحقق:** بعد النشر افتح `/api/health` وتأكد من `"distributedRateLimit": true`.

### المراقبة: قياس ما بُني (لا «صندوق أسود»)

الميزات المضافة (الذاكرة الدلالية + طابور المهام) تُقاس، ولا تُفترض:

| السطح | الجمهور | المحتوى |
|---|---|---|
| `GET /api/health` | عام (نبضة) | `subsystems`: حالات فقط — `piiGuard`، `semanticMemory`، `offlineQueue`، ومصدر العدّادات (`redis`/`memory`). بلا أعداد ولا أسرار |
| `GET /api/health?deep=true` | مسؤول (`ADMIN_USER_IDS`) | `metrics.cache` (نسبة إصابة/تفويت، إصابات دقيقة ودلالية) + `metrics.queue` (توزيع الحالات، العالقة، أقدم منتظر، توزيع أسباب الفشل، نسبة الاستئناف) + `alerts` |
| `GET /api/health/subsystems` | `CRON_SECRET`/`SENTINEL_SECRET` أو مسؤول | نفس اللقطة الكاملة لـSentinel كل 6 ساعات |

**العتبات** (مصدر واحد في `src/lib/subsystemAlerts.ts`، يقرأها الخادم وSentinel معاً):
مهام فاشلة `≥ 5` ⇒ حرج · مهام عالقة (queued/processing أقدم من 10 دقائق) `≥ 5` ⇒ حرج ·
تراكم منتظرين `≥ 50` ⇒ تحذير · ضغط حصة (`quota ≥ 2`) أو `no-server-provider` ⇒ تحذير ·
نسبة إصابة الكاش `< 10%` بعد `≥ 20` بحثاً ⇒ تحذير «الكاش بلا عائد».

**الصدق قبل الأرقام:** قبل تطبيق الترحيلين 11 و12 تُعلن الحالة `pending-migration` مع
`measured: false` وصفر تنبيهات — أي «لا وجود للقياس» لا «صفر عطل». وعدّادات الكاش محلية
لكل نسخة بلا Redis (نافذة عمر العملية)، وتُجمع عبر 7 أيام متجددة عند تهيئته. التفاصيل
في `docs/KNOWN-LIMITS.md` §7.

---

## السكربتات والتحقق

```bash
npm run dev          # خادم تطوير (0.0.0.0:3000)
npm run build        # بناء إنتاجي (Next 16 Turbopack)
npm run start        # تشغيل البناء الإنتاجي
npm run lint         # ESLint 10 flat config + قواعد React 19
npm run typecheck    # tsc --noEmit (TypeScript 6.0)
npm test             # Vitest 5.1 — العددان (منفَّذ / declared) في كتلة الجاهزية أعلاه فقط
                     # لا تُنسخ هنا: النسخة اليدوية تقادمت ثلاث مرات وكسرت الحارس في كل مرة
                     # تشمل PGlite لترحيلات Postgres والـ RPC الذرية؛ `.each` يُعدّ كل حالة على حدة
                     # الرقمان ليسا تناقضاً: الثاني عدد التصريحات الثابتة في الشجرة
                     # (`it(`/`test(` بلا حلقات) ويقرأه tools/readinessScore.mjs،
                     # والأول ما تطبعه Vitest. الفرق 173 حالة من `it.each` وغيرها.
                     # لا يُستبدل أحدهما بالآخر: نقل الرقم المنفَّذ في خانة المصرَّح
                     # يجعل الحارس يمرّ برقم لا يقيسه هو.
npm run test:coverage # تغطية Vitest (v8) بعتبات حاجبة صريحة: statements 78 · branches 65 · functions 69 · lines 80
npm run test:e2e     # Playwright (Chromium سطح مكتب + جوال، 22 اختباراً): ترويسات الأمان، بوابة الدخول، احتواء XSS في المعاينة
npm run test:postgres # اختياري: عزل Postgres حقيقي محلي (POSTGRES_BIN — يخرج 2 إن غاب، لا 1)
npm run proof:retry   # دليل واحد قابل للمشاركة: إعادة محاولة بعد ضياع الرد ⇒ لا كتابة ثانية (docs/evidence/retry-proof.json)
npm run benchmark     # قياس CELIA المحلي ومقارنة الإنجاز وتعديل الكود بخط الأساس: benchmark-results/report.json
npm run eval:agent    # تقييم حتمي لمخرجات الوكيل: 28 مهمة · 636 تحقّقًا · بلا شبكة (docs/evidence/agent-eval.json)
npm run eval:golden   # حزمة Golden Runner العامة (36 حالة حتمية · مصفوفة أحكام · micro-USD): docs/evidence/golden-public-report.json
npm run eval:benchmarks # معايير 2027 المصغّرة — أمان واسترجاع (28 مهمة · 165 تحققًا · بلا نموذج وبلا شبكة): docs/evidence/benchmark-suite-report.json
npm run eval:agents     # مصغّرات GAIA وτ-bench على حلقة الوكيل (9 مهام · 46 تحققًا · سكربت مُبرمَج بلا مزود): docs/evidence/agent-suite-report.json
npm run eval:swe        # مصغّر SWE-bench المعزول (8 مهام · 31 تحققًا · كاشف فشل←نجاح + عقد رقعة بلا تنفيذ): docs/evidence/swe-suite-report.json
npm run eval:ruler-frames  # مصغّرا RULER وFRAMES (10 مهام · 41 فحصًا · إبرة داخل ميزانية معلنة وسيج نافذة وسلسلة خطوتين واتحاد مصادر): docs/evidence/ruler-frames-report.json
npm run verify:python # مسح بايثون الثابت والأمني السريع (بلا اعتماديات، قراءة فقط)
npm run deploy:plan   # وكيل نشر Vercel الحتمي ببايثون القياسية (plan/status/deploy): docs/DEPLOYMENT-AGENT-AR.md
npm run probe:layers  # قياس طبقات الفهم الحتمية (L1–L5) على نص عربي حقيقي: docs/AI-COMPREHENSION-LAYERS-AR.md
npm run probe:semantic # قياس عتبة الكاش الدلالي 0.92 على 42 زوجاً: docs/SEMANTIC-CACHE-THRESHOLD-AR.md
python3 tools/verify_real.py  # سحر بايثون (v2): تحقق شامل + مسح أمني + --probe-local (صفر نجاح صامت)
node tools/distributedRateLimitProbe.mjs --url https://celasay.vercel.app \
  --path /api/auth/signin --requests 30 --concurrency 5 --expect-limit 20 --yes
                             # إثبات سلوكي أن محدِّد المعدّل يفعل فعلاً (429 + Retry-After)
```

**[CELIA Benchmark Engine](docs/PHASE-8-LOCAL-TASK-COMPLETION-AR.md)**: يشغّل `npm run benchmark` المستويات المحلية الثلاثة على 60 مهمة، منها 12 لتعديل الكود، دون مزوّد خارجي. يقارن CI كل مقياس على حدة مع [خط الأساس](docs/evidence/phase8-local-completion-report.json) ويرفق تقرير JSON. أزمنة التنفيذ للتشخيص فقط.

**CI** (`.github/workflows/ci.yml`):
- مهمة `verify` على مصفوفة **Node 24 و26**: حتمية بالكامل بصفر مفاتيح مزوّدين (`OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `GEMINI_API_KEY` مفرَّغة في كامل الوظيفة) — `npm ci` → `npm audit --audit-level=high` (حالياً **0 ثغرات**) → lint → typecheck → `npm run benchmark` → `npm test` (وعتبات تغطية) → مسح بايثون الثابت + `unittest` → حارس تكرار تقرير جولة Manus → بناء إنتاجي.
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
│       ├── diagnostics/      # GitHub checks/workflows حية للقراءة فقط
│       ├── leaderboard/      # Elo من أصوات Battle الموقعة والمخزنة
│       ├── connectors/google-workspace/ # Gmail draft + Google APIs للقراءة فقط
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

A Celasay AI workspace built with: Next.js 16.5 (Turbopack), React 19.3, Tailwind 4.3, ESLint 10 flat, Vitest 5.1, TypeScript 6.0, Node 24/26. **Real:** mandatory Supabase sign-in on every API route; 2027 models (`gpt-6-luna`, `gemini-3.6-flash`, `claude-sonnet-4-6`/`5-5`) wired end-to-end with conversation history and bounded workspace context; real upstream SSE streaming and `AbortController` stop; true 2-distinct-model Battle when ≥2 providers are configured; atomic `sync_owned_session` Supabase RPC + cross-device cloud restore; opaque-origin zero-network preview (including `/preview-tab` instead of same-origin `blob:`); Upstash Redis distributed rate limiting; DNS-aware SSRF protection with `redirect: 'error'`; strict path/ZIP traversal rejection; zero `npm audit` vulnerabilities. **Bounded fallback:** the built-in deterministic template engine remains explicitly labelled and never enters live Battle rankings. **Live product surfaces:** persisted Battle-vote leaderboard, read-only diagnostics backed by actual workspace/GitHub/health data, and least-privilege Google Workspace APIs (Gmail drafts without send; Calendar/Docs/Sheets/Slides read-only), all gated by authentication, server configuration, and user consent.

<!-- gate-restore-probe -->
