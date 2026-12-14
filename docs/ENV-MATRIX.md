# مصفوفة متغيّرات البيئة — `docs/ENV-MATRIX.md`

مرجع دائم يجيب على ثلاثة أسئلة لكل متغيّر: **هل هو إلزامي؟ · أين يجب أن يوجد؟ · ماذا يتعطّل بغيابه؟**
لا تُكتب هنا أي **قيمة** سرّية — أسماء فقط. الحارس الآلي: `tests/envMatrix.test.ts` يفشل إن استخدم الكود متغيّرًا غير مذكور هنا، أو إن ظهرت قيمة تشبه سرًّا داخل هذا الملف.

**هذا المستند يصف «العقد» لا «الحالة»:** ما يحتاجه الكود ليشتغل فعلًا، لا ما هو مضبوط الآن.
حالة التهيئة الفعلية على Vercel **غير مُتحقَّق منها آليًا** (انظر §0 و§12)، فقراءة صفٍّ هنا لا تعني أن المتغيّر مضبوط.

> آخر تحديث: 2026-12-10 · الفرع `arena/88f9f874-celasay`

## 0‑أ) الحالة الموثّقة مقابل حالة العمل (قياس 2026-12-26)

**العدّاد المقيس:** هذا المستند يقول «مُوثَّق» عن **١٩** اسمًا و«مطلوب/اختياري» عن **٢٨**، ولا يثبت أن
**واحدًا** منها مثبّت على Vercel. لكن حالة التشغيل نفسها صارت **مقيسة من الخارج** لعدد من البنود:
`/api/health` يكشفها، وقياسها بتاريخ 2026-12-26 هو المرجع هنا (نسخة `main` عند
`a1ccc9e05260b81e5faef0a3e14758656ce1d8b8`).

| البند | الحالة | كيف عُرِفت |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 🟢 مثبّت | `supabaseSyncConfigured=true` في `/api/health` |
| `SUPABASE_SERVICE_ROLE_KEY` | 🟢 مثبّت | نفس العلامة + شرط `serviceKey` في `notionConnector.ts:53` |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (أو `KV_REST_API_*`) | 🟢 مثبّت | `distributedRateLimit=true` عبر `isRedisConfigured(env)` في `src/lib/rateLimit.ts:50-54`، و`subsystems.metrics: "redis"` — **وليس `REDIS_URL`**: هذا الاسم لا يقرأه كود إطلاقًا (أسقطه حارس `tests/envMatrix.test.ts` عند أول مسودة لهذا الجدول، وهو الدليل الحيّ على جدواه)
| `VERCEL_TOKEN` | 🟢 مثبّت | `vercelApiConfigured=true` (`route.ts:208` يقارن به) |
| مفاتيح Google Drive | 🟢 مثبّت | `googleDriveConnectorConfigured=true` + `googleDrivePinnedFolderDigest="53c02e3ac03c"` |
| Google Workspace | 🟢 مثبّت | `googleWorkspaceConnectorConfigured=true` |
| GitHub | 🟢 مثبّت | `githubConnectorConfigured=true` |
| `CELASAY_MAKER_CHECKER` | 🟢 على الوضع الآمن | `makerCheckerEnabled=true` (`route.ts:229`: يعمل ما لم يُكتب `off`) |
| `NOTION_*` · `LINEAR_*` · `DROPBOX_*` | ⚪ **لم تُقس** | العلامات الثلاث `false` — لا يفرّق بين «غير مثبّت» و«مثبّت ولم يكتمل الربط» |
| `BATTLE_VOTE_SECRET` | ⚪ لم تُقس | `battleLeaderboardSigningConfigured=false` (≥ 32 حرفًا، `battleReceipt.ts:24-26`) |
| `CELASAY_PLAN_CARD` | ⚪ لم تُقس | `planCardEnabled=false` — **والقيمة الوحيدة المقبولة هي `on`** (`route.ts:227`)، فكتابة `true` لا تفعّله |
| `TOKEN_ENCRYPTION_KEY` | 🟢 مثبّت بالاستنتاج | لا يكشفه `/api/health`، لكن سطر Drive أعلاه لا يتحقق بدونه (`googleDriveConnector.ts:115`) |

العدد المقيس من جدول §0‑أ: **9 موثَّقة + 3 لم تُقس** (الصفّ الأخير موثَّت بالاستنتاج لا بالكشف المباشر).

**الفائدة العملية للمالك:** بما أن الشرط المشترك للموصّلات الثلاثة (`clientId && clientSecret &&
serviceKey && isTokenEncryptionConfigured()`) مقطوع نصفه — فإن `SUPABASE_SERVICE_ROLE_KEY` و
`TOKEN_ENCRYPTION_KEY` موجودان فعلًا — فالناقص هو **أزواج client id/secret نفسها فقط**، لا بنية تحتية.


---

## 0) الخلاصة التنفيذية (لغير المبرمجين)

| الحالة | العدد | التفصيل |
|---|---|---|
| متغيّرات يقرأها كود الإنتاج (`src/`) | **48** | كلها موثّقة أدناه |
| مذكورة في قائمة أسرار GitHub الحالية | 12 | منها **2 غير مستخدمين إطلاقًا** (يُحذفان) |
| مذكورة في لوحة Vercel (نطاق Production) | 6 | نطاق Preview غير مُهيَّأ |
| جرد آلي من Vercel عبر الموصّل | **تعذّر** | الموصّل لا يرى المشروع: `404 Project not found` وقائمة مشاريع فارغة — يحتاج إعادة ربط بصلاحية الفريق |
| حالة التهيئة في الإنتاج | **مُقاسة عبر `/api/health`** | راجع §12: `supabaseSyncConfigured=true` · `distributedRateLimit=true` · `liveLlmProviders` ثلاثي · أربعة موصّلات `false` |

**الأولوية القصوى الآن — بعد القياس (§12):**
- `SUPABASE_SERVICE_ROLE_KEY`: **مُثبت الوجود في Production** (`supabaseSyncConfigured=true`) ⇒ لا عمل مطلوبًا عليه.
- `TOKEN_ENCRYPTION_KEY`: **مُثبت الوجود في Production بالقياس غير المباشر، لا بالكشف** — `/api/health` لا يفشيه، لكن `googleDriveConnectorConfigured=true` لا يتحقق إلا به: `src/lib/googleDriveConnector.ts:115` تشترط `clientId && clientSecret && serviceKey && isTokenEncryptionConfigured()`، و`src/lib/tokenEncryption.ts:174-176` تشترط طولًا ≥ 16. وبما أن Notion/Linear/Dropbox/GitHub تشترط نفس الشرط (`notionConnector.ts:53`، `connectors/linear.ts:58`، `connectors/dropbox.ts:58`، `connectors/github.ts:44`) فالعامل المشترك المفقود ليس مفتاح التشفير بل **أزواج client id/secret نفسها**: `NOTION_CLIENT_ID|SECRET`، `LINEAR_CLIENT_ID|SECRET`، `DROPBOX_CLIENT_ID|SECRET` (القياس من `src/`؛ و`BATTLE_VOTE_SECRET` ≥ 32 حرفًا، و`CELASAY_PLAN_CARD=on` حرفيًا). الحارس في `tests/envMatrixProductionDefaults.test.ts` يربط نصّ هذه السلسلة بالشيفرة.
- **Preview**: ما زال بلا تهيئة مؤكَّدة، وهو ما يفسّر عجز روابط المعاينة عن تسجيل الدخول.

