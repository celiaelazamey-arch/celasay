# قائمة مراجعة مكونات نظام الوكلاء (2027) — معبّأة آلياً

تم توليدها بواسطة `tools/agent_system_review.py` بتاريخ **2026-12-26** على فرع `arena/c08320c0-celasay`: كل حالة ✅/🟡 مدعومة بمجسّات دليل آلية (ملف + نمط) فُحصت ضد الشجرة، وأي دليل غائب يُسقط البند إلى ❌ (لا نجاح صامت). ملاحظات البنود نفسها تقييم يدوي مؤرخ داخل نصها، وقد تتقادم هي قبل أن تتقادم المجسّات — الحالة الحية تُقرأ من أنظمتها لا من هذه القائمة وحدها.

الحالة: ✅ موجود | 🟡 جزئي | ❌ غير موجود | ➖ غير مطلوب

الأولوية تحت قيد $0: P1 عالية، P2 متوسطة، P3 منخفضة.

## 1. النواة
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| موجّه نماذج (رخيص/قوي) | 🟡 | P1 | توجيه حتمي بين OpenAI/Gemini/OpenRouter مع وضع auto وترتيب مزودين وخريطة نماذج متقاعدة؛ لكن الاختيار بتوفر المفتاح لا بمعادلة رخيص/قوي حسب المهمة، ولا قياس تكلفة فعلي يُغذّي القرار.<br>الدليل: `src/lib/models.ts` |
| حلقة وكيل: تخطيط ← تنفيذ ← تحقق ← تصحيح | ✅ | P1 | الدورة الرباعية كاملة (Plan ← Execute ← Verify ← Fix) في runAgentLoop: تخطيط tool_call ← تحقق حتمي من المعاملات قبل التنفيذ ← تنفيذ أدوات قراءة محلياً ← تحقق من النتيجة (خطأ/فراغ) ← تغذية راجعة منظمة بالمخطط الصحيح ومحاولة تصحيح واحدة (MAX_RETRIES_PER_STEP=1) ← مغلّف final عبر التحقق الحتمي. سقف 5 خطوات، ميزانية 45s، كاشف حلقات، وtraceId موحد مع حالة كل محاولة (ok/repaired/failed).<br>الدليل: `src/app/api/agent/route.ts`، `src/lib/agentEngine.ts`، `tests/agentLoop.test.ts` |
| مخطط بنفس النموذج مع تقدير تكلفة | ❌ | P2 | لا يوجد مخطط (planner) ولا تقدير تكلفة قبل التنفيذ. |
| تنفيذ دائم: نقاط حفظ واستئناف | 🟡 | P1 | استئناف جلسة كامل عبر الأجهزة (sync_owned_session الذرّي) + مفاتيح idempotency لعملية claim تعيد النتيجة المسجلة عند إعادة المحاولة؛ لكن لا نقاط حفظ داخل تنفيذ دورة الوكيل نفسها.<br>الدليل: `src/lib/cloudSync.ts`، `supabase/migrations/20261204000000_atomic_session_sync.sql`، `supabase/migrations/20261207000000_claim_idempotency.sql` |
| مخرجات مقيّدة بمخطط JSON مع تحقق | ✅ | P1 | response_format: json_object (في وحدة النقل llmTransport) + مُنقّح حتمي (parseModelOutputWithReport) مع تحقق: مسارات، حدود حجم، JSON داخلي، أصول خارجية — وعلم verification.passed.<br>الدليل: `src/lib/agentEngine.ts`، `src/lib/llmTransport.ts` |
| مترجم نية: طلب طبيعي ← سير عمل منظم | ✅ | P2 | مترجم نية قاعدي حتمي بلا LLM: detectIntent في المحرك (7 نوايا عربي/إنجليزي) + خلايا cells/intent بمعجم لهجات (MSA/مصري/خليجي/شامي) — النية تسوق سير عمل قوالب منظم.<br>الدليل: `src/lib/agentEngine.ts`، `src/lib/cells/intent.ts`، `src/lib/cells/lexicon.ts` |
| محرك سياسات يفصل القرار عن النموذج | 🟡 | P2 | القرارات الحساسة مفروضة في الكود خارج النموذج (requireUser، حدود معدل، حارس SSRF، تنقية مسارات، رفض أصول خارجية) — لكنها موزعة وليست محرك سياسات مستقلاً بقواعد معلنة.<br>الدليل: `src/lib/rateLimit.ts`، `src/lib/requireAuth.ts`، `src/lib/ssrfGuard.ts` |

