# خطة دمج طبقات LLM · RAG · AI Agent · Agentic AI في celasay

> نوع المستند: خطة تنفيذية (تفسيري + مرجعي). **الحالة: منفّذة كوديًا خلف أعلام مطفأة افتراضيًا (2026-12-30، بقرار مالك «نفذهم»)؛ التفعيل الإنتاجي وقرارات المادة 7 في §5 ما زالت منفصلة وغير منفّذة.**
> التاريخ: 2026-12-30 · الفرع: `arena/07ef771d-celasay` · الأساس: `68394ef`.
> المدخل: الصورة العربية التي أرسلها المالك والتي تفرّق بين أربع طبقات:
> «LLM بيتكلم ← RAG بيتكلم بمعلومات من عندك ← Agent بينفّذ ← Agentic AI بيدير فريق كامل من Agent».
> المرجع الحاكم: [`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md) ·
> [`AGENTS.md`](../AGENTS.md) · [`docs/AGENT-SYSTEM-REVIEW-2027.md`](AGENT-SYSTEM-REVIEW-2027.md) ·
> [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md).

## 0) الحكم الصادق قبل أي خطة

الطبقات الأربع **ليست غائبة** من celasay؛ الموجود منها أربع نوى حقيقية، لكن
اثنتين منها ما زالتا **جزئيتين أو ظليتين**، والخلط بينها هو ما يمنع انتقال النظام
من «شات بقدرات» إلى «نظام وكيل منضبط»:

| الطبقة في الصورة | المقابل في الشجرة | الحكم |
|---|---|---|
| LLM — «العقل، يولّد الرد» | `llmTransport.ts` · `models.ts` · `adaptiveRouter.ts` · `runExternalLLM` / `streamExternalLLM` | **موجودة**، بلا أوزان محلية (الاستدلال عند المزوّد) |
| RAG — «يجيب من مستنداتك» | `repoRetrieval.ts` (معجمي بالجذع) + `driveIndex.ts` / `semanticMemory.ts` (pgvector، 128 بُعدًا) | **جزئية**: Drive فقط، مقتطف واحد 800 حرف لكل ملف، بلا استناد إلزامي |
| AI Agent — «ينفّذ بأدوات ويراقب» | `runAgentLoop` · `LOOP_TOOLS` (8 أدوات) · `planVerifier` · `makerChecker` · `verifyGeneratedFiles` | **جزئية**: الأدوات كلها `READ_ONLY`، والكتابة في مغلّف `files` النهائي فقط |
| Agentic AI — «يدير فريقًا بحالة مشتركة» | `council.ts` · `runCouncil` · `taskLifecycle.ts` · `taskState.ts` · `taskDossier.ts` | **جزئية وظلية**: المجلس استشاري بلا كتابة، ودورة الحياة `shadow` بلا سلطة `RUNNING` |

الخلاصة: **لا نبني الطبقات الأربع من الصفر.** الخطة هي ترقية أربع فجوات مقيسة
بترتيب اعتمادياتها، كل موجة خلف علم مطفأ افتراضيًا، وبوابة قابلة لإعادة الإنتاج،
وبلا لمس الإنتاج أو الترحيلات الحية أو نطاقات OAuth إلا بقرار مالك.

## 1) المبادئ الحاكمة لهذه الخطة

1. **صدق التسمية:** ما لم يُفعَّل ويُقَس يُوسَم `shadow` أو `غير مهيأ`، ولا يُقال
   عنه «يعمل» (قاعدة `docs/DOC-STYLE.md` و[`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md) المادة 6).
2. **الفشل المغلق والرجوع:** كل موجة تضيف علمًا معطّلًا افتراضيًا (`off`)،
   وتبقي المسار الحالي هو المسار الافتراضي حتى يجتاز القياس، فيكون الرجوع إطفاءً لا إلغاءً.
3. **لا أفعال حصرية بالمالك دون إذن:** تطبيق ترحيل حي، توسيع نطاق OAuth، منح
   صلاحية كتابة جديدة لموصّل، تعديل Secrets/Vercel/Rulesets، أو تغيير سياسة
   الاحتفاظ — كلها محجوبة بالمادة 7.
