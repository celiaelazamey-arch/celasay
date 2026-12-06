# تقرير التحقق والمعالجة — 6 ديسمبر 2026

- **الفرع:** `arena/0e85fd43-celasay` (بدأ من `515969e4` PR #74؛ حُدّث بعد دمج PR #75 `6f7d3277` وPR #76 `14b80564`)
- **تحديث (2026-12-06، الفرع `arena/56c1ab90-celasay` من `10cc109`):** أُضيفت بوابة تغطية صريحة + تغطية كاملة لبيانات الواجهة، وأُغلق الحدّ **G1** بتأكيد `commitSha` حيّ من خارج الصندوق (§3-ب، §4).

- **نوع المستند:** مرجعي / سجل أدلة
- **الأدوات:** [`tools/verify_real.py`](../tools/verify_real.py) (v2 — مكتبة بايثون القياسية فقط، بلا تكلفة) + [`tools/evidence/real-verification-2026-12-06.json`](../tools/evidence/real-verification-2026-12-06.json)

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
python3 tools/verify_real.py --probe-local
```

---

## 1. ما أُصلح فعليًا على الإنتاج الحي (Supabase `yqzhgogmtscoqejuxplv`)

| البند | الحالة قبل | الإجراء المنفّذ | التحقق بعد |
|---|---|---|---|
| ترحيل `claim_idempotency` | غائب عن القاعدة الحية (`sync_owned_session` بـ 7 معاملات؛ 4 جداول فقط) ⇒ أي `claim` بمفتاح يُعيد `502` | تطبيق `20261207000000_claim_idempotency.sql` كترحيل `20261206081339` (`claim_idempotency`) | 5/5 جداول بـ `RLS=true` و`0` سياسات · `0` منح لـ `anon`/`authenticated`/`PUBLIC` · توقيع واحد بـ 8 معاملات (`EXECUTE` محصور في `service_role`) |
| `uri_allow_list` في Auth | تضمّن نطاقين مفتوحين: `https://*.e2b.app` و`https://celasay-*.vercel.app` | إزالة النطاقين المفتوحين والإبقاء على `celasay.vercel.app` و`localhost`/`127.0.0.1` فقط | قراءة `get_auth_config` بعد التحديث: 6 روابط صريحة، `disable_signup=true`، `refresh_token_rotation_enabled=true` |

## 2. ما أُصلح في المستودع (بوابات 2027 — تكلفة 0$)

- **تتبّع SHA النشر في `/api/health`:** إظهار `commitSha` غير سرّي من `VERCEL_GIT_COMMIT_SHA` (متحقَّق منه بـ `/^[0-9a-f]{7,40}$/i` وإلا `null`) مع دعم `--expected-sha` و`--require-sha` في `tools/postDeployVerify.mjs` لكشف حالات توقف النشر (مثل `api-deployments-free-per-day`) بدل النجاح الأخضر الكاذب.
- **تكافؤ تحديد المعدّل و`Cache-Control` على سطح المصادقة:** إضافة `enforceRateLimit` و`Cache-Control: private, no-store` على `api/auth/{callback,oauth,session,signout}`، وتثبيت `Cache-Control: private, no-store` كافتراضي لكل `/api/:path*` في `next.config.mjs`.
- **ترقية `tools/verify_real.py` (v2):** إغلاق ثغرات النجاح الصامت (`typecheck` و`build` و`npm audit` تقلب القرار فورًا إلى `NO-GO` عند الفشل)، إضافة مسح أمني ثابت (`--static-only`) وفحص `next start` محلي (`--probe-local`)، وتغطيته بـ 8 اختبارات `unittest` في `tests/test_verify_real.py`.
- **تصلّب GitHub Actions:** نقل `steps.probe.outputs.*` إلى `env:` في `sentinel.yml`، رفع `post-deploy-verify.yml` إلى Node 24 مع `--expected-sha "$EXPECTED_SHA" --require-sha` (بوابة إلزامية بعد تفعيل `commitSha` حيًا)، وإضافة `timeout-minutes` وبوابة بايثون السريعة إلى `ci.yml`.
- **إصلاح `.github/workflows/welcome.yml` (PR #76 — `14b80564`):** إزالة `pull_request_target` (المقيّد افتراضيًا من GitHub على المستودعات العامة — `25/25 startup_failure`) والإبقاء على `issues: [opened]` فقط، تقليص `pull-requests` إلى `read`، وتحديث مدخلات `actions/first-interaction@v3.1.0` إلى `snake_case` (`repo_token`, `issue_message`, `pr_message`). أُثبت حيًا عبر الـ Issue التجريبي المغلق `#77` (تشغيل `47633257686` · `success` خلال `10s` · تعليق `github-actions[bot]` رقم `7455136263`).
- **تنظيف `tools/readinessScore.mjs` وتزامن التوثيق:** إزالة المتغيرات الميتة، حساب عدد الحدود `R[1-9]` ديناميكيًا، وإصلاح رابط `SECURITY.md` وإشعار الترخيص في `CONTRIBUTING.md`.
- **أداة إثبات لمحدِّد المعدّل (`tools/distributedRateLimitProbe.mjs`):** كان البند G2 موثقًا بنوع الإعداد لا بسلوك مقيس، والعائق «اختبار مصرّح به». الآن الأمر جاهز: دفعة طلبات بتوازٍ محدود على مسار عام، حكم نقي `evaluateBurst()` (429 في الموضع المتوقع، هامش توازٍ صريح، `Retry-After`، رفض 5xx وفشل الشبكة)، و`scope` في المخرجات يعلن ما لا تُثبته الأداة. رفض أمان مدمج: لا مضيف بعيد بلا `--yes`، ولا `http` لمضيف بعيد، والمسار يجب أن يبدأ بـ`/api/`. 13 اختبارًا، بلا شبكة خارجية.
- **استرجاع سياق الملفات بدل القصّ الأعمى (`src/lib/repoRetrieval.ts`):** كان الطلب يرسل أول 12 ملفاً حتى سقف 60k حرفاً، فأي ملف ذي صلة بعد المرتبة 12 لا يراه النموذج إطلاقاً. الآن يُرتَّب السياق بصلته بالسؤال عبر خلايا البحث العربية القائمة (تطبيع + جذور)، مع ميزانية صريحة (12 ملفاً · 60k حرفاً · 12k لكل ملف) وقصّ لا يتجاوزها. **بلا أي اعتمادية أو خدمة جديدة**؛ وبلا مطابقة يعود الترتيب الأصلي حرفياً، فلا انحدار لسلوك سابق. الحدّ مُوثَّق في `docs/KNOWN-LIMITS.md §4` (معجمي لا متجهات، ومسح أول 8k حرف).
- **ضوابط توليد قابلة للطلب (temperature / top_p / seed):** كانت `temperature` مكتوبة ثابتة (0.4 غير البثّ، 0.5 للبثّ) ولا `top_p` ولا `seed`. صار بإمكان العميل تمريرها وتُقصَّى حدودها في المسار (0–1.5 · 0.01–1 · 0–2³¹−1 صحيحاً) قبل وصولها للمزوّد. الاختبار يقيس **جسم الطلب الفعلي**: التطابق الحرفي عند غياب الضوابط، ومرور القيم كما طُلبت، و`seed: 0` قيمة لا غياب، ونفس الـseed ⇒ نفس الحمولة.
 فُصلت حلقة `tools/postDeployVerify.mjs` إلى `runVerification()` وقرارات `tools/sentinelNotify.mjs` إلى `sendAlert()`، وبقيت `main()` قشرة تُضبط `process.exitCode` فقط. السبب مباشر: العمليّة الفرعية لا تُحتسب في تغطية V8، فكانت الطبقة التي تقرّر أحمر/أخضر في CI **غير مقيسة**. الآن `tools` ارتفع من **46.09% → 67.74%** statements (و74.28% branches)، والكل من **89.04% → 89.88%**، مع 14 اختباراً جديداً (حلقة إعادة المحاولة، أخطاء HTTP، جسم غير قابل للتحليل، غياب SHA، رفض الحمولة السرّية، webhook 2xx/500/غير قابل للوصول، وأكواد الخروج الفعلية).
- **سطح موصّلات OAuth في e2e:** أُضيفت 4 سيناريوهات (20 اختباراً إجمالاً × مشروعين) تشتقّ الـ22 مساراً **من الشجرة** لا من قائمة يدوية، وتثبت أن كل مسار يفشل مغلقاً (401/503) بلا جلسة، وأن الـPOST-only لا يهرب عبر GET (405)، وأن `disconnect` يرفض POST مجهولاً — أي أن «العقد الموحّد» مُختبر على السطح كله لا على عيّنة.
- **بوابة تغطية صريحة (2026-12-06):** عتبات `statements 86 · branches 76 · functions 88 · lines 89` في `vitest.config.mts` + خطوة `Coverage thresholds (no silent regression)` في `ci.yml`. قبلها لم يكن هناك أي حارس انحدار للتغطية — كانت رقمًا يُعرض ولا يمنع شيئًا. القياس المرجعي لحظة التثبيت: `89.04 / 79.6 / 91.16 / 91.91` على 45 ملفًا و555 اختبارًا.
- **إصلاح بوابة ما بعد النشر (بعد دمج #89، `8bf6c3a`):** فشل تشغيل `Post-deploy verify` الأول لهذا الالتزام لأن ميزانية الانتظار كانت 8×20s≈2m40s، بينما الإنتاج خدم `8bf6c3ae` فعليًا في `17:09:23Z` (~4 دقائق بعد الدمج) — أي أن الـalias تأخّر عن البوابة لا أن النشر فشل (حالة الـcommit عند Vercel: `success` لكلا المشروعين). التصحيح: `--attempts 15 --delay-ms 20000` (≈5 دقائق) داخل `timeout-minutes: 10`، مع تسجيل القياس في تعليق الـworkflow.
- **تغطية بيانات الواجهة (`src/data/arenaData.ts`):** كانت `45.45%` statements و`0%` functions (الأسطر 317–566 غير مغطاة)؛ أُضيف `tests/arenaData.test.ts` — **16 اختبارًا** تثبّت عقود الملفات المزروعة (اتساق `index.html` مع `app.js` و`styles.css`، نظافة الفرق، الطوابع الزمنية) واتساق لوحة الصدارة وثنائية نصوص الواجهة وحالة الموصّلات الصادقة → **100%** على كل المقاييس.


## 3. لقطة `/api/health` الحيّة (`2026-12-06T09:29:46.097Z` — بعد PR #76)

- `ok: true`, `status: "healthy"`, `commitSha: "14b805644727f4ab007c48de395fd708cc3aeb57"` *(يطابق `main` حرفيًا؛ سبقه `6f7d327783c80df1a99fb61096969f3b5b264f7c` بعد PR #75)*
- **مفعّل (`true`):** `authConfigured` · `supabaseSyncConfigured` · `distributedRateLimit` · `vercelApiConfigured` · `googleDriveConnectorConfigured` · `liveLlmProviders: ["openai", "gemini", "openrouter"]`
- **غير مهيأ بصدق (`false`):** `githubConnectorConfigured` · `notionConnectorConfigured` · `linearConnectorConfigured` · `dropboxConnectorConfigured` *(مفاتيح OAuth غير مضبوطة في Vercel حاليًا)*

### 3-ج. حالة الإنتاج بعد دمج #90 (`1dee4dc`) — حمراء بحق

- Vercel لم ينشر هذا الـcommit: حالة الـcommit تقول حرفيًا `Deployment rate limited — retry in 24 hours` على مشروع `celasay`، بينما مشروع `celasay-m63k` نشر بنجاح.
- `/api/health` الحيّ ظلّ يخدم `8bf6c3a` حتى `17:17:39Z` — أي **الإنتاج متأخّر عن `main` بلا تعتيم**، والبند `Post-deploy verify` فشل مرتين: الأولى بسبب ميزانية انتظار قصيرة على `8bf6c3a` (أُصلحت إلى 15×20s)، والثانية لأن **لا نشر حدث أصلًا** بسبب الحصة.
- ما لم يحدث: لا «إصلاح» بتخفيف الفحص ولا تلوين النتيجة. البوابة تفعل ما صُمّمت له: ترفض أن تُسمّى النسخة القديمة «مطابِقة».

**كيف يُغلق:** نشر تلقائي لأول دفع إلى `main` بعد انتهاء نافذة الحصة (24 ساعة)، أو إعادة نشر يدوية من لوحة Vercel؛ حينها يجب أن يظهر `commitSha` = رأس `main` ويصبح التشغيل أخضر بلا أي تعديل.

### 3-ب. لقطة رأس `main` الحالي (`2026-12-06T15:44:23.529Z` — بعد دمج PR #86)

مصدرها **قراءة خارجية** (`Arena fetch_page`)، لأن `urllib` داخل صندوق العمل لا يستطيع الوصول إلى `celasay.vercel.app` (TLS مغلق) — ولهذا يبقى بند G1 موسومًا `verified-bounded` **داخل الصندوق فقط**، بينما هو مُغلق بالدليل الخارجي هنا.

- `ok: true`, `status: "healthy"`, `commitSha: "10cc109778b2005472f1de72cd107c25bd57b8a7"` = **رأس `main` حرفيًا** (لا تأخّر نشر).
- **مفعّل (`true`):** `authConfigured` · `supabaseSyncConfigured` · `distributedRateLimit` · `vercelApiConfigured` · `googleDriveConnectorConfigured` · `liveLlmProviders: ["openai", "gemini", "openrouter"]`
- **غير مهيأ بصدق (`false`):** الموصّلات الأربعة نفسها — لم تتغيّر، ولم يُدّعَ غير ذلك.


## 4. حالة الحدود وإجراءات المالك

| المعرّف | البند | الحالة / الإغلاق |
|---|---|---|
| G1 | تطابق `commitSha` الحيّ مع رأس `main` | **مُغلق (2026-12-06):** `/api/health` الحيّ أرجع `10cc109778b2005472f1de72cd107c25bd57b8a7` = رأس `main` بعد PR #86 (قراءة خارجية موثّقة في §3-ب). يبقى الوسم `verified-bounded` **داخل الصندوق** فقط لأن `urllib` محجوب هناك — لا ادّعاء أبعد من ذلك. |
| R1 | حدّ النشر اليومي في Vercel (`api-deployments-free-per-day`) | **أُعيد فتحه (2026-12-06T17:17Z):** حالة الـcommit \`1dee4dc\` تحمل من Vercel صراحةً \`Deployment rate limited — retry in 24 hours\` (المشروع \`celasay\`) بينما \`celasay-m63k\` نجح؛ فالإنتاج مثبَّت على \`8bf6c3a\` والبوابة حمراء **بحق**. لا علاقة للأمر بالكود: CI وCodeQL وe2e على \`1dee4dc\` خضراء. الحالة السابقة لهذا اليوم: **مُغلق (2026-12-06):** أُعيد فتح النافذة ونُشر PR #75 (`6f7d3277`، `08:31:39Z`) وPR #76 (`14b80564`، `09:28:16Z`)، وتحقّق `post-deploy-verify` (`47633223061`) وفحص `/api/health` المباشر من `commitSha`، ثم شُدّد الفحص بـ `--require-sha`. | **تحديث 19:52Z:** النشر عاد و`/api/health` الحيّ أرجع `commitSha: 0b9d352…` بعد `8bf6c3a…` — أي أن الإنتاج لحق برأس `main` السابق؛ آخر دمج `ccf9611` (مستندات) لم يصل بعد، وبوابة `post-deploy-verify` الخاصة به (`47693962527`) فشلت بحق، فالبند يبقى **مفتوحًا جزئيًا** لا مُغلقًا.
| O2 | فشل بدء `.github/workflows/welcome.yml` (`25/25 startup_failure`) | **مُغلق (PR #76):** أُزيل `pull_request_target` وأُصلحت مدخلات `v3.1.0`؛ نجح التشغيل الحي `47633257686` على Issue `#77` (مغلق `not_planned`). |
| R2 | الإثبات التشاركي لـ Redis Rate Limit عبر مثيلات متعددة | **صار قابلًا للتنفيذ بأمر واحد (2026-12-06):** `node tools/distributedRateLimitProbe.mjs --url https://celasay.vercel.app --path /api/auth/signin --requests 30 --concurrency 5 --expect-limit 20 --yes` يطلق دفعة، ويتحقق من 429 في الموضع المتوقع + `Retry-After` + غياب 5xx، ويكتب حكمًا JSON صريحًا بما يُثبت وما لا يُثبت. يبقى **محدودًا** كمًّا: تشغيل واحد يُثبت أن الحدّ يُفعَّل من هذه الشبكة، لا أن العدّاد مشترك بين النسخ — لذلك يبقى الإثبات المتقاطع تشغيلين من شبكتين مختلفتين. |
| R3 | استدعاء LLM حي | **محدود:** التوصيل مختبر و3 مزوّدين مفعّلون حيًا؛ لم يُنفق توكن ضمن التحقق. |
| O1 | 3 إعدادات مالك في GitHub + Dependabot alerts | **مفتوح (بيد المالك):** `GH_TOKEN` في الصندوق يُعيد `403` رغم `admin:true` (`docs/OWNER-SETTINGS.md` §8). |
| O3 | `password_hibp_enabled = false` في Supabase Auth | **مؤجّل (خطة Pro):** غير متاح في الخطة المجانية. |
| R4 | سياسة الاحتفاظ بالبيانات (TTL) | **مُغلق حيًا (2026-12-06):** الترحيل `retention_policy` (`20261206185216`) مطبّق على `yqzhgogmtscoqejuxplv`؛ الدالتان موجودتان بصلاحية `service_role` وحدها وبلا `security definer`؛ ومهمة `pg_cron` اليومية `celasay-retention-daily` (03:15 UTC، `jobid=1`) نُفِّذت بنجاح مرتين في اختبار مجدول (`cron.job_run_details` ⇒ `succeeded`). وأُثبت الحذف الفعلي داخل معاملة أُرجعت: جلسة 200 يوم + رسالتها + ملفها اختفت، والحديثة بقيت، وبلا بقايا بعد `rollback`؛ و`purge_expired_data(0)` رُفض بـ`22023`. **يبقى محدودًا:** لا مسار API ولا زر واجهة للحذف الفوري (يلزم SQL بيد المالك) — [`docs/DATA-RETENTION.md`](DATA-RETENTION.md). |
| P3 | الدالة القديمة `public.sync_agent_session` | **خارج النطاق الآن:** غير مستدعاة ومحصورة في `service_role`؛ تأجيل حذفها يتفادى مسّ القاعدة الحية بلا مكسب فوري. |