## 2. التنفيذ والأدوات
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| بيئة تنفيذ معزولة (shell، ملفات، متصفح) | 🟡 | P1 | معاينة معزولة فقط: iframe بأصل معتم (بلا allow-same-origin) + CSP تمنع كل الشبكات (connect-src 'none') + مسار /preview-tab لمرة واحدة. لا shell ولا متصفح وكيل ولا تنفيذ كود مولّد.<br>الدليل: `src/app/preview-tab/page.tsx`، `src/lib/previewBundle.ts` |
| أدوات عبر MCP | 🟡 | P1 | سطح أدوات بهيئة MCP (5 أدوات: normalize/intent/number/amount/rank) مع inputSchema وannotations ودليل أمان MCP — بلا خادم MCP فعلي أو SDK.<br>الدليل: `docs/mcp-security-guidelines.md`، `src/lib/cells/mcp.ts` |
| تحكم بالشاشة (رؤية، نقر، كتابة) | ❌ | P3 | غير موجود (مؤجَّل P3 بوعي). |
| تحكم بالمتصفح عبر DOM / accessibility tree | ➖ | P1 | غير مطلوب معمارياً تحت قيد $0 + Serverless: تشغيل Chromium في Vercel يتطلب خدمة متصفح مدفوعة، وجسر المتصفح يصطدم بـ Same-Origin Policy/CORS ويستلزم إضافة متصفح كاملة كمنتج منفصل. Playwright في المستودع مخصص لاختبارات e2e للتطبيق نفسه فقط. يُعاد التقييم إذا توفّر مزوّد متصفح مجاني متوافق مع Serverless أو تحوّل المنتج إلى إضافة متصفح. |
| تحميل الأدوات عند الحاجة (lazy) | ✅ | P1 | فهرس أدوات خفيف (اسم + وصف سطر واحد) في System Prompt، وأداة inspect_tool تجلب JSON Schema الكاملة للمعاملات عند الطلب وتُحقن في سياق الخطوات التالية، مع كاش داخل الدورة يمنع إعادة الجلب ولا يتسرّب بين الطلبات — توفير ~43% من حجم الـ Prompt الأولي (2042 مقابل 3589 حرفاً).<br>الدليل: `src/lib/agentEngine.ts`، `tests/agentLoop.test.ts` |
| أدوات تُولَّد عند الطلب وتُختبر وتُسجَّل | ❌ | P3 | غير موجود (مؤجَّل P3). |
| مكتبة playbooks من تنفيذ بشري | 🟡 | P2 | 5 قوالب playbook مصنوعة بشرياً (repo health، cloud organizer، kanban، landing، analytics) تُنتقى بالنية؛ ليست مستخرجة آلياً من تنفيذات بشرية مسجلة.<br>الدليل: `src/lib/templates/analyticsDashboard.ts`، `src/lib/templates/cloudOrganizer.ts`، `src/lib/templates/kanbanBoard.ts`، `src/lib/templates/landingPage.ts`، `src/lib/templates/repoHealth.ts` |
| مهارات قابلة للتركيب والإصدار | ✅ | P2 | عقد Cell موحد (id + version + costCap + timeoutMs + health) مع VERSION وCHANGELOG وحدود موثقة — خلايا عربية قابلة للتركيب (v0.2.0).<br>الدليل: `src/lib/cells/CHANGELOG.md`، `src/lib/cells/cell.ts`، `src/lib/cells/contract.ts` |
| سوق مهارات داخلي بتقييمات | ❌ | P3 | غير موجود (مؤجَّل P3). |