4. **صفر اعتماديات جديدة تحت قيد $0:** تُبنى الترقيات على حزم المشروع القائمة
   وعلى مزوّد النموذج الحالي؛ لا مكتبة تضمين خارجية ولا خدمة متجهات جديدة.
5. **القياس قبل التفعيل:** كل موجة تضيف حالات إلى المعايير القائمة
   (`eval:retrieval:check`، `eval:agent`، `eval:golden`) ولا تُعلن نجاحًا بدل اختبار.
6. **الحدود المعلنة:** Vercel Serverless بـ `maxDuration = 60`؛ لا shell ولا
   متصفح وكيل ولا تنفيذ كود غير موثوق في هذه البيئة (انظر
   [`docs/TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md`](TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md)
   و[`docs/AGENT-SYSTEM-REVIEW-2027.md`](AGENT-SYSTEM-REVIEW-2027.md) §2).

## 2) خريطة الفجوات بالتفصيل

### 2.1 LLM — «يتكلم»: النقل جاهز، وميزانية التكلفة غير موصولة بالتشغيل

**الموجود:** `src/lib/llmTransport.ts` قناة نقل واحدة للدور الواحد وحلقة الأدوات
(ترويسات، `samplingFields`، `MAX_OUTPUT_TOKENS = 8_192`، إعادة محاولة توافقية عند
400، `onUsage` يعيد `inputTokens`/`outputTokens`)؛ `src/lib/models.ts` يوفّر
`MODEL_CAPABILITIES` و`estimateMessagesTokens` و`estimateTokensCostMicroUsd`
وبطاقة أسعار مرجعية `ref-tier-v1` مع `evaluateRateCardFreshness`؛
`src/lib/adaptiveRouter.ts` يوفّر `planAdaptiveRouting` بوضعَي `shadow`/`canary`
وسجلّ نتائج تجريبي؛ `src/lib/contextBuilder.ts` يحزم السياق ضمن ميزانية
`FF_CONTEXT_ENGINE_V2` (مطفأ افتراضيًا).

**الفجوة المقيسة:** `estimateTokensCostMicroUsd` يُستخدم في `models.ts` و`goldenRunner.ts`
ولا يُجمَع في سجلّ تكلفة لكل تشغيل داخل `runAgentLoop`؛ ومع ذلك يمرّ كل نداء عبر
`onUsage` في الحلقة (`totalInputTokens` / `totalOutputTokens`). نتيجة ذلك: لا سقف
إنفاق ديناميكي لكل مهمة ولا ربط بين قرار التوجيه والتكلفة الفعلية، رغم أن
اللبنات موجودة.

**القرار:** لا تغيير في `llmTransport.ts` ولا في عقد النموذج؛ ربط الحساب القائم
بالتشغيل وتمكين التوجيه التكيفي تدريجيًا (انظر الموجة 1).

### 2.2 RAG — «يتكلم بمعلومات من عندك»: معجمي محلي + دلالي Drive فقط

**الموجود:** مساران منفصلان لا يلتقيان:
- **معجمي:** `src/lib/cells/search.ts` → `src/lib/repoRetrieval.ts` (`rankFiles` /
  `selectRelevantFiles` بتطبيع وجذور عربية، بلا مرادفات؛ خط أساسه المقيس 29/30
  `hit@12` في `docs/KNOWN-LIMITS.md` §4).
- **دلالي:** `src/lib/driveIndex.ts` فوق `supabase/migrations/20261217000000_drive_file_index.sql`
  (جدول `drive_file_index` بـ`vector(128)` وفهرس HNSW و`match_drive_files`)،
  ويستدعي `computeLocalEmbedding` من `src/lib/semanticMemory.ts` — تضمين
  Feature Hashing محلي حتمي بـ128 بُعدًا، لا تضمين عصبي. تظهر أداة
  `search_drive_index` في `LOOP_TOOLS` فقط إذا حُقنت قدرة `driveSearch` من الخادم
  بمعرّف المستخدم الموثّق، وتُفعّل بـ`DRIVE_INDEX_ENABLED`.

