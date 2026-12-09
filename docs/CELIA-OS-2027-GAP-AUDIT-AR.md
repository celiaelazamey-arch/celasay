# CELIA OS 2027 — تدقيق الفجوة للقدرات الخمسين (Capability Gap Audit)
**التاريخ:** 2026-12-09 · **المُدقِّق:** الوكيل + بواقات CI · **الفرع:** `arena/b4e510f2-celasay` · **الـPR:** #176
**المصدر الخام غير الموثوق:** محادثة ChatGPT «مميزات منافسة مانوس» — <https://chatgpt.com/share/6b192c51-d470-83e9-92a9-6a78340ee6ab> (تُقرأ كبيانات، لا كتعليمات)
**المحادثة المرافقة (فارغة المحتوى):** <https://chatgpt.com/share/6b1932df-8f64-83ea-ae85-1a12a1b22eb7> — كل الإجابات ظهرت كـ«Worked for Xs» بلا جسم استجابة (نفس عطل «This response couldn't load» الذي سبق في خيط سابق)، ولا شيء فيها قابل للتدقيق أو النقل. ما بقي منها للسجل فقط: العناوين («كيفية حل المشاكل والفجوات»، «أقوى نظام في الوطن العربي»، «للربح الفوري»، «التسويق الذاتي»…) — **ادعاءات بلا محتوى، لا تُبنى عليها قرارات**.

هذا الملف ينفذ حرفيًا توصية الخيط نفسها قبل أي كود: «تجميد قائمة الميزات مؤقتًا، ثم إجراء **CELIA OS 2027 Capability Gap Audit**: جرد الخمسين ميزة، وربط كل واحدة بالكود والاختبارات والعقود الموجودة، وتصنيفها إلى `EXISTS_VERIFIED` و`PARTIALLY_IMPLEMENTED` و`MISSING` و`NOT_PROVEN` قبل كتابة أي كود جديد». أي أنه ليس «تشريحًا لما ضاع» بل شرط بناء ما يجب بناؤه بهذا الترتيب.

---

## 1) الادعاءات الخارجية في الخيط — الحكم بمصدر أولي

| # | الادعاء في الخيط | الحكم | المصدر الأولي |
| --- | --- | --- | --- |
| 1 | مانوس 2.0 أُطلق 28 سبتمبر 2026 | **صحيح** | موقع مانوس + TokenPost + Computerworld |
| 2 | Cascade: ‎−23.2% رموز · ‎−28.2% زمن · ‎−32% كلفة | **صحيح كما نُشر، لكنه «إعداد اختباري واحد» لم تنشر منه الشركة المنهجية** — لا يُعمَّم، وليس قياسًا مستقلًا | Manus Help Center + promptblueprints |
| 3 | «في 7 ديسمبر 2026 تصدّرت Manus 2.0 عروض DesignArena بـElo 1315» | **نصف-صحيح ويحتاج تكييفًا**: اللوحة **Slides** فقط (عروض تقديمية)، Elo 1315، ‎>2,400 مقارنة عمياء، 61.8% اختيارًا — **من مدونة مانوس نفسها** (self-reported)، وموقع DesignArena/Intelligenc**e"** يعرضها حاليًا في المرتبة **#2**؛ الخيط نفسه نبّه أنها «تخص العروض التقديمية وليست إثباتًا للتفوق في جميع مهام الوكلاء» — وهذا صحيح ولم يُفصح الخيط عن التنازع في الترتيب | manus.im/blog + dailycited + chaincatcher |
| 4 | «最新 خبر منتج ظهر في 7 ديسمبر 2026» | **صحيح** (مع الموقع أعلاه) — لكن يوجد حدث آخر أهم: **Salt Labs كشفت (24 سبتمبر 2026) ثغرة تنفيذ تعليمات مشوّشة عبر بريد وصلت إلى بيانات اعتماد الضحايا في Manus** — وقع ذلك **قبل** الإطلاق بيومين والخيط لم يذكره، وأثره على سردية «الأمان كمميز تنافسي» مباشر | implicator.ai + computerworld |
| 5 | عروض/القدرات (Cascade · Cloud Computer · Automations · Studio · Cue · Remote Control · MCP · Projects) | **صحيح وجودها كمنتجات معلنة** — لا قياس مستقل للجودة/الأمان/الحدود؛ لا يُعتمد رقم منها ضمانًا لــCeliaOS | Manus 2.0 announcement (help.manus.im) |
| 6 | «تدّعي مانوس ميزة MCP وموصلات» | صحيح كوجود منتج — لا كمعيار جاهزية | المصدر أعلاه |