## 3. الذاكرة والسياق
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| ذاكرة قصيرة + طويلة + ملفات | ✅ | P1 | قصيرة: سجل محادثة (16 دورة × 4k) — طويلة: جلسات/رسائل Supabase بترتيب position — ملفات: workspace_files مع استرجاع بالصلة.<br>الدليل: `src/lib/agentEngine.ts`، `supabase/migrations/20261203000000_init_schema.sql`، `supabase/migrations/20261205000000_message_ordering.sql` |
| هندسة السياق: ضغط، تلخيص، تخزين مؤقت | 🟡 | P1 | ميزانيات صريحة + قصّ + ترتيب بالصلة المعجمية (repoRetrieval: تطبيع وجذور عربية)؛ لا تلخيص للمحادثات الطويلة ولا تخزين مؤقت دلالي للأوامر.<br>الدليل: `src/lib/agentEngine.ts`، `src/lib/repoRetrieval.ts` |
| ذاكرة رسومية: كيانات وعلاقات | ❌ | P3 | غير موجودة (مؤجَّلة P3). |
| ذاكرة تخزين دلالية للاستجابات | ✅ | P1 | ذاكرة دلالية على Supabase/pgvector: جدول response_cache بمتجه 128 بُعداً وفهرس HNSW ودالة match_response_cache بعتبة 0.92، وتضمين محلي حتمي (Feature Hashing ثنائي اللغة + تجذيع عربي خفيف، 0ms و$0 بلا API). تُفحص قبل النموذج في direct/agent وتُحفظ بعدها، مع استبعاد كامل لأي طلب فيه PII محجوب أو سياق معقّد (history/files/connectors) أو بثّ. صلاحية EXECUTE: كانت match_response_cache تحملها لـ anon/authenticated بمنح PUBLIC الافتراضي، فسُحبت بالترحيل 20261213000000_function_public_execute.sql (سحب من public/anon/authenticated عنها وعن الدالتين الشقيقتين + تحقق داخل الترحيل نفسه يفشل بصوت عالٍ إن بقي أي منفذ) ثم بالترحيل 20261213000001_fix_rows_today_revoke.sql (السحب آخرًا بلا منح بعده)؛ الحالة الحية المقيسة 2026-12-19: anon=false وauthenticated=false وservice_role=true على الدوال الثلاث (proacl بلا PUBLIC). الحد المعلن: PGlite لا يحمل pgvector فتُثبَّت بنية SQL نصياً في اختبارات القاعدة بدل تشغيلها؛ وسلوك المطابقة الدلالية يُقاس على الطبقة الشبكية في vitest. الحالة الحية تُقرأ من كتالوج قاعدة الإنتاج (pg_proc) وقت القراءة، لا من هذه القائمة.<br>الدليل: `src/app/api/agent/route.ts`، `src/lib/responseCache.ts`، `src/lib/semanticMemory.ts`، `supabase/migrations/20261210000000_response_cache.sql`، `supabase/migrations/20261213000000_function_public_execute.sql`، `supabase/migrations/20261213000001_fix_rows_today_revoke.sql`، `tests/semanticCacheRoute.test.ts` |
| ملف تفضيلات قابل للعرض والتعديل والحذف | ✅ | P2 | إعدادات قابلة للعرض/التعديل (مزود، مفتاح BYOK، temperature، topP، seed) + حذف فعلي عبر purge_user_data وسياسة احتفاظ موثقة.<br>الدليل: `docs/DATA-RETENTION.md`، `src/components/SettingsModal.tsx`، `supabase/migrations/20261209000000_purge_user_data.sql` |
| بريد وتقويم ومستندات كسياق دائم | 🟡 | P3 | موصلات OAuth حقيقية مشفرة لـGoogle Drive وDropbox وNotion وLinear وGitHub. ترقية Google Workspace تقرأ Gmail/Calendar/Docs/Sheets/Slides وتُنشئ مسودات Gmail بلا إرسال؛ ما زال الناقص إدخال هذه المصادر تلقائيًا في سياق الوكيل بدل طلبها من بطاقة الربط. فهرس Drive الدلالي (جلسة 2026-12-19): المزامنة الناجحة وفعل index-drive الصريح يفهرسان ملفات مجلد عمل التطبيق في Supabase/pgvector (مقتطف مموّه بـ piiGuard عند معرفة المحتوى، وبيانات وصفية في مسح المجلد)، والبحث ?indexSearch= بمعرّف المستخدم الموثّق وحده؛ الحدّان المعلنان: النطاقان drive.file وdrive.metadata.readonly (الثاني لوصفية مجلد العمل المثبّت فقط، بلا محتوى؛ درايف كله ما زال خارج النطاق وتوسيعه إلى drive.readonly قرار OAuth منفصل) بقرار مالك 2026-12-20، والترحيل 20261217000000 طُبّق على مشروع التطوير yqzhgogmtscoqejuxplv (2026-12-19) وما زال بانتظار لصق المالك على مشروع الإنتاج fjvwinhmqrgpegcpkwwb (الموصل مرفوض 403 منه) — حتى ذلك الحين يعلن مسار الإنتاج indexAvailable:false بصدق.<br>الدليل: `src/app/api/connectors/dropbox/connect/route.ts`، `src/app/api/connectors/google-workspace/route.ts`، `src/app/api/connectors/linear/connect/route.ts`، `src/lib/driveIndex.ts`، `src/lib/googleWorkspaceConnector.ts`، `supabase/migrations/20261217000000_drive_file_index.sql`، `tests/driveIndexRoute.test.ts` |
| مزامنة حالة عبر الأجهزة | ✅ | P3 | مزامنة سحابية ثنائية: رفع بمعاملة ذرّية + استعادة تلقائية للجلسات والرسائل والملفات عند الدخول من جهاز جديد + claim للجلسات المجهولة مع idempotency.<br>الدليل: `src/app/api/supabase/route.ts`، `src/lib/cloudSync.ts` |
| مخزن artifacts بإصدارات وروابط مشاركة | 🟡 | P3 | تخزين ملفات لكل جلسة مع updated_at + تصدير ZIP آمن المسارات؛ بلا إصدارات ولا روابط مشاركة.<br>الدليل: `src/lib/workspace.ts`، `src/lib/zipExport.ts` |