**الفجوات المقيسة:**
- **تغطية المصادر:** الفهرس يشمل ملفات مجلد عمل التطبيق في Drive فقط؛ نطاقا
  `drive.file` و`drive.metadata.readonly` لا يريان «درايف المستخدم كله»،
  والموصّلات الأخرى (Dropbox / Notion / Linear / GitHub / Google Workspace)
  لا تُدخل في الاسترجاع تلقائيًا.
- **التقطيع:** صفّ واحد لكل ملف، ومقتطف مموّه بـ`piiGuard` مقتطع عند 800 حرف
  (`buildSafeExcerpt`)؛ لا تقسيم إلى مقاطع ولا ترتيب مقطع داخل ملف طويل.
- **الاستناد وعدم اليقين:** لا تُرفق الإجابة بمصادر مُلزِمة، ولا يُفحص أن الادعاء
  مدعوم بالمقاطع المسترجعة. `src/lib/uncertainty.ts` («تصنيف عدم اليقين»)
  و`evidenceDecision` موجودان لكن **خاملان/استشاريان** في مسار الحلقة، وهذا هو
  المقابل الهندسي لجملة الصورة «مش مضمونة 100%».
- **النشر:** الترحيل طُبّق على مشروع التطوير `yqzh` وبانتظار تطبيقه على الإنتاج
  `fjv` بقرار مالك؛ حتى ذلك الحين يعيد المسار `available: false` بصدق.

**القرار:** توحيد واجهة استرجاع هجينة فوق المسارين القائمين، ثم إضافة الاستناد
وصيغة «لا دليل كافٍ» كطبقة استشارية قبل أي تفكير في جعلها ملزمة (الموجة 2).

### 2.3 AI Agent — «ينفّذ»: حلقة محكومة بأدوات قراءة فقط

**الموجود:** `runAgentLoop` في `src/lib/agentEngine.ts` تنفّذ دورة
Plan ← Execute ← Verify ← Fix بسقف `LOOP_MAX_STEPS = 5` وميزانية
`LOOP_BUDGET_MS = 45_000` و`MAX_RETRIES_PER_STEP = 1` وكاشف حلقات ببصمة
`canonicalJson`؛ التحميل الكسول للمخططات عبر `inspect_tool`؛ `validateToolArgs`
و`LOOP_TOOL_CONTRACTS` المشتقة من `LOOP_TOOLS`؛ فحص `verifyGeneratedFiles`
للمخرجات؛ بوابتا `planVerifier` و`makerChecker`؛ و`src/lib/pcp/catalog.ts` الذي
يعلن وحدات PCP 0.5 المتاحة والقابلة للمنح والعمليات المستبعدة دائمًا.

**الفجوة المقيسة:** كل أدوات `LOOP_TOOLS` الثمانية `permission: READ_ONLY`
و`effect` قراءة/قراءة خارجية؛ الكتابة تتم خارج الحلقة في مغلّف `files` النهائي.
إذن «الوكيل ينفّذ» اليوم يعني **يولّد ملفات في مساحة العمل ويقرأ مصادر محددة**،
لا يستدعي واجهات كتابة أو أوامر أو موصلات ذات أثر خارجي. وأي توسيع إلى تنفيذ
خارجي يصطدم بثلاث بوابات معلنة: عزل التنفيذ،dry-run قبل الأثر، وتراجع/سجل تدقيق
(انظر `docs/AGENT-SYSTEM-REVIEW-2027.md` §5 و`TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md`).

**القرار:** توسيع «التنفيذ» عبر عقد أدوات مرخّصة وموافقة صريحة، لا عبر فتح shell
أو منح موصلات صلاحية كتابة (الموجة 3).

### 2.4 Agentic AI — «يدير فريقًا كاملًا»: مجلس استشاري ودورة حياة ظلية