**تصنيف الأثر — مهم:** تأكّد غياب أحدهما عن **Production** فهذا **عطل خدمة لا ميزة معطّلة**:
- بلا `SUPABASE_SERVICE_ROLE_KEY`: لا مزامنة سحابية، لا حذف بيانات، لا لوحة متصدّرين. **وهذا لم يحدث**: القياس أعلاه يقول `true`.
- بلا `TOKEN_ENCRYPTION_KEY`: كل مسار موصّل يرفض تشفير الرمز، فلا ربط Google/GitHub/Notion/Linear/Dropbox — **وهذا ما لم يُقس بعد**.

القاعدة باقية: لا يُعلَن الإنتاج مهيّأً بالكامل بلا قياس، والقياس هنا من نقطة عامة للقراءة لا من جدول منسوخ.

---

## 1) الأمان والتشفير

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `TOKEN_ENCRYPTION_KEY` | **إلزامي** (≥16 حرفًا، ويُوصى بـ32 بايت عشوائيًا `openssl rand -hex 32`) | Vercel — Production + Preview | تشفير رموز الموصّلات AES-256-GCM (`v1:iv:tag:ct`) يُرفض (مفصول تمامًا عن تواقيع HMAC) | `src/lib/tokenEncryption.ts` |
| `TOKEN_ENCRYPTION_KEY_PREVIOUS` | اختياري (فكّ تشفير فقط أثناء التدوير) | Vercel — Production + Preview | غيابه يمنع فكّ الرموز القديمة بعد تدوير `TOKEN_ENCRYPTION_KEY` قبل إعادة تشفيرها؛ لا يُشفَّر به أي رمز جديد ولا يُستخدم لأي توقيع HMAC، ويُحذف فقط بعد التحقق من اكتمال مسح جميع السجلات | `src/lib/tokenEncryption.ts` · `src/lib/userConnectorsStore.ts` |
| `BATTLE_VOTE_SECRET` | موصى به (≥32 حرفًا، مستقل للتوقيع فقط) | Vercel — Production | توقيع أصوات Battle يُعطَّل ويُعلن `/api/health` أن `battleLeaderboardSigningConfigured=false` (بلا اشتقاق احتياطي من مفاتيح التشفير) | `src/lib/battleReceipt.ts` |
| `BATTLE_VOTE_SECRET_PREVIOUS` | اختياري (≥32 حرفًا، للتحقق فقط أثناء التدوير/الانتقال) | Vercel — Production | تدوير سرّ Battle أو التحقق المؤقت من التواقيع التاريخية بلا قطع الخدمة ولا إصدار تواقيع جديدة به (يُحذف بعد انتهاء نافذة الانتقال) | `src/lib/battleReceipt.ts` |
| `SENTINEL_SECRET` | موصى به | GitHub Actions secret + Vercel Production | تصريف الطابور `POST /api/agent/queue/drain` و`GET /api/health/subsystems` يبقيان no-op صادقًا | `src/app/api/agent/queue/drain/route.ts` |
| `CRON_SECRET` | بديل مكافئ لـ`SENTINEL_SECRET` | Vercel Production | نفس الأثر — الكود يقبل أحدهما | `src/app/api/agent/queue/drain/route.ts` |
| `PURGE_TOKEN_SECRET` | موصى به (≥32 حرفًا، إلزامي عند تفعيل الحذف) | Vercel Production | يفشل مسار الحذف مغلقًا (`503 purge-not-configured`) بلا أي اشتقاق من مفاتيح التشفير | `src/lib/purgeToken.ts` |
| `PURGE_TOKEN_SECRET_PREVIOUS` | اختياري (≥32 حرفًا، للتحقق فقط أثناء التدوير) | Vercel Production | التحقق المؤقت من رموز تأكيد الحذف الصادرة خلال نافذة الـ65 ثانية السابقة دون إصدار تواقيع جديدة به (يُحذف بعد انقضاء النافذة) | `src/lib/purgeToken.ts` |
| `PREVIEW_FRAME_ANCESTORS` | اختياري | بيئة التشغيل (لا Vercel) | بلا قيمته تبقى الصفحة غير قابلة للتأطير (`SAMEORIGIN` + `frame-ancestors 'self'`) — يُفعَّل للمعاينة فقط: `https://*.e2b.app` | `src/proxy.ts` · `docs/PREVIEW-FRAME-ANCESTORS.md` |