## 4. الوكلاء والتنسيق
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| وكلاء فرعيون بالتوازي | 🟡 | P2 | توازٍ حقيقي لاستدعاءين بنموذجين مختلفين في وضع Battle (Promise.allSettled مع إجهاض مترابط)؛ ليسا وكيلين فرعيين مفوَّضين بمهام.<br>الدليل: `src/app/api/agent/route.ts` |
| بروتوكول وكيل↔وكيل (A2A) | ❌ | P2 | غير موجود. |
| نموذج مُقيِّم مستقل | 🟡 | P2 | التقييم بشري عبر تصويت Battle الأعمى + تقييمات حتمية بلا شبكة؛ لا يوجد نموذج مُقيِّم مستقل للمخرجات.<br>الدليل: `evals/agentTasks.json`، `src/components/LeaderboardView.tsx` |
| وكيل مراقبة استباقي (webhooks) | ✅ | P2 | Sentinel: فحص /api/health كل 6 ساعات عبر GitHub Actions + قراءة /api/health/subsystems برمز الخدمة لرصد تراكم المهام الفاشلة (>=5) أو العالقة (>=5 أقدم من 10 دقائق) وتصنيف أسبابها، مع إشعار webhook بلا أسرار وحارس «خالٍ من الأسرار» وفتح/تحديث Issue عند الفشل وتحقق بعد كل نشر.<br>الدليل: `.github/workflows/sentinel.yml`، `tools/postDeployVerify.mjs`، `tools/sentinelNotify.mjs`، `tools/sentinelSubsystems.mjs` |
| وضع غير متصل: طابور مهام | ✅ | P1 | طابور مهام مؤجلة على Supabase: جدول offline_agent_queue بحالات queued/processing/completed/failed، وسحب ذرّي claim_offline_jobs (for update skip locked، مهام مستنفدة تُوسم failed) وإعادة المهام المعلّقة. عند نفاد الحصة (429) أو انقطاع الشبكة يحفظ /api/agent الطلب ويرد 202 مع jobId ومعرف تكرار مشتقّ من المحتوى يمنع التكرار، ويُصرَّف عبر /api/agent/queue/drain المحمي بمفتاح Cron أو بهوية المستخدم (مهامه فقط). لا تُخزَّن مفاتيح API ولا أي طلب فيه PII؛ سقف 3 محاولات ودفعة ≤5 احتراماً لمهلة Vercel.<br>الدليل: `src/app/api/agent/queue/drain/route.ts`، `src/app/api/agent/route.ts`، `src/lib/offlineQueue.ts`، `supabase/migrations/20261211000000_offline_queue.sql`، `tests/offlineQueueRoute.test.ts` |
| تعدد المستأجرين وعزل البيانات | ✅ | P3 | عزل لكل user_id: RLS مرفوض افتراضياً (صفر سياسات عامة)، كتابات عبر service_role بمعاملة تفحص الملكية، حدود معدل لكل مستخدم، وحذف كامل بـ purge_user_data.<br>الدليل: `src/lib/requireAuth.ts`، `supabase/migrations/20261203000001_add_user_id_auth.sql`، `tests/postgres-isolation.mjs` |