**الموجود:** `src/lib/council.ts` يعرّف ثلاثة مقاعد (`architect` / `auditor` /
`designer`) ببريفات مختلفة وحسمًا حتميًا بالوسوم، وتشغيلًا متوازيًا
(`Promise.allSettled`) مع «رأي قالبي موسوم `simulated`» عند فشل مقعد؛
`runCouncil` في `agentEngine.ts` لا يكتب ملفات. `src/lib/taskLifecycle.ts` يوفّر
آلة حالة (`TASK_STATES`) وأحداثًا مربوطة ببصمات وموافقات بـTTL وتدقيقًا وسجلّ
استعادة؛ `src/lib/taskState.ts` و`src/lib/taskDossier.ts` يوفّران حالة المهمة
وملفّها. `src/app/api/agent/queue/drain/route.ts` يوفّر طابورًا مؤجّلًا ذرّيًا.

**الفجوة المقيسة:** `runAgentLoop` يستدعي `buildShadowTaskLifecycle` ويكتب حرفيًا
في `terminalOutput`: «`non-executing — no RUNNING authority`»؛ و`evidenceDecision`
و`intentAlignment` استشاريان «`advisory — no enforcement`». أي أن «الحالة المشتركة
للمهمة» و«التقييم المستمر» و«إعادة التخطيط عند تغيّر الطريق» موجودة كـ**تصميم
وإسقاط ظلي** لا كمنسّق يُلزم الوكلاء الفرعيين. كذلك لا يوجد بروتوكول A2A ولا
تقييم مستقل للمخرجات ولا مراقب انحراف عن الهدف
(`docs/AGENT-SYSTEM-REVIEW-2027.md` §4–5).

**القرار:** ترقية المجلس من «استشارة كلامية» إلى «منسّق بمهام مفوَّضة وحالة
ملزمة»، وإخراج `taskLifecycle` من الظل بعد فصل تخزين الأحداث عن تنفيذ الحلقة
(الموجة 4).

## 3) خطة التنفيذ على أربع موجات

> كل موجة = PR مستقل على الفرع الحالي فقط (المادة 1)، بلا تبديل فرع، وبلا شحن
> تلقائي قبل اجتياز البوابات. أسماء الأعلام أدناه **مقترحة** وليست موجودة اليوم؛
> لا تُضاف إلى `docs/ENV-MATRIX.md` إلا عند تنفيذها فعليًا.

### الموجة 1 — تثبيت طبقة LLM: ربط التكلفة بالتشغيل

| البند | التفصيل |
|---|---|
| الهدف | جعل تكلفة كل دورة مرئية ومحدودة بالبيانات الموجودة، بلا تغيير سلوك النموذج |
| الملفات | `src/lib/agentEngine.ts` (حيث يُجمَع `totalInputTokens`/`totalOutputTokens` ويُستدعى `planAdaptiveRouting`) · `src/lib/models.ts` (`estimateTokensCostMicroUsd`، `evaluateRateCardFreshness`) · `src/lib/agentMetrics.ts` |
| التغيير | 1) حساب `estimatedCostMicroUsd` من `usage` الفعلي لكل تشغيل مع وسم `rateCardStatus` (fresh/stale)؛ 2) حقل `cost` في نتيجة الحلقة وسجلّ `agent-context`؛ 3) سقف تكلفة اختياري يوقف خطوات الأدوات قبل تجاوز الميزانية برمز صادق `loop-cost-cap`؛ 4) تمكين توجيه `adaptiveRouter` بوضع `shadow` أولًا ثم `canary` بقياس مقارن |
| الاختبارات | `tests/agentLoop.test.ts` · `tests/adaptiveRouter.test.ts` · حالة جديدة لانتهاء الميزانية برمز معلن |
| بوابة الخروج | `npm run gate -- --fast` · `npx vitest run tests/agentLoop.test.ts tests/adaptiveRouter.test.ts` · لا انحدار في `npm run eval:agent` |
| الرجوع | إطفاء علم السقف / إعادة `adaptiveRouter` إلى `shadow` |

### الموجة 2 — ترقية RAG: استرجاع هجين بمقاطع واستناد