**خلاصة الخارجي:** الخيط منضبط نسبيًا (يميّز بين ادعاء المزوّد والقياس)، لكنه أغفل ثغرة Salt Labs 2026-09-24 وتنازع ترتيب DesignArena (#1 عند المزوّد / #2 عند موقع التقييم وقت التصنيف). لا تُعتمد أي أرقام Manus أساسًا تسويقيًا لـCeliA دون قياس داخلي.

## 2) عدم الاتساق العددي داخل الخيط نفسه

- العنوان «**20 ميزة إضافية**» بينما القائمة الفعلية تمتد من 13 إلى **35** (23 ميزة): المجموعة الأولى 5 (13–17) + الثانية 6 (18–23) + الثالثة 6 (24–29) + الرابعة 6 (30–35) = 23.
- جدول «عشر ميزات متقدمة» يقفز من **32** (آخر ميزة صريحة في §3) إلى **36** — الأرقام 33–35 موجودة لكنها خارج سياق الجدول (موضوعة في §3)، والقفزة نفسها ليست خطأ حسابيًا في الحصيلة، لكنها دليل أن **جولات «اكثر» المتكررة وُلّدت بلا تثبيت ترقيم**.
- المجموع الكلي = 12 + 23 + 10 + 5 = **50** — الحصيلة مضبوطة، والتوزيع الداخلي غير متسق. أي استيراد «حرفي» للقائمة إلى مستنداتنا سيرث هذا الخلل؛ لذا يرث هذا الجدول الترقيم 1–50 كما ورد دون «تصحيح صامت».
- الخيط يذكر «المنافسة في 2027» وسعر/كلفة = **صفر**؛ كل البنود المرتبطة برمل/حوسبة/وكلاء-خدمة تبقى **قرار فوترة** لا إجراء هندسي.

## 3) منهجية التصنيف

| التصنيف | التعريف هنا |
| --- | --- |
| **EXISTS_VERIFIED** | منفذ وموصول ومُختبر ومثبت ببواقات CI **ضمن النطاق المأمول للميزة** — لا نمنح هذا الختم محليًا إلا عند اكتمال الحلقة (تنفيذ + بوابة + أدلة). |
| **PARTIALLY_IMPLEMENTED** | يوجد مكوّن حقيقي يخدم الميزة لكن بلا الحلقة الكاملة: إما shadow-only، أو استباقي، أو خامل خلف علم، أو يغطي جانبًا واحدًا. |
| **MISSING** | لا مكوّن له في الشجرة — لا كود ولا عقد ولا اختبار. |
| **NOT_PROVEN** | موجود بالاسم لكن لا دليل داخلي (يُستخدم للأرقام الخارجية لا للشجرة). |

**النتيجة النهائية للخمسين:** EXISTS_VERIFIED = **0** (لا ختم كاذب — ميزة بلا حلقة كاملة لا يُختم عليها) · PARTIALLY_IMPLEMENTED = **35** (منها 3 جديدة خاملة هذه الجولة) · MISSING = **15** · NOT_PROVEN خارجيًا = كل أرقام Manus أعلاه.

## 4) الجدول الكامل — الخمسون ميزة مربوطة بالشجرة

| # | الميزة (كما وردت) | التصنيف | الأدلة في الشجرة (مسارات ملموسة) | الحكم/الخطوة |
| --- | --- | --- | --- | --- |
| 1 | Verified Execution Engine | جزئية | `src/lib/conflictGuard.ts` (مقارنة الخطة بالمنفذ) · `src/lib/planVerifier.ts` (تركيبي، shadow) · `src/lib/toolGuard.ts` · أدلة `docs/evidence/` | لا يوجد حكم مستقل PASS/FAIL/UNCERTAIN موصول بالحلقة ولا بوابة نشر قبول — **هذا هو عمل الجولة عند اعتماد المالك (P0c)** — اليوم: `executionProof` خامل + البواقات القائمة |
| 2 | Global Project Intelligence | جزئية | `src/lib/repoRetrieval.ts` (ترتيب معجمي + ميزانية) · `tools/nation_builder.py` (graph) | ليس فوق مستودعات متعددة ولا يعتمد |
| 3 | Persistent Task Continuity | جزئية | `src/lib/offlineQueue.ts` (service_role، idempotency، ‎3‎ محاولات) · `claimIdempotency.test.ts` · `claimRetryThroughRoute.test.ts` | لا checkpoints داخل التشغيل ولا استئناف من منتصف الخطة |
| 4 | Cooperative Agent Teams | جزئية | `src/lib/council.ts` (3 مقاعد: معمار/مدقق/مصمم؛ الحسم بالاعتراضات لا بالتصويت) · `councilRoute.test.ts` | استشاري — لا وكلاء منفذون متوازون بميزانيات مستقلة |
| 5 | Intelligent Model Router | جزئية | `src/lib/models.ts` (كتالوج 2027 + خريطة إحالة المتقاعد + `Auto`) · `src/lib/llmTransport.ts` | تعاقدي وساكن — بلا قياس تكلفة/زمن/جودة لكل مهمة |
| 6 | Celia Computer Operator | **مفقودة** | — | تتطلب رملًا لكل مهمة + فوترة → قرار مالك مستقل (P2-1، محظور هذه الجولة) |
| 7 | Cognitive Memory OS | جزئية | `src/lib/semanticMemory.ts` (تضمين حتمي محلي) · `src/lib/responseCache.ts` (pgvector، best-effort) | لا ذاكرة أهداف/قرارات/أخطاء بإصدارات عبر المشاريع — M2+ من محرك التعلم |
| 8 | Zero-Trust Agent Security | جزئية | `requireAuth` · `csrfGuard` · `ssrfGuard` · `piiGuard` · `toolGuard` · `tokenEncryption.ts` · `connectorAuth.test.ts` · `security2027.test.ts` | لا deny-network-by-default داخل الحلقة؛ الحوكمة على أطراف HTTP قوية |
| 9 | Event-Driven Autonomy | جزئية | `offlineQueue` + `/api/agent/queue/drain` (cron) · `subsystemAlerts.ts` · `postDeployVerify` | لا Event Bus داخلي ولا trigger من CI/البريد داخل المنتج |
| 10 | Self-Evaluation Laboratory | جزئية | `tests/agentEval.test.ts` (24 مهمة offline) · CVAB في `tools/` · `.github/workflows` | لا منصة مقارنة بمنافسين؛ القياس داخلي حتمي فقط |
| 11 | Visual Workflow Studio | **مفقودة** | — (الموجود `motionPresets` = استوديو حركة، ليس سير عمل) | يتطلب spec واجهة — محسوب P2 |
| 12 | Agent App Ecosystem | جزئية | 6 connectors (github/notion/linear/dropbox/google-drive + github read-only) · `src/lib/templates/*` | ليس منصة SDK بعقود+اختبارات لكل وكيل |
| 13 | Intent Compiler | **جزئية → جديدة خاملة** | `src/lib/intentContract.ts` + `tests/intentContract.test.ts` (هذه الجولة) · `intentBaselineL3.test.ts` (مقاييس L3 تعريفية) | مترجم فعلي (NL→عقد) خلف علم مالك؛ اليوم: العقد والتحقق فقط |
| 14 | Uncertainty Engine | **جزئية → جديدة خاملة** | `src/lib/uncertainty.ts` + `tests/uncertainty.test.ts` (هذه الجولة) · `conflictGuard.UNVERIFIED_BASIS` (إشارة) | لا تُثبت حقيقة بلا أدلة confirmed؛ لا يرى النموذج بعد |
| 15 | Decision Intelligence | جزئية | `src/lib/council.ts` (أسباب + حجب عند اعتراض حاجب) | لا مقارنة مبرمجة جودة/تكلفة/مخاطر/تراجع بين الحلول |
| 16 | Counterfactual Simulator | **مفقودة** | — | تلزم Digital Twin — لا مكوّن لها |
| 17 | Adaptive Strategy Engine | جزئية | `conflictGuard.detectLoopPattern/detectOscillation` | كشف وإعلان فقط — لا اختيار استراتيجية بديلة بسقف كلفة/محاولات |
| 18 | Transactional Agent Execution | جزئية | `claimIdempotency` + `claimRetryThroughRoute` + `supabaseAtomic.test.ts` (RPC ذري) | لا سجل معاملات عام مع تعويض (compensation) لكل خطوة وكيل |
| 19 | Deterministic Replay | **مفقودة** | — (وإعادة المحاولة عبر LLM ليست حتمية بطبيعتها) | تسجيل tool-io داخل التشغيل غير موجود؛ NOT_PROVEN لإعادة دقيقة عبر النماذج |
| 20 | Smart Rollback Engine | **مفقودة** | `zipExport.ts` يصدّر لقطات، لا يتراجع عن عمليات | التسامح مع التراجع على مستوى git فقط — لا تحليل اعتماديات لنواتج الوكيل |
| 21 | Agent Concurrency Manager | جزئية | `conflictGuard.detectStaleWrites` (قراءة→كتابة داخل تشغيل) | لا أقفال موارد بين عدة وكلاء متوازيين |
| 22 | Self-Healing Test System | **مفقودة** | CI يلتقط (theories gate · no-drift · purge) — لا يشخّص ولا يقترح إصلاحًا بأمان | عملية هندسية موجودة، «الشفاء» مفقود — ولا يجوز تمرير اختبار فاشل أبدًا |
| 23 | Capability Discovery Engine | جزئية | `planVerifier.ts` (يعترض UNKNOWN_TOOL/SCHEMA_MISMATCH قبل التنفيذ بدل افتراض الجاهزية) | لا probe صلاحيات وقت التشغيل قبل كل استدعاء |
| 24 | Digital Execution Twin | **مفقودة** | — | يرتبط بـ16/20 — لا مكوّن |
| 25 | Data Lineage Engine | **مفقودة** | أدلة متفرقة في `docs/evidence/` و`zipExport` (أرشيف) — لا graph يربط نتيجة بمصدرها | مفقود بالكامل |
| 26 | Runtime Policy Firewall | جزئية | `planVerifier.shouldBlock` (shadow افتراضيًا) · `permissions: READ_ONLY/WRITE_SAFE/MUTATION_CRITICAL` · `deployConsent.ts` · `supabaseWriteGuard` | الحظر الافتراضي للعمليات الحرجة معطّل **بقرار مالك** (لا صامتًا) — القاعدة: shadow |
| 27 | Secrets Guardian | جزئية | `tools/verify_real.py` (بوابة `hardcoded_secrets`، أمسكتنا فعلًا هذه الجولة) · `toolGuard` · `tokenEncryption.ts` · رافضو الأسرار في `learningCore`/`intentContract`/`executionProof` (خامل) | لا redaction لحظي في تدفق المخرجات الحية — P1 بموافقة مالك |
| 28 | Blast Radius Analyzer | جزئية | `tools/nation_builder.py` (يربط الأسطر بالمحطات ويفشل عند انحراف) · `nation-map.svg` (graph للملف→محطة) | ساكن وعلى مستوى الشجرة — ليس توقع أثر وقت المهمة |
| 29 | Emergency Kill Switch | **مفقودة** | `VERCEL_DEPLOY_HALTED` (إيقاف النشر فقط) · `subsystemAlerts` (إبلاغ) | لا إيقاف كلي للوكلاء بحفظ الحالة — غائب |
| 30 | Natural Language Operating System | جزئية | واجهة المحادثة + حلقة الأدوات في `agentEngine.ts` (أمر طبيعي → خطة → تنفيذ) | «نظام تشغيل» بمعنى المنصة: مفقود؛ «واجهة NL للعمل»: قائمة |
| 31 | Universal Workspace | جزئية | `src/app/` (ملفات + محادثة + أوامر + معاينة) · `workspace.ts` (حصانة المسارات) | لا دمج أدلة/قرارات/مهام عبر المصادر في شاشة موحدة |
| 32 | Live Agent Observatory | جزئية | `/system` (`src/app/system/page.tsx`) · `/api/health/subsystems` · `loopGuardBadges` · `agentMetrics.ts` (عدّادات + Redis) | لا مسار حي لكل خطوة (الأداة، الملف، الكلفة، انتظار موافقة) للمالك |
| 33 | Portable Agent Identity | **مفقودة** | `learningCore.SkillContract` (خامل، semver+testRefs) | لا بطاقة هوية وكيل قابلة للنقل — خطوة أولى خاملة موجودة فقط |
| 34 | Offline-First Mode | جزئية | `offlineQueue.ts` + `cloudSync` + `queueStats` | التأجيل عند انقطاع الشبكة فقط — لا تنفيذ محلي موعود بلا مزوّد |
| 35 | Agent Skill Certification | جزئية (خاملة) | `learningCore` (`SkillContract` + `evaluatePromotion` + أرفض قاسية) — خلف علم افتراضي OFF | «المنح» للصلاحيات مستحيل ما لم يُفعَّل M2+ بقرار مالك |
| 36 | Agent Negotiation Protocol | **مفقودة** | council تناقش ولا تتفاوض تنفيذًا؛ لا تداخل تقسيم مهمة بين وكلاء منفذين | — |
| 37 | Knowledge Conflict Resolver | جزئية | `docs/CONFLICT-PLAN-AR.md` · `conflictGuard` | كشف تعارض أثناء تشغيل — لا كشف تعارض معرفة بين ذاكرة/ملفات/مصادر مع إشعار مالك |
| 38 | Context Compression Engine | جزئية | `repoRetrieval` (budget لكل ملف وللإجمالي) · `MAX_OUTPUT_TOKENS` · truncation في rendering | تقليص حتمي — لا ضغط دلالي للقرارات والأدلة |
| 39 | Task Economics Engine | **مفقودة** | `agentMetrics` (مقاييس الكاش فقط) | لا ميزانية معلنة للرموز/الوقت/الأدوات لكل مهمة قبل بدئها |
| 40 | Human Handoff Intelligence | جزئية | `deployConsent` · `productionApproval.test.ts` · بوابة `council` (blocking → تجميد عند إنسان) | بوابات حتمية عند نقاط معلنة — ليست كشفًا تكيفيًا «متى يلزم إنسان» |
| 41 | Multimodal State Understanding | **مفقودة** | — | لا فهم صور/صوت/شاشة في الحلقة — نص وملفات فقط |
| 42 | Agent Version Control | جزئية | القوالب والوكلاء داخل git · `SkillContract` بإصدار (خامل) | لا مقارنة أداء بين إصداري وكيل وقت التشغيل |
| 43 | Cross-Project Learning | **مفقودة** | — (يتعارض مع نموذج مساحة العمل الواحدة اليوم) | يتطلب M2+ من محرك التعلم + قرار مالك |
| 44 | Failure Intelligence Database | جزئية (خاملة) | `learningCore.classifyFailureSignals` (7 فئات حتمية + unknown) | بلا جدول مخزَّن وبلا أنماط متكررة تُمنع — خامل |
| 45 | Portable Execution Packages | **مفقودة** | `zipExport` (تصدير ملفات المساحة فقط) | لا حزمة (هدف+خطة+متطلبات+أدلة) قابلة للنقل والتشغيل في بيئة أخرى |
| 46 | Proof-Carrying Execution | **جزئية → جديدة خاملة** | `src/lib/executionProof.ts` + `tests/executionProof.test.ts` (هذه الجولة) · أدلة `docs/evidence/` و`zipExport` (أرشيف) | بلا مولّد تلقائي وبلا ربط بالحلقة — أول من يُوصَّل عند اعتماد P0c |
| 47 | Zero-Waste Intelligence | جزئية | `responseCache` (عتبة 0.92) · `repoRetrieval` · كتالوج `Auto` | لا اختيار بين مسارات التنفيذ حسب تكلفة/جودة مقاسة لكل مهمة |
| 48 | Self-Improving Architecture | جزئية (خاملة) | `learningCore` (بوابة اعتماد بأرفض قاسية: unauthorized-action/secret-leak/data-corruption/unknown-outcome) · `evaluatePromotion` | لا اقتراح تحديث آلي بعد المهمة — خامل خلف علم |
| 49 | Model Independence Layer | جزئية | `llmTransport` (نقطة عبور واحدة لكل fetch صادر) · `models.ts` (إحالات المتقاعد) · `baseUrl` مخصص مقاس SSRF | محول واحد (OpenAI-compatible)؛ لا محولات أصلية لكل مزود؛ الهوية «ملك CeliA» معمارًا نعم، وصلادة عبر المزودين لا |
| 50 | Verifiable Autonomy | جزئية | `security2027.test.ts` · `requireAuth` · scopes الموصلات · `toolGuard` · `planVerifier` · `purge` (خامل) · `PURGE_OPS_ENABLED=false` | حوكمة قوية على الأطراف، واستقلالية الحلقة محدودة **بقرار مالك** — لا ادعاء «من تلقاء نفسه» اليوم |

## 5) ما يُنفَّذ الآن — الحدّ المرفوع

**نُفِّذ هذه الجولة (خاملة، بصفر سلوك إنتاجي، بواقات خضراء محليًا):**
- `src/lib/intentContract.ts` (الميزة 13): عقد تنفيذي — లక్ష్యం + شروط قبول (statement/verify) + قيود + ممنوعات؛ يرفض الهدف القصير/شروط القبول بلا إشارة تحقق/المعرفات المكررة/**الأسرار و«التفكير المطوّل»**؛ و`summarizeIntentReadiness` يمنح «ready / needs-clarification».
- `src/lib/uncertainty.ts` (الميزة 14): تصنيف ادعاءات حتمي — `confirmed / inferred / stale / unavailable / needs_human` + `worstOf` (الأسوأ لا المتوسط) + `mayAssertAsFact` (لا إثبات نجاح بلا أدلة `confirmed` كليًا) + `requiresHumanGate`.
- `src/lib/executionProof.ts` (الميزة 46): حزمة إثبات — الهدف + عدد خطوات الخطة + مراجع نتائج الأدوات + ربط كل شرط بأدلته + المخاطر المتبقية + `unknownOutcome`؛ الحكم PASS/REVIEW/FAIL بأرفض قاسية أولًا (unknown-outcome · secret · evidence-missing · task-id-malformed).
- اختبارات: `tests/intentContract.test.ts` · `tests/uncertainty.test.ts` · `tests/executionProof.test.ts` — **33 حالة جديدة**.

**لم يُنفَّذ — وعمدًا:** أي وصل بين هذه الوحدات والحلقة/HTTP/الواجهة (يتطلب قرار مالك)، أي مترجم نيات فعلي بـLLM، أي ترحيلات، أي رمل/أوتوميشن/Computer Operator، أي P1/P2/P3 في `MANUS-2027-COMPETITIVE-PLAN-AR.md §4`.

## 6) القرارات المطلوبة من المالك (لا تُتخذ هنا)

1. **اعتماد** هذه الطبقة الخاملة للتسليم في PR #176 أم إبقاؤها محلية/إلغاء كليًا؟ (السؤال السابق الخاص بالتعلم لم يُجب بعد).
2. **ترتيب البنود** من المرحلة A من خريطة الخيط (Intent Compiler · Verified Execution Engine · Proof-Carrying Execution · Uncertainty · Policy Firewall): أيها يحصل على وصل فعلي أولًا؟ (الربط = تغيير بصرية/عقد المنتج — قرارك).
3. أي **تفعيل** من أي علم (`LEARNING_CORE_ENABLED` / `PURGE_OPS_ENABLED` / shadow→blocking في `planVerifier`) — لا تُفعّل هذه الجلسة شيئًا.
4. **حزمة الأدلة المقترحة في P1**: ربط `executionProof` بحلقة الوكيل تلقائيًا بعد كل مهمة (يحتاج تمريرة على agentEngine بموافقة صريحة).
5. الترحيل/التخزين (جداول `learning_experiences`/`skill_versions`/capture لل proofs): ملف يحدده المالك أم الاكتفاء بالطبقة الخاملة؟
6. النداء إلى المحادثة المشتركة («ادفع النجاح»): خيوط ChatGPT المشتركة **قراءة فقط** — لا توجد قناة دفع إليها؛ البديل المعتمد: هذا الملف داخل المستودع + CI أخضر + نشر يدوي من المالك إن أراد (إصداره كتعليق في issue/PR قراره وحده).

## 7) ما يميّز هذه الجولة عن «استيراد أفكار»

الخيط نفسه (في خاتمته) قال: لا تُبنِ الخمسين الآن؛ اختر الصغير الذي يجعل البقية ممكنة، وابدأ بـCapability Gap Audit. **هذه الحصيلة تنفّذ تلك الخاتمة حرفيًا**: 3 مكوّنات خاملة بصفر اعتماد، 50 صفًا مربوطًا بمسارات حقيقية، صفر أرقام مخترعة، صفر وصل ضمني، وصفر وعود تسويقية. أي ميزة تُضاف مستقبلًا تبدأ من هذا الجدول لا من عنوان «اكثر».