## 2) قاعدة البيانات والهوية (Supabase)

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **إلزامي للدخول** | Vercel Production + Preview · GitHub **Variable** | كل مسارات المصادقة ترد 503 `auth-not-configured`، ولا تسجيل دخول | `src/app/api/health/route.ts` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | بديل قديم للمفتاح أعلاه | Vercel | الكود يقبل الاسمين معًا (أيّهما وُجد) | `src/app/api/health/route.ts` |
| `NEXT_PUBLIC_SUPABASE_URL` | اختياري في الكود، **مصيري في الواقع** | Vercel Production + Preview · GitHub **Variable** | يسقط إلى الافتراضي `https://yqzhgogmtscoqejuxplv.supabase.co`؛ **والإنتاج يتجاوز هذا الافتراضي** إلى مشروع آخر (`fjvwinhmqrgpegcpkwwb`) — انظر §12-ب | `src/lib/supabaseConfig.ts` |
| `SUPABASE_SERVICE_ROLE_KEY` | **للمزامنة والحذف والمتصدّرين** | Vercel Production + Preview | المزامنة السحابية، `/api/supabase/purge`، `/api/leaderboard` تُعطَّل وتُعلن `supabaseSyncConfigured=false` | `src/app/api/health/route.ts` · `src/lib/cloudSync.ts` |
| `SUPABASE_URL` | بديل للخادم | Vercel Production | يُستخدم كبديل عند غياب `NEXT_PUBLIC_SUPABASE_URL` في مسار الخدمة فقط | `src/lib/supabaseServiceEnv.ts` |
| `CELASAY_APPROVED_PROJECT_REF` | اعتماد بعد التحقق | خادم | لا تجهيز تلقائيا دون تطابق هوية المشروع | `src/lib/tenantPolicy.ts` |
| `CELASAY_PROVISIONING_USER_IDS` | مطلوب للتجربة (`true`) فقط | خادم فقط | قائمة UUID مفصولة بفواصل، حتى 100 حساب، بلا نجمة؛ لا تُقرأ حين تكون القيمة `open` | `src/lib/tenantPolicy.ts` |
| `CELASAY_PROVISIONING` | اختياري | خادم | `true` = تجربة بقائمة `CELASAY_PROVISIONING_USER_IDS` (ويُعدّ حدود الوكيل مفعّلة)؛ `open` = تجهيز تلقائي لكل حساب موثّق بعد تطابق المشروع بلا تفعيل حدود التكلفة (قرار المالك 2026-12-20)؛ غيرهما = متوقف | `src/lib/tenantPolicy.ts` |
| `CELASAY_OWNER_ID` | لتثبيت مجلد المالك | خادم | UUID المالك وحده يستخدم المجلد المثبّت | `src/lib/googleDriveConnector.ts` |
| `CELASAY_PLAN_CARD` | اختياري (تجربة المرحلة 2) | خادم | `on` فقط يفعّل بطاقة الخطة واعتماد النسخة في مسار الوكيل (`planApproval`)؛ غيابه أو غيره = مطفأ والمسار القديم حرفيًا | `src/app/api/agent/route.ts` |
| `CELASAY_MAKER_CHECKER` | اختياري (مفعّل افتراضيًا، fail-closed) | خادم | `off` فقط يُعطّل بوابة Maker–Checker (مراجعة نموذج ثانٍ مستقل للعمليات الحرجة حسب العقود)؛ غيابه أو غيره = البوابة تعمل | `src/app/api/agent/route.ts` |
| `FF_CONTEXT_ENGINE_V2` | اختياري (**مطفأ افتراضيًا**، P1-B) | خادم | `on` فقط يفعّل محرك السياق v2 في `/api/agent`: حزمة سياق محدودة بـ12,000 توكن تقديري (الموجه كاملًا أولًا، أحدث الأدوار، اقتطاع ملفات معلَّم) مع حدث قياس `agent-context` أرقامٍ فقط؛ غيابه أو غيره = المسار القديم حرفيًا (المصفوفات بالمرجع نفسه) وبقياس خط الأساس وحده، بلا SQL جديد | `src/lib/contextBuilder.ts` |
| `PCP_ENABLED` | اختياري (**مطفأ افتراضيًا**) | خادم | `true` فقط يفتح مساري روابط PCP (`/api/pcp/grants` ومدخل الوكيل)؛ غيابه أو غيره = المساران 503 `pcp-disabled`. التفعيل قرار مالك في لوحة Vercel، والمخزن يبقى Redis القائم (`UPSTASH_REDIS_REST_*`) بلا سرّ جديد | `src/lib/pcp/grants.ts` |
| `AGENT_EXECUTION_PAUSED` | اختياري | خادم | true لإيقاف قبول تنفيذ الوكيل | `src/lib/agentAllowance.ts` |
| `AGENT_USER_DAY_UNITS` | مع الحدين التاليين | خادم | وحدات الحساب اليومية | `src/lib/agentAllowance.ts` |
| `AGENT_PLATFORM_DAY_UNITS` | مع الحدين الآخرين | خادم | وحدات المنصة اليومية | `src/lib/agentAllowance.ts` |
| `AGENT_PLATFORM_MONTH_UNITS` | مع الحدين السابقين | خادم | وحدات المنصة الشهرية | `src/lib/agentAllowance.ts` |
| `AGENT_QUOTA_ENFORCEMENT` | اختياري (**مطفأ افتراضيًا**) | خادم | `1` فقط يشغّل فرض سقف الحصص التراكمي في `/api/agent` (حجز قبل المزوّد · خصم عند النجاح · استرداد عند الفشل · ٤٢٩ `quota_exceeded` بلا `Retry-After` لأن السقف لا يعاد ضبطه عند منتصف UTC · ٥٠٣ `quota-unavailable` فشلًا مغلقًا)؛ غيابه أو أي قيمة أخرى = بلا حجز إطلاقًا. **لا يُشعل قبل بذر صفوف الحصص** وإلا صار كل نداء ٥٠٣ | `src/lib/agentQuota.ts` |
| `ADMIN_USER_IDS` | للمشرفين | Vercel Production | `?deep=true` و`/api/health/subsystems` و`/api/vercel` ترفض الجميع | `src/app/api/health/route.ts` |

## 3) مزوّدو النماذج

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `OPENAI_API_KEY` | اختياري | Vercel Production (+ Preview للتجربة) | نموذج `gpt-6-luna` يغيب عن `liveLlmProviders` ويُستبعد من التوجيه | `src/app/api/health/route.ts` · `src/lib/models.ts` |
| `GEMINI_API_KEY` | اختياري | Vercel Production | `gemini-3.6-flash` يُستبعد | `src/app/api/health/route.ts` |
| `OPENROUTER_API_KEY` | اختياري | Vercel Production | مسار Claude/OpenRouter يُستبعد، وBattle يفقد المزوّد الثاني (A≠B) | `src/app/api/health/route.ts` |

> بغياب الثلاثة جميعًا يعمل التطبيق بمحرّك تجريبي مدمج — لا ينهار، لكنه لا يستدعي نموذجًا حقيقيًا. هذا حدّ مُعلَن لا فشل.

## 4) الموصّلات (OAuth) — كلها اختيارية

| المتغيّر | callback | ماذا يتعطّل بغيابه |
|---|---|---|
| `GOOGLE_CLIENT_ID` · `GOOGLE_CLIENT_SECRET` | `/api/connectors/google-drive/callback` | بطاقة Google Drive تظهر «غير مهيّأة» |
| `GOOGLE_DRIVE_PINNED_FOLDER_ID` (اختياري) | — | يُنشئ النظام مجلد `Celasay Arena Workspace` تلقائيًا (السلوك الافتراضي) · عند ضبطه، `/api/health` ينشر `googleDrivePinnedFolderDigest` (SHA-256 مقتطعة) فتثبت بوابة ما بعد النشر أن الإنتاج يشير إلى المجلد الصحيح، لا إلى أي مجلد |
| `GITHUB_CLIENT_ID` · `GITHUB_CLIENT_SECRET` | `/api/connectors/github/callback` | ربط GitHub معطّل (قراءة REST العامة تبقى عبر `GITHUB_TOKEN`) |
| `NOTION_CLIENT_ID` · `NOTION_CLIENT_SECRET` | `/api/connectors/notion/callback` | ربط Notion معطّل |
| `LINEAR_CLIENT_ID` · `LINEAR_CLIENT_SECRET` | `/api/connectors/linear/callback` | ربط Linear معطّل |
| `DROPBOX_CLIENT_ID` · `DROPBOX_CLIENT_SECRET` | `/api/connectors/dropbox/callback` | ربط Dropbox معطّل |
| `GITHUB_TOKEN` | — | تشخيصات `/api/diagnostics` بلا قراءة مستودع (REST عام يبقى) |

المرجع التفصيلي لكل مزوّد: `docs/google-workspace-oauth-setup.md` و`docs/*-connector-setup.md`.