| البند | التفصيل |
|---|---|
| الهدف | توحيد «معلوماتك» في واجهة استرجاع واحدة قابلة للقياس، مع إعلان حدّ اليقين |
| الملفات الجديدة | `src/lib/unifiedRetrieval.ts` (واجهة `retrieve(query, scope)` تدمج `repoRetrieval` و`driveIndex`) · `src/lib/chunking.ts` (تقسيم معلَّم يحفظ الحدود ويمرّ بـ`piiGuard` قبل التضمين) |
| الملفات القائمة | `src/lib/driveIndex.ts` · `src/lib/repoRetrieval.ts` · `src/lib/semanticMemory.ts` · `src/lib/agentEngine.ts` (`LOOP_TOOLS`) · `src/lib/uncertainty.ts` · `supabase/migrations/` (ترحيل جديد **لا يُطبَّق حيًا** دون إذن مالك) |
| التغيير | 1) تقطيع المحتوى إلى مقاطع بحدود معلنة مع `sourceId`/`chunkIndex` بدل مقتطف 800 حرف واحد؛ 2) دمج درجة الجذع المعجمي + درجة التشابه الدلالي بوزن معلن وتثبيت كسر التعادل؛ 3) إرفاق `citations` (اسم الملف/المقطع/الرابط + التشابه) بنتيجة الاسترجاع لا بالنص الحر؛ 4) تفعيل `uncertainty.ts` استشاريًا لإصدار وسم `insufficient-evidence` عند غياب مقاطع فوق العتبة؛ 5) توسيع `tests/retrievalEval.test.ts` بمجموعة إعادة صياغة/nفي عربية تقيس `recall@k` و`groundedness` بدل `hit@12` وحده |
| التبعية | المالك يطبّق ترحيل `20261217000000` على الإنتاج `fjv` ويضبط `DRIVE_INDEX_ENABLED`؛ توسيع النطاقات أو فهرسة مصادر جديدة (**المادة 7.4**) قرار منفصل |
| بوابة الخروج | `npm run eval:retrieval:check` (لا انحدار عن 29/30) + معيار الاستناد الجديد · `npm run artefacts:check` (تحديث بصمات المستندات) · `npm run gate -- --fast` |
| الرجوع | علم `FF_UNIFIED_RETRIEVAL=off` يعيد `search_drive_index` و`repoRetrieval` إلى مساريهما الحاليين |

### الموجة 3 — ترقية AI Agent: تنفيذ مرخّص ببوابة موافقة

| البند | التفصيل |
|---|---|
| الهدف | السماح بأدوات ذات أثر محدود ومراجَع داخل الحلقة، دون فتح تنفيذ حر |
| الملفات | `src/lib/agentEngine.ts` (`LOOP_TOOLS`، `LOOP_TOOL_CONTRACTS`، `runAgentLoop`) · `src/lib/makerChecker.ts` · `src/lib/planVerifier.ts` · `src/lib/toolGuard.ts` · `src/lib/pcp/catalog.ts` · `src/lib/pcp/dispatch.ts` · `src/lib/executionProof.ts` |
| التغيير | 1) فئة أدوات جديدة بـ`effect: 'write'` و`requiresApproval: true` و`reversible` معلن (مع تعديل اشتقاق `LOOP_TOOL_CONTRACTS` الذي يثبّت اليوم `permission: 'READ_ONLY'` لكل الأدوات)، تُقدَّم كـ**dry-run** أولًا ثم تُصدَّق عبر `planVerifier` + `makerChecker`؛ 2) كل عملية تمرّ في سجلّ إثبات مربوط بـ`traceId` ولقطة الحالة (`snapshotHash`)؛ 3) أولى الأدوات المرخّصة هي **كتابة ملف داخل مساحة العمل الحالية فقط** (بلا شبكة وبلا أوامر)، ثم عمليات PCP read-only مُوسَّعة كجسر؛ 4) تنفيذ فعلي لأي أثر خارجي (موصل/بريد/نشر) يبقى محجوبًا حتى استكمال شروط العزل الموثّقة في `TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md` §2 |
| الاختبارات | `tests/agentLoop.test.ts` · `tests/agentMakerChecker.test.ts` · `tests/agentLoopPlanCard.test.ts` · حالة رفض dry-run وحالة فشل التحقق بعد التطبيق |
| بوابة الخروج | `npm run gate:cvab` · `npm run eval:agent` · `npm run proof:verify` · `npm run gate -- --fast` |
| الرجوع | علم `FF_EXEC_TOOLS=off` يُخفي الأدوات ذات الأثر من فهرس `LOOP_TOOLS` ويعيد الحلقة إلى `READ_ONLY` |

