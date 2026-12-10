# مصفوفة متغيّرات البيئة — `docs/ENV-MATRIX.md`

مرجع دائم يجيب على ثلاثة أسئلة لكل متغيّر: **هل هو إلزامي؟ · أين يجب أن يوجد؟ · ماذا يتعطّل بغيابه؟**
لا تُكتب هنا أي **قيمة** سرّية — أسماء فقط. الحارس الآلي: `tests/envMatrix.test.ts` يفشل إن استخدم الكود متغيّرًا غير مذكور هنا، أو إن ظهرت قيمة تشبه سرًّا داخل هذا الملف.

**هذا المستند يصف «العقد» لا «الحالة»:** ما يحتاجه الكود ليشتغل فعلًا، لا ما هو مضبوط الآن.
حالة التهيئة الفعلية على Vercel **غير مُتحقَّق منها آليًا** (انظر §0 و§12)، فقراءة صفٍّ هنا لا تعني أن المتغيّر مضبوط.

> آخر تحديث: 2026-12-10 · الفرع `arena/88f9f874-celasay`

---

## 0) الخلاصة التنفيذية (لغير المبرمجين)

| الحالة | العدد | التفصيل |
|---|---|---|
| متغيّرات يقرأها كود الإنتاج (`src/`) | **36** | كلها موثّقة أدناه |
| مذكورة في قائمة أسرار GitHub الحالية | 12 | منها **2 غير مستخدمين إطلاقًا** (يُحذفان) |
| مذكورة في لوحة Vercel (نطاق Production) | 6 | نطاق Preview غير مُهيَّأ |
| جرد آلي من Vercel عبر الموصّل | **تعذّر** | الموصّل لا يرى المشروع: `404 Project not found` وقائمة مشاريع فارغة — يحتاج إعادة ربط بصلاحية الفريق |

**الأولوية القصوى:** `TOKEN_ENCRYPTION_KEY` و`SUPABASE_SERVICE_ROLE_KEY` على Vercel بنطاق **Production + Preview**.

**تصنيف الأثر — مهم:** إن تأكّد غياب أي منهما عن **Production** (لا عن جدولٍ منسوخ)، فهذا **عطل خدمة لا ميزة معطّلة**:
- بلا `SUPABASE_SERVICE_ROLE_KEY`: لا مزامنة سحابية، لا حذف بيانات، لا لوحة متصدّرين (`supabaseSyncConfigured=false`).
- بلا `TOKEN_ENCRYPTION_KEY`: كل مسار موصّل يرفض تشفير الرمز، فلا ربط Google/GitHub/Notion/Linear/Dropbox.

ولا يجوز اعتبار الإنتاج سليمًا قبل تأكيدهما بـ `vercel env ls production`.

---

## 1) الأمان والتشفير

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `TOKEN_ENCRYPTION_KEY` | **إلزامي** (≥16 حرفًا) | Vercel — Production + Preview | تشفير رموز الموصّلات AES-256-GCM (`v1:iv:tag:ct`) يُرفض، وتوقيع Battle يفقد مفتاحه | `src/lib/battleReceipt.ts` |
| `BATTLE_VOTE_SECRET` | موصى به | Vercel — Production | توقيع أصوات Battle يُعطَّل ويُعلن `/api/health` أن `battleLeaderboardSigningConfigured=false` | `src/lib/battleReceipt.ts` |
| `BATTLE_VOTE_SECRET_PREVIOUS` | اختياري | Vercel — Production | تدوير المفتاح بلا قطع الخدمة (يُحذف بعد انتهاء صلاحية القديم) | `src/lib/battleReceipt.ts` |
| `SENTINEL_SECRET` | موصى به | GitHub Actions secret + Vercel Production | تصريف الطابور `POST /api/agent/queue/drain` و`GET /api/health/subsystems` يبقيان no-op صادقًا | `src/app/api/agent/queue/drain/route.ts` |
| `CRON_SECRET` | بديل مكافئ لـ`SENTINEL_SECRET` | Vercel Production | نفس الأثر — الكود يقبل أحدهما | `src/app/api/agent/queue/drain/route.ts` |
| `PURGE_TOKEN_SECRET` | اختياري | Vercel Production | رمز تأكيد الحذف يُشتق من مفتاح آخر بدلًا منه (لا يفشل) | `src/lib/purgeToken.ts` |
| `PREVIEW_FRAME_ANCESTORS` | اختياري | بيئة التشغيل (لا Vercel) | بلا قيمته تبقى الصفحة غير قابلة للتأطير (`SAMEORIGIN` + `frame-ancestors 'self'`) — يُفعَّل للمعاينة فقط: `https://*.e2b.app` | `src/proxy.ts` · `docs/PREVIEW-FRAME-ANCESTORS.md` |