## 5) Vercel والنشر

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `VERCEL_TOKEN` | اختياري | GitHub Actions secret + Vercel | `/api/vercel` وتقارير الحالة تفقد قراءة المشروع | `src/app/api/health/route.ts` · `tools/vercel_deploy_agent.py` |
| `VERCEL_TEAM_ID` · `VERCEL_PROJECT_ID` | تلقائي على Vercel | Vercel (System) · مثبّت في `deploy-production.yml` للـ Actions | `/api/vercel` بلا هوية فريق | `src/app/api/vercel/route.ts` |
| `VERCEL_TEAM_SLUG` · `NEXT_PUBLIC_VERCEL_TEAM_SLUG` | اختياري | Vercel | روابط لوحة الفريق في تقارير الحالة تصير افتراضية | `src/lib/vercelStatus.ts` |
| `VERCEL_GIT_COMMIT_SHA` | تلقائي | Vercel (System) | `/api/health` يعيد `commitSha:null` فلا يمكن إثبات نسخة الإنتاج | `src/lib/buildIdentity.ts` |
| `NEXT_PUBLIC_COMMIT_SHA` | بديل يدوي | Vercel | نفس الأثر عند غياب متغيّر Vercel التلقائي | `src/app/api/health/route.ts` |
| `VERCEL_GIT_COMMIT_REF` | تلقائي | Vercel (System) | `/api/nexus` يعيد `branch:null` بدل اسم فرع مخبوز في ملف مولَّد | `src/lib/buildIdentity.ts` |
| `VERCEL_DEPLOY_HOOK_URL` · `VERCEL_DEPLOY_HALTED` | اختياري | GitHub Actions secret | وكيل النشر الآلي بلا خطّاف/بلا مفتاح إيقاف — يبقىGate المحلي هو الحاكم | `tools/vercel_deploy_agent.py` |
| `DEPLOY_CONSENT_SECRET` | لوكيل النشر الآلي | Vercel Production (وGitHub Actions عند الحاجة) | إذن النشر لا يُوقَّع ⇒ الوكيل يرفض بدل أن ينشر بلا إثبات (fail-closed) | `src/lib/deployConsent.ts` |
| `DEPLOY_CONSENT_STORE` | لوكيل النشر الآلي | Vercel Production | قيمة `shared` تحتاج مخزنًا مشتركًا للحمولة؛ `off` = **منع صريح**؛ الغياب = رفض افتراضي | `src/lib/deployConsent.ts` |

## 6) العرض والبيانات الوصفية

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | اختياري | Vercel | `metadataBase` يسقط إلى `https://celasay.vercel.app`؛ يُستخدم كأصل OAuth القانوني في Vercel production إذا كان أصل HTTPS صالحًا، ويصبح بديلًا آمنًا عندما يكون أصل الطلب في preview/development غير صالح | `src/app/layout.tsx`, `src/lib/authRedirectOrigin.ts` |
| `VERCEL_ENV` | Vercel | Vercel | `production` يفعّل أصل OAuth القانوني أو البديل المعروف؛ preview/development يحتفظان بأصل الطلب الصالح (HTTPS، أو HTTP للمضيفات المحلية)، ويُسقطان الأصل التالف ويعودان إلى بديل آمن قبل إعادة التوجيه | `src/lib/authRedirectOrigin.ts` |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | اختياري | Vercel | وسم تحقّق Search Console لا يُصدَر | `src/app/layout.tsx` |
| `NODE_ENV` | يضبطه Next | بيئة التشغيل | فرق CSP (`unsafe-eval` في التطوير) وHSTS في الإنتاج | `src/proxy.ts` |

## 7) الحدّ الموزّع (Upstash / Vercel KV)

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه |
|---|---|---|---|
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | موصى به للإنتاج | Vercel Production + Preview (أو GitHub Actions لأدوات القياس) | الحدّ يبقى في ذاكرة العملية الواحدة ⇒ `distributedRateLimit:false`، وسقف المعدل غير موحّد بين المثيلات |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` | بديل تلقائي | Vercel Marketplace | الكود يقبل الاسمين (Upstash أو KV) |

الدليل: `src/lib/redis.ts` · `src/lib/rateLimit.ts` · `tools/rateLimitBackendProbe.mjs`.

## 7-ب) بوابات تشغيل تجريبية (Feature flags صريحة)

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `ENABLE_SEMANTIC_PROBE` | اختياري | Vercel (أو CI عند القياس) | القيمة `1` وحدها تُفعّل عيّنات قياس الكاش الدلالي؛ أي قيمة أخرى = **معطّل** لا «افتراضي مفعّل» | `src/lib/semanticProbe.ts` |
| `PURGE_OPS_ENABLED` | اختياري | Vercel Production | القيمة `true` وحدها تفتح مسار المحو الفعلي؛ الترحيل `20261214000000_purge_preview.sql` يبقى غير مستخدم | `src/lib/purgeControl.ts` |
| `PURGE_OPS_STORE` | اختياري | Vercel Production | مخزن استهلاك العمليات المشترك؛ غيابه ⇒ الرفض الافتراضي (لا محو بلا مخزن) | `src/lib/purgeControl.ts` |
| `DRIVE_INDEX_ENABLED` | اختياري | Vercel Production | القيمتان `1` و`true` وحدها تُفعّلان أداة `search_drive_index` للوكيل؛ غيابه ⇒ الأداة فاشلة مغلقة بلا نشر ولا لمس قاعدة البيانات (إطفاء العلم = التراجع) | `src/lib/driveIndex.ts` |

القاعدة في الأربعة: **الميزة لا تُشغَّل بالغياب** — تُشغَّل بقيمة صريحة، وهذا قرار أمان لا إهمال.

---

## 8) أسرار غير مستخدمة في المستودع — احذفها

| الاسم | المكان | مراجع في الكود |
|---|---|---|
| `AI_GATEWAY_API_KEY` | GitHub Actions secret | **0** |
| `HF_TOKEN` | GitHub Actions secret | **0** |

بقاؤهما سطح هجوم بلا وظيفة. الحارس `tests/envMatrix.test.ts` لا يفرض حذفهما، لكن القرار موثّق هنا.

## 9) لماذا GitHub ≠ Vercel

- أسرار GitHub تُحقن في **مسارات العمل** فقط (`Actions`)، ولا تصل إلى Vercel تلقائيًا.
- متغيّرات Vercel تصل إلى **التطبيق العامل** فقط، ولا تُقرأ داخل CI.
- المتغيّر العام (`NEXT_PUBLIC_*`) مكانه الصحيح في GitHub **Variables** لا Secrets، لأن قيمته تُرسَل إلى المتصفح أصلًا.
- فحص `npm run verify:owner-settings` يحتاج `NEXT_PUBLIC_SUPABASE_URL` + المفتاح القابل للنشر؛ غيابهما في CI يجعله يطبع `UNVERIFIED` بدل نتيجة.

## 10) كيف تعيد الجرد بنفسك (بلا كشف القيم)

```bash
# Vercel — أسماء ونطاقات فقط (القيم تظهر Encrypted)
vercel link && vercel env ls production && vercel env ls preview

# GitHub — أسماء فقط
gh secret list && gh variable list