### الموجة 4 — ترقية Agentic AI: منسّق بحالة مهمة ملزمة وإعادة تخطيط

| البند | التفصيل |
|---|---|
| الهدف | تحويل «المجلس + دورة الحياة الظلية» إلى تنسيق متعدد الوكلاء بحالة مشتركة وتقييم مستمر وإعادة تخطيط محدودة |
| الملفات | `src/lib/council.ts` · `src/lib/taskLifecycle.ts` · `src/lib/taskState.ts` · `src/lib/taskDossier.ts` · `src/lib/agentEngine.ts` · `src/app/api/agent/route.ts` · `src/lib/autonomyPanel.ts` |
| التغيير | 1) تقسيم مقاعد المجلس إلى أدوار تشغيلية (Planner / Executor / Verifier) بمهام مفوَّضة بصيغة عقد، بدل ثلاث آراء متوازية بلا كتابة؛ 2) إخراج `taskLifecycle` من الظل تدريجيًا: تخزين الأحداث وربطها بـ`taskDossier`، ثم منح حالة `RUNNING` فقط بعد إثبات الربط بالتشغيل الفعلي (لا `'shadow'` ولا `'simulated'` كأدلة تنفيذ)؛ 3) تقييم تقدّم حتمي بعد كل خطوة (أهداف محقَّقة / متبقية / انحراف عقد) يُغذّي إعادة تخطيط واحدة ضمن `LOOP_MAX_STEPS` و`LOOP_BUDGET_MS` نفسهما؛ 4) عند عدم تحسّن التقدّم أو بلوغ السقف: إيقاف صريح برمز معلن وتحويل إلى الإنسان بدل إعادة محاولة بلا نهاية؛ 5) الخطوة اللاحقة (منفصلة): بروتوكول A2A فوق PCP 0.5 بصلاحيات مقيدة |
| الاختبارات | `tests/council.test.ts` · `tests/taskLifecycle.test.ts` · `tests/evals/taskDossierBenchmark.test.ts` · `tests/agentEval.test.ts` |
| بوابة الخروج | `npm run eval:agents` · `npm run eval:golden` · `npm run gate -- --fast` · لا يُفعّل `enforce` إلا بقرار مالك منفصل |
| الرجوع | علم `FF_ORCHESTRATOR=off` يعيد `runCouncil` الاستشاري و`buildShadowTaskLifecycle` كما هما اليوم |

## 4) الترتيب والاعتماديات

```text
الموجة 1 (LLM: تكلفة/توجيه)
        │  usage + ميزانية موثوقة
        ▼
الموجة 2 (RAG: استناد + مقاطع)  ──►  قرار مالك: ترحيل الإنتاج / DRIVE_INDEX_ENABLED
        │  مصادر مُستندة تُغذّي التخطيط
        ▼
الموجة 3 (Agent: أدوات مرخّصة)  ──►  شروط العزل + dry-run + تدقيق
        │  أثر قابل للتحقق
        ▼
الموجة 4 (Agentic: منسّق + حالة ملزمة)
```

لا موجة تبدأ قبل بوابة خروج سابقتها. لا تُدمج أي موجة في `main` بلا موافقة مالك
صريحة (المادة 1.2 و7.1). كل موجة تُجرَّب أولًا بعلمها مطفأً ثم بـ`shadow` ثم
`canary`، ولا ينتقل `shadow` إلى `enforce` إلا بقياس منفصل وقرار مالك.

## 5) قرارات حصرية بالمالك (مادة 7)