## 5. الأمان والحوكمة
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| صلاحيات + موافقات بشرية + سجل تدقيق | 🟡 | P1 | مصادقة إلزامية fail-closed على كل المسارات (37/37 محمي بـ requireUser عدا مدخل وكيل PCP الواحد بفحص بصمة verifyPcpGrant المعلن بنوع وصول capability-link في مصفوفة الوصول، عدا 7 من أسطح المصادقة المستثناة صراحةً تحت src/app/api/auth/ — عدّ حيّ من الشجرة بمنهجية readinessScore نفسها) + موافقات OAuth بشرية — لكن سجل التدقيق مخطط مرجعي لخلية D1 فقط (events.sql) وغير مفعّل في قاعدة الإنتاج.<br>الدليل: `src/lib/cells/events.sql`، `src/lib/requireAuth.ts`، `tools/readinessScore.mjs` |
| خزنة اعتماد + OAuth بصلاحيات ضيقة | ✅ | P1 | AES-256-GCM لرموز الموصلات في user_connectors (RLS)، PKCE S256، وإبطال فعلي عند الفصل. النطاقات ضيقة بحسب الميزة: Drive drive.file + drive.metadata.readonly، Calendar/Docs/Sheets/Slides للقراءة فقط، Gmail قراءة + gmail.compose لإنشاء المسودات (بلا مسار إرسال داخل التطبيق)، GitHub read:user، Linear read، Dropbox account_info.read.<br>الدليل: `src/lib/connectorAuth.ts`، `src/lib/googleDriveConnector.ts`، `src/lib/tokenEncryption.ts`، `supabase/migrations/20261206000000_user_connectors.sql` |
| دفاع من حقن التعليمات | ✅ | P1 | حدود ثقة صريحة: وسم untrusted_workspace_files مع هروب المحددات، تعليمة عزل في system prompt، حارس SSRF واعي بـ DNS مع redirect:'error'، تنقية مسارات، واختبارات أمنية مخصصة + CodeQL أسبوعي.<br>الدليل: `.github/workflows/codeql.yml`، `src/lib/agentEngine.ts`، `src/lib/ssrfGuard.ts`، `tests/security2027.test.ts` |
| إخفاء PII قبل إرسالها للنماذج | ✅ | P1 | piiGuard يخفي (بريد/هواتف مصرية ودولية/رقم قومي بتاريخ صالح/بطاقات Luhn/أسرار معروفة البادئات) برموز [KIND_n] قبل أي استدعاء خارجي في /api/agent — بما فيه history والملفات — ويستعيدها محلياً في الرد (بثٌّ آمن عبر حدود المقاطع) مع سطر إفصاح بلا قيم؛ الـ vault لا يغادر الطلب.<br>الدليل: `src/app/api/agent/route.ts`، `src/lib/piiGuard.ts`، `tests/piiGuard.test.ts` |
| محاكاة تنفيذ (dry-run) قبل الإجراء المدمّر | ❌ | P2 | غير موجود؛ الإجراءات المدمرة الوحيدة (فصل موصل، حذف جلسة) بقرار المستخدم المباشر بلا محاكاة مسبقة. |
| تراجع (rollback) للإجراءات الخارجية | 🟡 | P2 | تراجع ذرّي داخل قاعدة البيانات (معاملة واحدة، rollback كامل عند التعارض) + originalContent لكل ملف يسمح بالاسترجاع في الواجهة؛ لا تراجع لإجراءات خارجية (الموصلات قراءة فقط أصلاً).<br>الدليل: `src/app/api/agent/route.ts`، `supabase/migrations/20261204000000_atomic_session_sync.sql` |
| تحويل ذكي للبشر عند عدم اليقين | 🟡 | P2 | عدم اليقين يُكشف بصدق للإنسان: علم simulated + fallbackReason مصنف يظهر أعلى الرد + شارات Demo؛ لا يوجد مسار تصعيد منظم لمراجعة بشرية.<br>الدليل: `src/lib/agentEngine.ts` |
| حدود موارد لكل وكيل (وقت، خطوات، استدعاءات) | ✅ | P1 | مهلة 60s + maxDuration، سقوف أحرف/ملفات/بايتات بث صريحة، حد معدل 15/دقيقة لكل مستخدم موزع عبر Upstash، وعقد Cell بـ costCap/timeoutMs.<br>الدليل: `src/app/api/agent/route.ts`، `src/lib/agentEngine.ts`، `src/lib/cells/contract.ts` |
| مراقب انحراف الهدف | ❌ | P2 | غير موجود. |
| كاشف حلقات وتكرار | ✅ | P1 | كاشف حلقات ببصمة canonical JSON (ترتيب مفاتيح ثابت متكرر) يكسر الاستدعاء المتكرر المتتالي قبل تنفيذه + سقف 5 خطوات + ميزانية 45s + كشف duplicatePaths في المخرجات — كل حد يُعلن برمز صادق (loop-detected/loop-step-cap/loop-budget-exceeded).<br>الدليل: `src/lib/agentEngine.ts`، `tests/agentLoop.test.ts` |