# المستودع — الحارس (اتجاهان + رفض الوصول الديناميكي + فحص الأسرار)
python3 tools/env_matrix_audit.py            # like CI
python3 tools/env_matrix_audit.py --json     # تفاصيل للاستهلاك البرمجي
npm run test -- envMatrix                    # نفس الخاصية في Vitest
```

### ما يفحصه الحارس بالضبط

| الفحص | كيف | النتيجة عند الانحراف |
|---|---|---|
| متغيّر مقروء غير موثّق | مسح `src/` + `next.config.mjs` + `middleware.ts` لأنماط `process.env.X` · `process?.env.X` · وصول بقوس نصّي على process · `process.env['X']` · `import.meta.env.X` · التفكيك من الكائنين · **وغير المباشر** `const e = process.env` ثم `e.X` | فشل يسمّي المتغيّر |
| مستند يذكر اسمًا غير مقروء | مقارنة أسماء المستند (backticks) بما يقرأه الكود | فشل إلا بسبب في `tools/env_matrix_allowlist.json` |
| وصول لا يُعدّ | `process.env[key]` بفهرس غير حرفي · `Object.keys/entries/values(process.env)` · `{ ...process.env }` | فشل: لا يمكن تدقيق ما لا يُعدّ أسماءً |
| قيمة سرّية داخل المستند | `sk-` · `gsk_` · `ghp_` · `github_pat_` · `AIza` · `AKIA` · `xoxb-` · `eyJ…` · `-----BEGIN … PRIVATE KEY-----` · `sb_secret_` · `sb_publishable_` | فشل يسمّي النمط |
| تقادم الـallowlist | كل مدخل يحتاج سببًا (>15 حرفًا) ويجب أن يبقى مذكورًا في المستند | فشل |

**اختبارات سلبية مُنفَّذة 2026-12-10** (كلٌّ منها أسقط الحارس ثم أُزيل): تفكيك اسم من كائن البيئة · وصول بفهرس غير حرفي · عضو من كائن البيئة عبر كائن آخر · تفكيك من `import.meta.env` · متغيّر داخل `next.config.mjs` · اسم في المستند بلا كود · قيمة تشبه مفتاح GitHub في المستند · تعداد مفاتيح الكائن · نشر الكائن بثلاث نقاط.

> قاعدة العضوية: الاسم يُعدّ موثّقًا فقط إذا ظهر **داخل صفّ جدول** بالرمز الدقيق — ذكره في جملة شرح لا يكفي (هذا بالضبط ما كشفته جولة المراجعة الثانية).

## 11) ما لا يراه الحارس (حدود صريحة)

1. **الوصول غير المباشر عبر معامل `env`:** كان عمىً كاملًا وصار **تغطية جزئية**: الحارس يكتشف `env = process.env` ثم يجمع أسماته من الملف نفسه، فكُشفت بذلك `DEPLOY_CONSENT_SECRET` و`DEPLOY_CONSENT_STORE` و`ENABLE_SEMANTIC_PROBE` (كانت غير موثّقة). يبقى خارج التغطية: تمرير `env` إلى دالة في ملف ثالث، وبناء الاسم من ثابت (`env[CONST]`) كما في `PURGE_OPS_ENABLED` — ولهذين سبب مكتوب في الـallowlist.
2. **خارج نطاق المسح:** `tools/**` و`.github/workflows/**` و`e2e/**` تقرأ متغيّرات (مثل `L3_WRITE_BASELINE` و`E2E_PORT`) لا تخصّ تشغيل التطبيق، فلا تُوثَّق هنا.
3. **خارج نطاق المسح — أسماء مقروءة في أدوات لا في تشغيل:**

| الاسم | أين يُقرأ | لماذا خارج مصفوفة التشغيل |
|---|---|---|
| `L3_WRITE_BASELINE` | `tools/l3Baseline.mjs` | كتابة أرضية انحدار L3 — أداة قياس لا مسار طلب |
| `E2E_PORT` | `playwright.config.ts` | منفذ خادم اختبار E2E — ليس تهيئة إنتاج |

4. **الصفّ لا الصدق:** الحارس يثبت أن الاسم له صفّ في جدول، **لا أن الصفّ صادق** — صفّ وهمي يُنشأ يدويًا يمرّ. لهذا يبقى `vercel env ls` هو الفاصل بين «موثّق» و«مضبوط»، ولا يُعلَن الإنتاج سليمًا بلا ناتجه.
4. **القيم المشفّرة:** لا يقرأ الحارس أي قيمة، وهذا مقصود.

## 12) حالة التهيئة الفعلية في الإنتاج — مُقاسة

**الطريقة (بلا أسرار):** `GET https://celasay.vercel.app/api/health` — نقطة عامة للقراءة تعيد **بتّات حضور** وقيمًا نصّية، ولا تعيد أي قيمة سرّية.
**لحظة القياس:** `2026-12-10T22:23:21Z` · **commitSha المُبلَّغ:** `d42dc63` (مطابق لـ`origin/main` ⇒ ما قيس هو النسخة المنشورة فعلًا).

| البتّ | المقيس | ماذا يُثبت | ماذا لا يُثبت |
|---|---|---|---|
| `authConfigured` | **true** | مفتاح Supabase القابل للنشر موجود | أن التسجيل الذاتي معطّل (ذاك إعداد مشروع) |
| `supabaseSyncConfigured` | **true** | **`SUPABASE_SERVICE_ROLE_KEY` موجود في Production** | أن المزامنة نُفِّذت فعلًا لجلسة حقيقية |
| `distributedRateLimit` | **true** | Upstash/KV مضبوط (الجدول المنسوخ كان مبتورًا) | السلوك عبر مثيلات متعددة (§8) |
| `vercelApiConfigured` | **true** | `VERCEL_TOKEN` موجود | صلاحياته على المشروع |
| `battleLeaderboardSigningConfigured` | **true** | **`BATTLE_VOTE_SECRET` موجود** | أن التوقيع صحيح تشفيريًا |
| `googleDriveConnectorConfigured` · `googleWorkspaceConnectorConfigured` | **true / true** | زوج OAuth لـGoogle موجود | أن الربط نجح لمستخدم |
| `githubConnectorConfigured` · `notionConnectorConfigured` · `linearConnectorConfigured` · `dropboxConnectorConfigured` | **false / false / false / false** | أزواج OAuth الأربعة **غير موجودة في Production** (يطابق غيابها عن قائمة أسرار GitHub) | — |
| `liveLlmProviders` | **["openai","gemini","openrouter"]** | الثلاثة مهيّأة | جودة الاستدلال أو ميزانية الاستهلاك |

**الحالة الفرعية المقيسة:** `piiGuard=active` · `metrics=redis` · `semanticMemory=pending-migration` · `offlineQueue=pending-migration` · `connectors=no-data`.

### 12-أ) `pending-migration` — ليس خللًا في المسبار (والحكم النهائي ينتظر استعلام الإنتاج رقم 1)

نُفِّذ فحص المخطط على مشروع Supabase الذي يراه الموصل (`yqzhgogmtscoqejuxplv`، الاسم `supabase-aero-cable`، us-east-1) في `2026-12-10`:

| الفحص | النتيجة |
|---|---|
| `to_regclass('public.response_cache')` · `to_regclass('public.offline_agent_queue')` | **موجودان** (`response_cache` · `offline_agent_queue`) |
| أعمدة `response_cache` | `id, user_id, prompt_hash, embedding, prompt_text, response_text, model, created_at` |
| أعمدة `offline_agent_queue` | `id, user_id, idempotency_key, payload, status, attempts, max_attempts, last_error, result_text, created_at, updated_at` |
| صلاحيات `service_role` | `USAGE` على `public` = true · `SELECT` على الجدولين = true · `BYPASSRLS` = true (RLS مفعّل على الجدولين) |
| عدد الصفوف | **0** في الجدولين |
| سجل الترحيلات | **17 صفًّا / 16 اسمًا**؛ منها 14 لها مقابل في `supabase/migrations/`، و`20261214000000_purge_preview.sql` **غير مطبَّق**؛ و`harden_rls_and_owner_token` + `fix_rows_today_revoke` كانا بلا ملف، و`20261204000000_atomic_session_sync` مُطبَّق مرتين (الصفّ الثاني **مطابق بايتًا** لملف المستودع: md5 `0cce8b0e…7d55`، فليس مراجعة بل إعادة تنفيذ) |

**ما جرى بعد الفحص:** الملفان الغائبان استُعيدا إلى الشجرة بنصّهما الحرفي من `supabase_migrations.schema_migrations` (تحقق md5 مطابق: `8a390c8c…6b00` و`7b1a2943…0be3`)، وأُضيفا كـ`20261203145012_harden_rls_and_owner_token.sql` و`20261213000001_fix_rows_today_revoke.sql`. تعليق الملف الأول يحيل إلى `supabase/schema.sql @ 967abc1`، وهذا الملف/الالتزام **غير موجودين في المستودع** — أي أن تصلّب RLS الأصلي أُدخل من خارج الشجرة، وهو ما كان سيجعل أي مشروع جديد يُبنى من الشجرة **بلا RLS**. الملف الثاني يغلق منح `EXECUTE` لـanon على دالة العينات.

**إثبات «الجسم لم يتغيّر» بعد إضافة رأس التعليق (مقيس على الملفات الملتزمة):**

| الملف | طول الجسم | md5 الجسم بعد قصّ الرأس | md5 الحيّ في `schema_migrations` |
|---|---|---|---|
| `20261203145012_harden_rls_and_owner_token.sql` | 2543 حرفًا | `8a390c8c4fe4e16e2c7d952060c66b00` | `8a390c8c4fe4e16e2c7d952060c66b00` |
| `20261213000001_fix_rows_today_revoke.sql` | 755 حرفًا (1037 بايت) | `7b1a2943d22a7af394794b9abe310be3` | `7b1a2943d22a7af394794b9abe310be3` |

الطريقة: قصّ كل ما قبل أول سطر من الجسم ثم حساب `md5`. متطابقان ⇒ الرأس تعليق فقط، والنصّ الحيّ لم يُمَسّ.

**انحراف الإصدار — القرار المتَّخذ: توثيق صريح الآن، لا `repair` الآن.** الإصدار الحيّ لـ`fix_rows_today_revoke` على `yqzhgogmtscoqejuxplv` هو `20261208000328`، بينما ملف الشجرة `20261213000001` (لأن السحب يجب أن يأتي بعد `function_public_execute`). لذلك `supabase migration list` على ذلك المشروع **سيُظهر اختلافًا** بين المحلي والحي. لم أُجرِ `supabase migration repair` لأنه يكتب في سجل الترحيلات ولا CLI مُهيّأ في هذه الجلسة، والأثر الوظيفي صفر (الدالة مسحوبة الصلاحية فعلًا). عند الانتقال إلى CLI:

```bash
supabase migration repair --status reverted 20261208000328
supabase migration repair --status applied   20261213000001
```

**قيود إلزامية حول `repair`:** لا يُشغَّل `supabase db push` على `yqzhgogmtscoqejuxplv` قبل تنفيذ `repair` — سيفشل لأن السجل المحلي لا يطابق الحي، وهذا **مقصود لا عطل**. ولا يُتجاوَز بـ`--include-all`؛ الأمران أعلاه فقط.

**حُجّة «قراءة فقط» في ملف الفحص — صارت قائمة دوال لا قائمة كلمات:** `select` قد يستدعي دالة ذات أثر جانبي، فالحصر الفعلي هو الدوال المستدعاة. في `supabase/checks/PROD-READONLY-AUDIT.sql` ثلاث فقط وكلها مؤهَّلة: `pg_catalog.to_regclass` · `pg_catalog.has_table_privilege` · `pg_catalog.has_function_privilege`، ولا استدعاء لأي دالة في `public`. التأهيل بـ`pg_catalog.` مقصود: يمنع تظليل الدالة عبر `search_path` بتعريف في `public` — وهو الخطر العملي عند تشغيل SQL على مشروع حيّ. وأول خطوة قبل اللصق: التأكد أن المشروع المفتوح هو `fjvwinhmqrgpegcpkwwb`، وإلا فالنتيجة مضللة.**

> **تحقّق ما قبل أي دمج يمسّ `supabase/migrations/` (نُفِّذ على `#197`):** لا مسار عمل يشغّل ترحيلات — `grep -rn "db push" .github/` لا يُرجع تنفيذًا (الموضع الوحيد داخل رسالة خطأ في `queue-drain.yml`)، و`gh workflow list` يعرض ثمانية مسارات لا أحدها migrations. والدليل غير المباشر: الترحيلات على `main` منذ أيام ومع ذلك مشروع الإنتاج ناقص الجدولين ⇒ **لا تطبيق تلقائي**. أما تكامل GitHub↔Supabase في لوحة Supabase فخارج ما أقرأه (`gh api .../hooks` يرد 403) — يُتحقق منه يدويًا.

> **ليس إثباتًا:** نجاح إعادة بناء الشجرة على **PGlite** لا يعني نجاحها على Supabase؛ PGlite يحاكي `anon`/`authenticated`/schema `auth`/pgvector جزئيًا. الإثبات الحقيقي = تطبيق الملفات من الصفر على مشروع Supabase مؤقت فارغ ثم حذفه (الخطة المجانية تسمح بمشروعين نشطين، وقد يلزم إيقاف أحدهما مؤقتًا). وكذلك: تطبيق ملف في SQL Editor **لا يكتب** صفًّا في `supabase_migrations.schema_migrations`، فبعد أي تطبيق يدوي يجب إدراج الصف يدويًا أو الانتقال إلى CLI، وإلا بقي سجل الإنتاج كاذبًا.

**الخلاصة:** ادعاء README («14 ترحيلًا مطبَّقًا») **صحيح لهذا المشروع**، والجدولان **ليسا ناقصين فيه**. أي أن `pending-migration` في `/api/health` **لا يصف هذا المشروع** — وهو ما كشفه §12-ب. (تنفيذ `NOTIFY pgrst, 'reload schema'` على هذا المشروع لم يغيّر البتّ، وهذا متوقّع بعد معرفة السبب؛ إجراء غير مؤثّر على البيانات، ومُعلَن هنا للشفافية.)

### 12-ب) الإنتاج يستخدم **مشروع Supabase آخر** — انحراف تهيئة قائم

**الدليل (بلا أسرار):** `GET https://celasay.vercel.app/api/auth/oauth?provider=google` يعيد تحويلًا إلى شاشة Google، وفي `redirect_uri` الخاص بها:

```
https://fjvwinhmqrgpegcpkwwb.supabase.co/auth/v1/callback
```

هذا المضيف يُبنى من مشروع Supabase الذي يعمل عليه الإنتاج فعلًا، ومعرّفه عام (يظهر في كل طلب من المتصفح)، لا سرّي. وهو **مختلف** عن:

- افتراضي المستودع في `src/lib/supabaseConfig.ts`: `DEFAULT_SUPABASE_PROJECT_REF = 'yqzhgogmtscoqejuxplv'`؛
- المشروع الذي يراه موصل Supabase وتُطبَّق عليه الترحيلات والتحقق من RLS.

**ما يترتب على ذلك (وقائع، لا استنتاجات):**

1. `semanticMemory` و`offlineQueue` = `pending-migration` في الإنتاج: **صحيح وحقيقي** — المشروع `fjvwinhmqrgpegcpkwwb` لا يحوي `response_cache` ولا `offline_agent_queue`. أي أن **الذاكرة الدلالية وطابور الوضع غير المتصل معطّلان في الإنتاج بصمت** (الكود best-effort فلا يرمي خطأً ولا يظهر عطل للمستخدم).
2. تحقق RLS والتصلب (`harden_rls_and_owner_token`) وكل ما وثّقناه سابقًا **مُقاس على مشروع لا يخدم الإنتاج**. حالة RLS في `fjvwinhmqrgpegcpkwwb` **غير معروفة** — ولا يمكن فحصها من هذه الجلسة (الموصل لا يرى إلا المشروع الأول).
3. الجدول `agent_sessions` في المشروع الأول فيه 7 إدراجات و5 رسائل و0 صفوف حيّة — أثر استخدام سابق/تطويري، لا دليل خدمة إنتاج.
4. `external_google_enabled=false` على المشروع الأول **ليس عطلًا**: زر Google في صفحة الدخول يعمل لأن مزوّد Google مفعّل على مشروع الإنتاج (تأكيده = التحويل أعلاه). لولا هذا الفحص لكان هذا استنتاجًا خاطئًا.

**القرار المطلوب من المالك (لا يُتخذ تلقائيًا):** الترتيب المتفق عليه = **فحص RLS على مشروع الإنتاج أولًا (قراءة فقط)**، ثم تطبيق الترحيلات يدويًا (إضافية لا تمسّ بيانات). و**أُلغيت فكرة التوحيد على `yqzhgogmtscoqejuxplv`**: الإنتاج فيه مستخدمون حقيقيون وGoogle مفعّل، والنقل يعني كسر الدخول ونقل `auth.users` — مخاطرة كبيرة مقابل جدولين.

- ملف الفحص الجاهز: `supabase/checks/PROD-READONLY-AUDIT.sql` — خمسة استعلامات `select` منفصلة (وجود الجدولين · RLS وصلاحيات anon · صلاحيات تنفيذ الدوال · السياسات · سجل الترحيلات). لا يُخرج مفتاحًا ولا JWT.
- **ما يثبته `redirect_uri` وما لا يثبته:** يثبت مشروع **المصادقة** فقط. مشروع **البيانات** يُحسم بالاستعلام 1 على الإنتاج: `null` للجدولين ⇒ الاستنتاج مثبت؛ وجودهما ⇒ سبب `pending-migration` شيء آخر (schema cache أو منطق الفحص) ويُعاد التحقيق.
- `NOTIFY pgrst, 'reload schema'` نُفِّذ على `yqzhgogmtscoqejuxplv` **لا على الإنتاج**، فلا أثر له على `/api/health` الإنتاجي.

> **اصطلاح تواريخ الترحيلات (مقصود لا خطأ):** أسماء الملفات تسير على خط زمني منطقي `2026-12-03 … 2026-12-14` وليست تواريخ تنفيذ حقيقية؛ و`20261214000000_purge_preview.sql` أُضيف في `eadbf3b` اليوم بتاريخ لاحق بثلاثة أيام ليبقى **آخر** الترحيلات. القيد العملي: أي ملف جديد برقم إصدار أصغر منه سيُطبَّق قبله على قاعدة جديدة — والمستعادان (`20261203145012`, `20261208000328`) أقدم منه فهما في موضعهما الصحيح.

> **ما ظلّ غير مقيس:** `TOKEN_ENCRYPTION_KEY` · `DEPLOY_CONSENT_SECRET` · بيئة Preview · أسماء أسرار GitHub (الموصل يرد 403 ولا CLI لـVercel في هذه الجلسة) · مخطط مشروع الإنتاج نفسه (بانتظار تنفيذ المالك للاستعلامات أعلاه).

#### قرار المالك ومسار التنفيذ — 2026-12-13

**القرار (ينهي التردد أعلاه):** التوحيد على مشروع الإنتاج `fjvwinhmqrgpegcpkwwb`؛ فكرة النقل إلى `yqzhgogmtscoqejuxplv` ملغاة رسميًا. التنفيذ على الإنتاج **يدوي من لوحة التحكم** (الموصل يرفض `fjvw` بـ403)، والمسار كله مُوثّق في `docs/SUPABASE-UNIFY-KIT-AR.md` والحزمة التنفيذية `supabase/checks/PROD-UNIFY-KIT-2026-12-13.sql` (تدقيق ← جداول الجلسات و`sync_owned_session` ← الجدولان الناقصان ← تحقق؛ نصوص الإنشاء حرفيًا من الترحيلات).

- **لا نقل بيانات:** عدّ `yqzh` في هذه الجلسة = 0 جلسات · 0 رسائل · 0 ملفات. لا أرشيف يُنقل؛ التوحيد مخطط واتجاه.
- **تسجيل المستخدمين:** `disable_signup: true` على `yqzh` مُتحقَّق به عبر الموصل؛ المتبقي خطوة يدوية على `fjvw` (Authentication ← Sign Up/Providers ← Email) موصوفة في الحزمة.
- **متغيّرات Vercel (مفاتيح OAuth الأربع):** التوكن المتصل لا يرى مشروع `celasay` (404)؛ المالك يُدخلها يدويًا — الأسماء والكونسولات وروابط التحويل في جدول الحزمة.
- **الحالة المتوقعة بعد التشغيل:** `/api/health` ينقلب عن `pending-migration` في `semanticMemory` و`offlineQueue`، وتتحقق الحزمة من RLS وغياب صلاحيات `anon` على الجداول السبعة.

#### الكشف الحاسم — كيف ظهرت الجداول فعلًا (2026-12-13، بعد جلسة المالك)

**تكامل GitHub↔Supabase مفعّل على المشروع الإنتاجي:** Project Settings ← Integrations ← GitHub — المستودع `celiaelazamey-arch/celasay`، Working directory `.`، **Deploy to production: مُفعَّل**، الفرع `main`. الدليل: شاشة المالك مباشرة + التوقيت: دمج PR #220 (13:48Z) سبق ظهور `semantic_probe_samples` (التي ليست في حزمة اليدوية) مع الجدولين الناقصين معًا — التطبيق الآلي لسجل الترحيلات كاملًا بالترتيب يفسّر هذا وحده؛ وغياب أي workflow في المستودع يدفع الترحيلات (فُحصت السبعة كلها) يُبعد تفسير GitHub Actions.

- **المعنى التشغيلي:** أي دمج إلى `main` يغيّر `supabase/migrations/` = **تنفيذ SQL على الإنتاج**. وهذا يجعل مراجعة ملفات الترحيلات في الـPR مراجعةً إنتاجية بالفعل.
- **الحارس المعتمد:** لا يُدمج تغيير على `supabase/migrations/` إلا بعد مراجعة صريحة (الوكيل يعرض التغيير على المالك بشرًا كان أو عبر PR). مسار الطوارئ: تعطيل "Deploy to production" من نفس الصفحة.
- **قرار المالك (2026-12-13، «الأفضل والأحسن للنظام الإنتاجي»):** التكامل **يبقى مفعّلًا**. والحارس صار ميكانيكيًا لا نصّيًا: `tests/test_migrations_pin.py` يثبّت بصمة `supabase/migrations/` (25 ملفًا، `ccdf17dd…`) — أي تغيير على مجلد الترحيلات يُسقط الاختبار حتى تُحدَّث البصمة في الـPR نفسه بعد مراجعة صريحة، وهذا التحديث هو إقرار بأن ما رُوجع سيصل للإنتاج.
- **الحزمة اليدوية `PROD-UNIFY-KIT-2026-12-13.sql`:** الجداول طُبِّقت عبر التكامل لا عبرها — وتبقى مسارًا احتياطيًا (لو عُطِّل التكامل) + أقسام تدقيق وتحقق صالحة دائمًا.
- **ما بقي معلّقًا في هذه الصفحة:** حالة RLS على الإنتاج (استعلام `[4-ب]`) · تأكيد إغلاق التسجيل الذاتي (`disable_signup`) · اختبار حفظ/استعادة جلسة حيّ.

### الثلاثة الحرجة: ما ثبت وما بقي

| المتغيّر | الحالة | الدليل |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ **مُثبت الوجود** | `supabaseSyncConfigured=true` |
| `BATTLE_VOTE_SECRET` | ✅ **مُثبت الوجود** | `battleLeaderboardSigningConfigured=true` |
| `TOKEN_ENCRYPTION_KEY` | 🟡 **غير مقيس** | `/api/health` لا يكشفه؛ وسلامة تشفير الرموز لا تُختبر بنداء بلا جلسة |
| `DEPLOY_CONSENT_SECRET` | 🟡 **غير مقيس** | يخص وكيل النشر لا التطبيق العامل |

### ماذا يفحص `Post-deploy verify` فعلًا (تصحيح فهم شائع)

`tools/postDeployVerify.mjs` يتحقق من: `ok:true` · `status:"healthy"` · **وجود ونوع** تسع بتّات حضور · `liveLlmProviders` غير فارغة · مطابقة `commitSha`. ولا يستخدم `--require-configured` في مسار العمل، أي أن **`configured:false` يُسجَّل ملاحظة لا فشلًا**. لذلك: **أخضر ≠ مهيّأ** — والقياس أعلاه هو ما يحوّل الادعاء إلى رقم.

### سجل شفافية

- **PR #194 لم يكن توثيقًا فقط:** لمس `src/proxy.ts` و`next.config.mjs` (تفعيل تأطير المعاينة الاختياري) ⇒ الدمج أطلق نشرًا إنتاجيًا. لم يُذكر ذلك قبل سؤال الدمج، وهو نقص في الإفصاح لا في الكود؛ وسلامته مُثبتة بـ`Deploy production` + `Post-deploy verify` (٥٦ث/٥٣ث) و`commitSha` مطابق.
- القياس أعلاه أُخذ **بعد** ذلك النشر، فينطبق على `d42dc63` تحديدًا لا على «الإنتاج» عمومًا.

### قياس الإنتاج للحصص — 2026-12-26 (مخرج المالك من SQL Editor على `fjvwinhmqrgpegcpkwwb`)

```
migrations_registered,workspace_quotas,reservations,quota_policy,ensure_fn,policies,anon_can_exec,auth_can_read
3,workspace_quotas,workspace_quota_reservations,quota_policy,ensure_workspace_quota(uuid),0,false,false
```

**ماذا يُثبت هذا السطر:** الترحيلات 22 و24 و25 مسجّلة على مشروع الإنتاج · الكائنات الأربعة موجودة · RLS منعٌ افتراضي بلا سياسات · `anon` لا ينفّذ دالة البذر و`authenticated` لا يقرأ `quota_policy`. **وماذا لا يُثبت:** أن `quota_policy` مضبوطة (لا صفّ بعد ⇒ البذر خامل)، ولا أن الفرض مفعّل (`AGENT_QUOTA_ENFORCEMENT` لم يُضبط)، ولا حالة `disable_signup`.

**الأثر على الخطة:** العائق الوحيد المتبقي للإشعال كان غياب الجداول — وقد سقط. صار الإشعال ثلاث خطوات: إدراج صفّ السياسة · (اختياري) بذر القدامى · ضبط العلم وإعادة النشر.

### تفعيل سقف الحصص — الخطوات بالترتيب (لا تُنفَّذ من الوكيل)

1. تأكيد وجود `workspace_quotas` و`workspace_quota_reservations` و`quota_policy` و`ensure_workspace_quota`
   على مشروع الإنتاج `fjvwinhmqrgpegcpkwwb` (الموصل لا يراه: 403 — التنفيذ من لوحة التحكم).
2. اختيار السقف وكتابته صفًّا واحدًا: `insert into public.quota_policy (id, default_limit) values (true, 50)` — **قرار المالك 2026-12-26: ٥٠ وحدة** (الوحدة = نداء وكيل واحد)؛ رفعه لاحقًا `update public.quota_policy set default_limit = N, updated_at = now() where id` بلا ترحيل ولا نشر
   — بلا هذا الصفّ يبقى `ensure_workspace_quota` على `P0011` والفرض فشلًا مغلقًا للجميع.
3. (اختياري) بذر الحسابات القائمة: `select public.ensure_workspace_quota(id) from auth.users;`
4. `AGENT_QUOTA_ENFORCEMENT=1` في Vercel Production ثم إعادة نشر.
5. قياس: نداء وكيل واحد ⇒ ٢٠٠ وخصم واحد؛ نداء فاشل ⇒ استرداد؛ حساب بلا صفّ ⇒ ٥٠٣ (لا ٢٠٠ بلا سقف).
6. تحقّق مسبق/لاحق كامل بقراءة فقط: `supabase/checks/PROD-QUOTA-VERIFY-2026-12-26.sql` (سبعة استعلامات: الترحيلات · الكائنات · RLS · الصلاحيات · تنفيذ الدالة · حالة السياسة · عدد الحسابات بلا صفّ حصة).

**ترتيب غير قابل للعكس:** الخطوة 2 قبل 4. عكسُهما يجعل الوكيل معطّلًا لكل من لا صفّ له.