| # | القرار | لماذا لا يتخذه الوكيل |
|---|---|---|
| 1 | تطبيق `20261217000000_drive_file_index.sql` (وإضافة ترحيل المقاطع) على مشروع الإنتاج `fjv` | تطبيق ترحيل حي — المادة 7.2 |
| 2 | ضبط `DRIVE_INDEX_ENABLED` وتفعيل `FF_CONTEXT_ENGINE_V2` بعد قياس | تغيير إعدادات بيئة إنتاجية — المادة 7.3 |
| 3 | توسيع نطاق OAuth (مثل `drive.file` ← `drive.readonly`) أو فهرسة Dropbox/Notion/Gmail | توسيع نطاق/صلاحية موصل — المادة 7.4 |
| 4 | السماح بأول أثر خارجي للوكيل، أو تشغيل مهمة خلفية مجدولة جديدة | إرسال إلى طرف ثالث / مجدولات — المادة 7.5 و7.6 |
| 5 | رفع أي طبقة من `shadow` إلى `enforce`، أو اعتماد عزل تنفيذ كود غير موثوق | بوابة أثر وسياسة أمان — المادة 6 و7 |

## 6) ما لا تفعله هذه الخطة صراحةً

- لا تضيف أوزانًا محلية أو تضمينًا عصبيًا مدفوعًا؛ التضمين يبقى حتميًا بـ128 بُعدًا
  ما لم يصدر قرار مالك بعقد وتكلفة جديدين.
- لا تفتح shell أو متصفحًا آليًا أو تنفيذ كود مولّد داخل Serverless
  (`docs/AGENT-SYSTEM-REVIEW-2027.md` §2، `TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md` §2).
- لا تمنح الوكيل صلاحيات المالك: لا دمج، لا نشر، لا ترحيل، لا إرسال بريد، لا تعديل أسرار.
- لا تدّعي «إجابة مضمونة 100%»؛ هدف RAG هو استناد قابل للفحص ووسم صريح عند
  غياب الدليل، وهو ما يطابق تحفّظ الصورة نفسها.

## 7) أوامر التحقق المرجعية

تُشغَّل من جذر المستودع بعد `npm ci` (درس `docs/EXECUTION-PLAN-FROM-HERE-AR.md` §1):

```sh
npm run gate -- --fast
npm run eval:retrieval:check
npm run eval:agent
npm run eval:golden
npm run artefacts:check
python3 tools/env_matrix_audit.py
```

الأوامر أعلاه موجودة في `package.json` أو `tools/` ومُجرَّبة في هذه الشجرة؛ أي
أمر جديد تُضيفه موجة ما يُوثَّق بعد تشغيله لا قبله.

## 8) المراجع

- [`docs/AGENT-SYSTEM-REVIEW-2027.md`](AGENT-SYSTEM-REVIEW-2027.md) — جرد آلي لـ58 مكوّنًا
- [`docs/AI-COMPREHENSION-LAYERS-AR.md`](AI-COMPREHENSION-LAYERS-AR.md) — طبقات L1–L5 المقاسة
- [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md) §4 و§6 — حدود الاسترجاع والتقييم
- [`docs/TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md`](TASK-DOSSIER-TRUSTED-RUNNER-DESIGN-AR.md) — شروط العزل وبوابة الأثر
- [`docs/GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md`](GOOGLE-DRIVE-METADATA-SCOPE-PLAN-AR.md) — حدود نطاق Drive وقرار المالك
- [`supabase/migrations/20261217000000_drive_file_index.sql`](../supabase/migrations/20261217000000_drive_file_index.sql) — مخطط `drive_file_index`

## 9) سجل التنفيذ — 2026-12-30 (بقرار المالك «نفذهم»)

نُفّذت الموجات الأربع كوديًا على الفرع الحالي، كلٌّ خلف علم مطفأ افتراضيًا
(`off` = السلوك السابق حرفيًا). لم يُطبَّق أي ترحيل حي، ولم تُضبط أي بيئة
إنتاج، ولم يُوسَّع أي نطاق OAuth، ولم يحدث أي أثر خارجي جديد.