## 6. التقييم والمراقبة
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| تقييم مستمر: اختبارات + مقاييس تكلفة وجودة | 🟡 | P1 | 2759 حالة اختبار معلنة في 252 ملف Vitest داخل CI (عدّ حيّ من الشجرة بمنهجية readinessScore؛ العدد المنفَّذ يطبعه Vitest عند التشغيل ولا يُثبَّت هنا) (lint/typecheck/vitest/build/audit + node:test) + بوابة تقييم وكيل حتمية + مقاييس تشغيل فعلية: نسبة إصابة/تفويت الكاش (getCacheStats، عدّاد ذاكرة + نافذة Redis 7 أيام)، نسبة استئناف الطابور وتوزيع حالاته، وكلها في /api/health؛ يبقى الناقص عدّاد تكلفة/جودة محسوب من usage الفعلي لكل مهمة.<br>الدليل: `.github/workflows/ci.yml`، `package.json`، `src/app/api/health/subsystems/route.ts`، `src/lib/agentMetrics.ts`، `src/lib/queueStats.ts`، `tests/agentEval.test.ts` |
| تتبع كامل (tracing) وإعادة تشغيل | 🟡 | P1 | traceId لكل دورة حلقة يربط خطوات الأدوات في خط زمني (toolCalls بمدد وحالات) + traceId في عقد الخلايا + إثبات إعادة تشغيل حتمي (proof:retry بمطابقة SHA-256)؛ لا تتبع موزع كامل لكل طلب.<br>الدليل: `docs/evidence/retry-proof.json`، `src/lib/agentEngine.ts`، `src/lib/cells/contract.ts`، `tools/proofRetry.mjs` |
| مجموعة اختبارات ذهبية | ✅ | P1 | مجموعة ذهبية صريحة للخلايا العربية (نوايا/أرقام/تطبيع) + 24 مهمة تقييم وكيل حتمية + baseline للمقارنة، تعمل في CI.<br>الدليل: `evals/agentTasks.json`، `src/lib/cells/evals/baseline.ts`، `src/lib/cells/evals/golden.ts` |
| بيئة محاكاة لاختبار الوكلاء | 🟡 | P3 | المحرك التجريبي المدمج محاكاة حتمية قابلة للاختبار (يميّز نفسه بصدق simulated:true) + بيئات jsdom/pgLite؛ ليست بيئة محاكاة عامة لتجارب وكلاء.<br>الدليل: `src/lib/agentEngine.ts`، `tests/postgres-isolation.mjs` |
| تفسير القرار: سجل مقروء | ✅ | P2 | كل دورة تعرض: ملخص تفكير، خط زمني لاستدعاءات الأدوات بحالاتها، مخرجات طرفية، وسبب الرجوع المصنف عند الفشل — سجل مقروء في الواجهة.<br>الدليل: `src/components/AgentChatPanel.tsx`، `src/lib/agentEngine.ts` |
| تحقق من المصادر: ادعاء ← دليل | 🟡 | P2 | للادعاءات عن المستودع نفسه: سجل compliance (ادعاء ← ملف ← أمر إعادة إنتاج) وreadinessScore يستخرج الأرقام من الشجرة؛ لا تحقق مصادر لإجابات LLM الواقعية.<br>الدليل: `docs/compliance/README.md`، `tools/readinessScore.mjs` |
| تحليل أسباب الفشل وتصنيفها | ✅ | P2 | ثلاث طبقات: تصنيف حتمي للرموز الآمنة (sanitizeFallbackReason) يُعرض للمستخدم؛ تصنيف مهام الطابور الفاشلة إلى سبع فئات مغلقة (quota/timeout/no-server-provider/empty-result/auth/network/other) بلا كشف نصوص الأخطاء؛ وتصنيف فشل الإنتاج في Sentinel (probe + subsystems) مع تحليل موثق للأنماط.<br>الدليل: `src/lib/agentEngine.ts`، `src/lib/queueStats.ts`، `src/lib/subsystemAlerts.ts`، `tests/agentStreamPayload.test.ts`، `tools/sentinelSubsystems.mjs` |
| تصحيح ذاتي من فشل الاختبارات | ✅ | P2 | التصحيح الذاتي مغلق على مستوى فشل الأدوات والتحقق الدلالي: أي فشل (معامل خاطئ، معامل ناقص، نوع غير مطابق، مسار غير موجود، نتيجة فارغة) يعيد للنموذج تغذية راجعة منظمة تحمل سبب الفشل + المخطط الصحيح، مع محاولة تصحيح واحدة لكل خطوة تُسجَّل بحالة repaired. حدّ صريح: تشغيل حزمة الاختبارات (npm test) داخل الحلقة ليس ضمن النطاق — الإصلاح يقوم على فشل الأداة/التحقق لا على تشغيل اختبارات المشروع.<br>الدليل: `src/lib/agentEngine.ts`، `tests/agentLoop.test.ts` |
| قياس العائد: وقت موفَّر مقابل تكلفة | ❌ | P3 | غير موجود (مؤجَّل P3). |