## 2) قاعدة البيانات والهوية (Supabase)

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **إلزامي للدخول** | Vercel Production + Preview · GitHub **Variable** | كل مسارات المصادقة ترد 503 `auth-not-configured`، ولا تسجيل دخول | `src/app/api/health/route.ts` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | بديل قديم للمفتاح أعلاه | Vercel | الكود يقبل الاسمين معًا (أيّهما وُجد) | `src/app/api/health/route.ts` |
| `NEXT_PUBLIC_SUPABASE_URL` | اختياري | Vercel Production + Preview · GitHub **Variable** | يسقط إلى الافتراضي `https://yqzhgogmtscoqejuxplv.supabase.co` | `src/lib/supabaseConfig.ts` |
| `SUPABASE_SERVICE_ROLE_KEY` | **للمزامنة والحذف والمتصدّرين** | Vercel Production + Preview | المزامنة السحابية، `/api/supabase/purge`، `/api/leaderboard` تُعطَّل وتُعلن `supabaseSyncConfigured=false` | `src/app/api/health/route.ts` · `src/lib/cloudSync.ts` |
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
| `VERCEL_GIT_COMMIT_SHA` | تلقائي | Vercel (System) | `/api/health` يعيد `commitSha:null` فلا يمكن إثبات نسخة الإنتاج | `src/app/api/health/route.ts` |
| `NEXT_PUBLIC_COMMIT_SHA` | بديل يدوي | Vercel | نفس الأثر عند غياب متغيّر Vercel التلقائي | `src/app/api/health/route.ts` |
| `VERCEL_DEPLOY_HOOK_URL` · `VERCEL_DEPLOY_HALTED` | اختياري | GitHub Actions secret | وكيل النشر الآلي بلا خطّاف/بلا مفتاح إيقاف — يبقىGate المحلي هو الحاكم | `tools/vercel_deploy_agent.py` |

## 6) العرض والبيانات الوصفية

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه | الدليل |
|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | اختياري | Vercel | `metadataBase` يسقط إلى `https://celasay.vercel.app` | `src/app/layout.tsx` |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | اختياري | Vercel | وسم تحقّق Search Console لا يُصدَر | `src/app/layout.tsx` |
| `NODE_ENV` | يضبطه Next | بيئة التشغيل | فرق CSP (`unsafe-eval` في التطوير) وHSTS في الإنتاج | `src/proxy.ts` |

## 7) الحدّ الموزّع (Upstash / Vercel KV)