| الموجة | ما نُفّذ | الاختبار |
|---|---|---|
| 1 — LLM | `src/lib/loopCostBudget.ts`: تكلفة تشغيل من `usage` الفعلي ببطاقة `ref-tier-v1` مع وسم `fresh/stale`، حقل `cost` في `AgentTurnResult`، سطر `· cost:` في السجل، وسقف اختياري (`LOOP_COST_CAP_MICROUSD` أو حقن) يوقف خطوات الأدوات برمز `loop-cost-cap` (+ رمز إثبات `ExecutionReasonCode`) | `tests/loopCostBudget.test.ts` (وحدة + تكامل: إيقاف بالسقف، وبلا قياس ⟵ `null` صراحة) |
| 2 — RAG | `src/lib/chunking.ts` (تقطيع بحدود معلنة، تمويه PII أولًا دائمًا) + `src/lib/unifiedRetrieval.ts` (دمج معجمي/دلالي بوزن `0.5` معلن، كسر تعادل حتمي، استناد بنيوي، أولوية Drive الدلالية محفوظة)؛ وصل داخل أداة `search_drive_index` القائمة؛ ما دون عتبة الدليل لا يُستشهد به أبدًا (إصلاح مقاس أثناء التنفيذ) | `tests/unifiedRetrieval.test.ts` (تقطيع/دمج/قدرات + تكامل العلمين) |
| 3 — Agent | `src/lib/writeToolGate.ts`: عقد `write_workspace_file` (`WRITE_SAFE`، موافقة إلزامية، قابل للتراجع)؛ dry-run بـ`verifyPlan` ثم Maker–Checker على بصمات المحتوى فقط؛ رفض ⟵ `updatedFiles` مفرّغة كليًا؛ إثبات `snapshotHash` مربوط بـ`traceId` | `tests/writeToolGate.test.ts` (بوابات ثلاث + تكامل قبول/رفض/إطفاء) |
| 4 — Agentic | `src/lib/orchestrator.ts`: تفويض المقاعد بأدوار (`planner/verifier/executor`) بعقود «مُنجَز»؛ تقييم تقدّم حتمي (فشلان متتاليان = جمود ⟵ إعادة تخطيط واحدة ثم `loop-stalled`)؛ `buildLinkedTaskLifecycle` في `taskLifecycle.ts` يربط دورة الحياة بملف المهمة ببصمة مُثبتة | `tests/orchestrator.test.ts` (تفويض/تقدم/ربط مرفوض عند الاختلاف + تكامل إعادة التخطيط والتصعيد) |

الأعلام (موثّقة في `docs/ENV-MATRIX.md`): `FF_UNIFIED_RETRIEVAL` ·
`FF_EXEC_TOOLS` · `FF_ORCHESTRATOR` — الثلاثة بقيمة `on` فقط، مطفأة
افتراضيًا؛ و`LOOP_COST_CAP_MICROUSD` بلا سقف افتراضيًا. حقن المتصل في
`AgentLoopOptions` يعلو على البيئة للاختبارات والمستدعين الموثوقين.

**انحرافان معلنان عن صياغة الخطة الأصلية:**

1. **لا حالة `RUNNING`:** آلة حالة `taskLifecycle` بلا RUNNING بتصميم موثّق
   في رأسها (`runnerStatePresent: false`). المُسلَّم بدلها ربطٌ مُثبت البصمة
   بين ملف المهمة ودورة الحياة — سلامة ربط داخل التشغيل، لا سلطة تنفيذ.
2. **لا أداة حلقة تاسعة:** حُرِّكت الموجتان 2 و3 داخل نقاط اختناق قائمة
   (أداة بحث Drive، ومغلّف `files` النهائي) حفاظًا على ثوابت العقود المقاسة
   في `tests/planVerifier.test.ts` و`tests/loopToolsReadOnly.test.ts`.
   وترحيل جدول المقاطع في قاعدة البيانات لم يُكتب: التقطيع يحدث عند
   الاسترجاع فوق المحتوى والمقتطفات القائمة؛ جدول chunk ترحيلٌ مستقبلي
   بقرار مالك (§5).

**ما لم يُنفّذ عمدًا:** تطبيق ترحيل `20261217000000` على الإنتاج `fjv`،
ضبط أي علم في بيئة إنتاجية، توسيع نطاق OAuth أو فهرسة مصادر جديدة، أي أثر
خارجي أول، ورفع `shadow` إلى `enforce` — كلها قرارات المادة 7 في §5 وتحتاج
قرار مالك منفصلًا لكلٍّ منها.