## 7. التكلفة والنماذج
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| عدّاد تكلفة لكل مهمة بسقف صارم | 🟡 | P1 | سقوف صارمة ثابتة (max_tokens 8192، مهلة 60s، حد معدل) وcostCap في عقد الخلية؛ لا عدّاد تكلفة محسوب لكل مهمة من usage الفعلي.<br>الدليل: `src/lib/cells/arabicCell.ts`، `src/lib/cells/contract.ts`، `src/lib/llmTransport.ts` |
| جدولة واعية بالحصص بين المزودين المجانيين | 🟡 | P1 | الموجّه يجرب المزودين بترتيب (مفتاح المستخدم ثم OpenAI ← Gemini ← OpenRouter) ويرتدع عند 429 بحدود المعدل؛ لا جدولة واعية بحصص مجانية متبقية.<br>الدليل: `src/lib/models.ts`، `src/lib/rateLimit.ts` |
| نموذج محلي صغير للمهام الخاصة | 🟡 | P2 | خلايا عربية محلية 100% (تطبيع/جذور/نية/أرقام/ترتيب) بتكلفة صفر وبلا شبكة — «نموذج قاعدي» صغير للمهام الخاصة؛ لا نموذج لغوي محلي، وbaseUrl المخصص يمنع العناوين الخاصة عمداً (SSRF).<br>الدليل: `src/lib/cells/cell.ts`، `tools/arabic_cell.py` |
| نماذج صغيرة مخصصة (LoRA) للمهام المتكررة | ❌ | P3 | غير موجود (مؤجَّل P3). |