| المتغيّر | إلزامي؟ | أين | ماذا يتعطّل بغيابه |
|---|---|---|---|
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | موصى به للإنتاج | Vercel Production + Preview (أو GitHub Actions لأدوات القياس) | الحدّ يبقى في ذاكرة العملية الواحدة ⇒ `distributedRateLimit:false`، وسقف المعدل غير موحّد بين المثيلات |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` | بديل تلقائي | Vercel Marketplace | الكود يقبل الاسمين (Upstash أو KV) |

الدليل: `src/lib/redis.ts` · `src/lib/rateLimit.ts` · `tools/rateLimitBackendProbe.mjs`.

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
| متغيّر مقروء غير موثّق | مسح `src/` + `next.config.mjs` + `middleware.ts` لأنماط `process.env.X` · `process.env['X']` · `import.meta.env.X` · `const { X } = process.env` | فشل يسمّي المتغيّر |
| مستند يذكر اسمًا غير مقروء | مقارنة أسماء المستند (backticks) بما يقرأه الكود | فشل إلا بسبب في `tools/env_matrix_allowlist.json` |
| وصول ديناميكي | `process.env[key]` حيث `key` ليس نصًّا حرفيًا | فشل: لا يمكن تدقيق ما لا يُعدّ أسماءً |
| قيمة سرّية داخل المستند | `sk-` · `gsk_` · `ghp_` · `github_pat_` · `AIza` · `eyJ…` · `-----BEGIN … PRIVATE KEY-----` · `sb_secret_` · `sb_publishable_` | فشل يسمّي النمط |
| تقادم الـallowlist | كل مدخل يحتاج سببًا (>15 حرفًا) ويجب أن يبقى مذكورًا في المستند | فشل |

**اختبارات سلبية مُنفَّذة 2026-12-10** (كل واحدة أسقطت الحارس ثم أُزيلت): تفكيك «PROBE_DESTRUCT» من process.env · وصول ديناميكي «process.env[k]» · «import.meta.env.PROBE_META» · «process.env.PROBE_NEXT_CONFIG» داخل next.config.mjs · اسم في المستند بلا كود «PROBE_DOC_ONLY» · قيمة «ghp_…» في المستند.

## 11) ما لا يراه الحارس (حدود صريحة)

1. **الوصول غير المباشر عبر معامل `env`:** مثل `resolveUpstashCredentials(env = process.env)` ثم `env.UPSTASH_…` في `src/lib/redis.ts`. هذه الأسماء مُدرجة في `tools/env_matrix_allowlist.json` **بسبب مكتوب**، لا لأن الحارس رآها.
2. **خارج نطاق المسح:** `tools/**` و`.github/workflows/**` و`e2e/**` تقرأ متغيّرات (مثل `L3_WRITE_BASELINE` و`E2E_PORT`) لا تخصّ تشغيل التطبيق، فلا تُوثَّق هنا.
3. **الصحّة لا الوجود:** الحارس يثبت أن الاسم موثّق، لا أن قيمته صحيحة أو موجودة في Vercel.
4. **القيم المشفّرة:** لا يقرأ الحارس أي قيمة، وهذا مقصود.

## 12) حالة التهيئة (غير مُتحقَّق منها آليًا)

| ما نعرفه | الدليل | ما لا نعرفه |
|---|---|---|
| الموصلّ Vercel لا يرى المشروع (`404`) ولا أي مشروع في قائمة الفريق | محاولات `list_env_vars` / `list_projects` / `list_teams` في 2026-12-10 | هل المتغيّرات موجودة على Vercel أصلًا |
| جدول الفريق أظهر 6 صفوف بنطاق Production فقط | نسخة بصرية من اللوحة | هل الجدول مبتور أم كامل |
| نطاق Preview بلا تهيئة مؤكَّدة | نفس الجدول | ما الذي يعمل في روابط المعاينة |

لإغلاق هذه الفجوة: `vercel env ls production && vercel env ls preview` (أسماء ونطاقات فقط) ثم تُضاف النتائج إلى هذا الجدول بالتاريخ.

> إن أردت جردًا آليًا من داخل المحادثة: يجب إعادة ربط موصّل Vercel بصلاحية الفريق `team_ubevSn7SuqnPhhBKARvtDqtQ` — الموصّل الحالي يرى صفر مشاريع ويُعيد `404` للمشروع، فلا يجوز الادّعاء بأن الجرد تم.