## 8. التحسين الذاتي
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| استخراج مهارات من سجلات النجاح | ❌ | P3 | خطة موثقة فقط (capability-extraction-plan) لاستخراج قدرات من مستودعات شقيقة؛ لا استخراج آلياً من سجلات النجاح. |
| حلقة تغذية راجعة: تقييم المستخدم ← تحسين | 🟡 | P3 | تصويت Battle الحي يُخزَّن وتجمعه لوحة صدارة Elo بعد التحقق من إيصال HMAC للزوج واستبعاد القوالب وإعادة التشغيل؛ التقييم لا يُغذّى راجعةً إلى أي تحسين آلي.<br>الدليل: `src/app/api/leaderboard/route.ts`، `src/components/AgentChatPanel.tsx`، `src/lib/liveLeaderboard.ts` |
| وكيل تحسين كود عبر PR بموافقة بشرية | ❌ | P3 | غير موجود (مؤجَّل P3). |

## 9. الواجهة
| المكوّن | الحالة | الأولوية | ملاحظات |
|---|---|---|---|
| مهام خلفية وجدولة + واجهة دردشة | 🟡 | P1 | واجهة دردشة كاملة (بث SSE، إيقاف فعلي، مرفقات، عربي/إنجليزي) + مهام خلفية خارجية مجدولة (Sentinel/post-deploy عبر Actions)؛ لا جدولة مهام خلفية داخل التطبيق نفسه.<br>الدليل: `.github/workflows/sentinel.yml`، `src/app/api/agent/route.ts`، `src/components/AgentChatPanel.tsx` |
| واجهة صوتية ومتعددة الوسائط | ❌ | P3 | غير موجودة (مؤجَّلة P3). |

## الخلاصة
- عدد المكونات: 58
- الموجود: 21
- الجزئي: 23
- غير الموجود: 13
- غير مطلوب بقرار معماري: 1 (تحكم بالمتصفح عبر DOM / accessibility tree)
- الناقص P1 قابل للتنفيذ: 0 — صفر

### قراءة سريعة
- **نقاط القوة (✅):** مخرجات JSON مقيّدة مع تحقق، إخفاء PII قبل النماذج مع استعادة محلية (piiGuard)، كاشف حلقات ببصمة canonical، خزنة اعتماد OAuth بصلاحيات ضيقة، دفاع حقن تعليمات متعدد الطبقات، حدود موارد صارمة، مترجم نية عربي حتمي، مهارات خلوية مُصدَّرة، ذاكرة قصيرة/طويلة/ملفات، مزامنة أجهزة، مراقبة استباقية Sentinel، اختبارات ذهبية، تصنيف فشل، عزل مستأجرين، سجل قرار مقروء.
- **الفجوات الحرجة (❌ P1):** لا شيء — صفر فجوة P1 قابلة للتنفيذ في بيئة Serverless تحت قيد $0 (البند المعماري الوحيد موسوم ➖ مع سبب صريح).
- **أكبر خطوة تالية:** المجدول `.github/workflows/queue-drain.yml` موجود في الكود (كل ساعة عبر GitHub Actions لا Vercel Cron)، لكن «يُصرّف الطابور حياً» لا يُثبَت من المستودع — يُقرأ من حالة الـworkflow وتشغيلاته المجدولة في GitHub وقت القراءة (كان عند قياس 2026-12-19 في حالة `disabled_manually` بلا أي تشغيلة مجدولة، فعّله المالك فعادت حالته `active` وسُجّلت أول تشغيلة مجدولة ناجحة 2026-12-20T00:51Z؛ لكن GitHub أسقط ~94% من نوافذ `*/10` في قياس ذلك اليوم، فخُفّف الجدول إلى كل ساعة بقرار المالك في 2026-12-20؛ وجدول الطابور حيٌّ في الإنتاج). والقياس (getCacheStats/getQueueStats + /api/health/subsystems + Sentinel) يقرأ أرقاماً حقيقية منذ تطبيق الترحيلين 11 و12؛ الخطوة الباقية: قراءة أسبوع من نسبة الاستئناف ونسبة إصابة الكاش قبل أي ميزة جديدة.
