# وكيل النشر الحتمي لـ Vercel — `tools/vercel_deploy_agent.py`

> دليل تشغيل ومرجع تقني (How-To + Reference) لوكيل نشر الإنتاج ببايثون القياسية (`stdlib`). يلتزم بقواعد [`docs/DOC-STYLE.md`](DOC-STYLE.md): لا اعتماديات خارجية، لا أسرار في السجلات أو الإشعارات، ولا ادّعاء نجاح قبل تحقق عقد `/api/health`.

## المتطلبات المسبقة

- **Python 3.10+** (المكتبة القياسية فقط: `http.client`, `ssl`, `socket`, `email.utils`, `subprocess` — بلا `pip install`).
- **Node 24 أو 26** مع تثبيت الحزم (`npm ci`) لتشغيل بوابات `readinessScore` أو `--run-vitest`.
- للنشر الفعلي (`deploy`): ضبط متغير بيئة واحد على الأقل من مسارَي الاعتماد (`VERCEL_TOKEN` أو `VERCEL_DEPLOY_HOOK_URL`)، وكون الفرع المستهدف `main`.

---

## أوامر التشغيل والمخرجات المتوقعة

### 1. معاينة الخطة بأمان (`plan`)

يشغّل فحص ثوابت `vercel.json` وحراس بايثون وجاهزية الشجرة محلياً، ويبني جسم الطلب المستهدف دون إرسال أي طلب شبكة مغيّر للحالة (`mutation_performed: false`):

```bash
npm run deploy:plan
# أو مع تشغيل فحص الأنواع (tsc --noEmit) وحزمة Vitest الكاملة وضبط المهلات:
python3 tools/vercel_deploy_agent.py plan \
  --run-vitest \
  --connect-timeout-sec 5 \
  --read-timeout-sec 15 \
  --read-retries 3
```

**المخرج المتوقع (رمز الخروج `0`):** JSON منظّم بـ `"stage": "plan"` و `"verdict": "PLAN_READY"` يوضّح `auth_mode` و `timeout_policy` و `api_endpoint` المثبّت على `https://api.vercel.com/v13/deployments`. إن كان `VERCEL_DEPLOY_HALTED=1` يعيد `"verdict": "HALTED"` برمز خروج `2`.

### 2. فحص حالة الإنتاج الحي (`status`)

يقرأ `/api/health` للتحقق من بتّات الصحة وتطابق `commitSha`، ويستعلم (عند توفر `VERCEL_TOKEN`) عن آخر عملية نشر إنتاجية عبر `/v6/deployments` للقراءة فقط:

```bash
python3 tools/vercel_deploy_agent.py status --sha "$(git rev-parse HEAD)"
```

**المخرج المتوقع:**
- رمز الخروج `0` (`"verdict": "GO"`): عندما يعيد `/api/health` الحالة `200` ويطابق الـ SHA المطلوب وكافة البتّات الإلزامية (`REQUIRED_TRUE_BITS` في [`tools/deploy_gate.py`](../tools/deploy_gate.py)).
- رمز الخروج `1` (`"verdict": "FAIL"`): عند تعذّر الوصول، أو عدم تطابق الـ SHA، أو سقوط إحدى بتّات العقد.

### 3. النشر الإنتاجي ومراقبة التقارب (`deploy`)

ينفّذ البوابات المسبقة، ثم يفحص إن كان الإنتاج يخدم الـ SHA المستهدف أصلاً (`ALREADY_SERVING` لتوفير حصة البناء)، ثم يطلب النشر ويراقب البناء حتى `READY` وتقارب `/api/health`:

```bash
python3 tools/vercel_deploy_agent.py deploy \
  --sha "$(git rev-parse HEAD)" \
  --run-vitest \
  --deadline-sec 900 \
  --poll-sec 15 \
  --notify
```

**رموز الخروج القياسية:**

| الرمز | الحكم (`verdict`) | المعنى التشغيلي |
|---|---|---|
| `0` | `SERVING` / `ALREADY_SERVING` / `PLAN_READY` / `SKIPPED_NO_CREDENTIALS` | الإنتاج يخدم الـ SHA فعلياً، أو الخطة سليمة، أو غياب صريح للاعتمادات بلا نشر وهمي |
| `1` | `FAIL` | فشل بوابة محلية، أو فرع غير `main`، أو رفض مصادقة (`401`/`403`)، أو فشل بناء Vercel (`ERROR`/`CANCELED`) |
| `2` | `HALTED` / `DEADLINE_EXCEEDED` / `HEALTH_MISMATCH` / `HOOK_TIMEOUT` | النشر موقوف بـ `VERCEL_DEPLOY_HALTED`، أو انتهت ميزانية `deadline-sec` قبل خدمة الـ SHA على `/api/health` |

---

## متغيرات البيئة

لا تُكتب أي قيم سرية في الكود أو سطر الأوامر؛ تُقرأ جميعها من البيئة فقط (راجع [`.env.example`](../.env.example)):

| المتغير | الإلزامية | الوظيفة والسلوك عند الغياب |
|---|---|---|
| `VERCEL_TOKEN` | اختياري (أحد المسارين) | توكن Vercel REST API؛ يُرسل حصراً في ترويسة `Authorization: Bearer` إلى `https://api.vercel.com` |
| `VERCEL_PROJECT_ID` | اختياري | معرّف المشروع (الافتراضي المثبّت للمستودع: `prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR`) |
| `VERCEL_TEAM_ID` | اختياري | معرّف الفريق `team_...` أو الـ slug (الافتراضي المثبّت: `team_ubevSn7SuqnPhhBKARvtDqtQ`) |
| `VERCEL_DEPLOY_HOOK_URL` | اختياري (مسار بديل) | رابط Deploy Hook تحت `vercel.com/v1/(integrations/)?deploy/...`؛ يُستخدم تلقائياً عند غياب التوكن أو عجز التوكن عن رؤية المشروع |
| `VERCEL_DEPLOY_HALTED` | اختياري (مفتاح طوارئ) | القيم `1` أو `true` أو `yes` توقف النشر فوراً قبل أي طلب شبكة وتعيد رمز الخروج `2` |
| `SLACK_WEBHOOK_URL` | اختياري (`--notify`) | رابط HTTPS لإرسال ملخص النشر بصيغة متوافقة مع Slack و Discord (يسقط احتياطياً إلى `SENTINEL_WEBHOOK_URL` إن وُجد) |
| `TELEGRAM_BOT_TOKEN` | اختياري (`--notify`) | توكن بوت Telegram؛ لا يُطبع رابط API في أي سجل أو مخرج لأنه يحوي التوكن في مساره |
| `TELEGRAM_CHAT_ID` | اختياري (`--notify`) | معرّف المحادثة أو القناة المستهدفة في Telegram (يشترط وجوده مع `TELEGRAM_BOT_TOKEN`) |

---

## معمارية الأمان والمهلات والحدود الصادقة

### فصل المهلات وإعادة المحاولة الواعية بالتماثل

- **فصل `connect_timeout` عن `read_timeout`:** تُنفَّذ مصافحة TCP و TLS عبر `http.client.HTTPSConnection` بمهلة اتصال مستقلة (افتراضياً `5s`)، وبعد نجاح `conn.connect()` تُضبط مهلة المقبس إلى `read_timeout` (افتراضياً `15s`).
- **رفض التحويلات (`3xx`):** أي استجابة تحويل تُحجب فوراً (`phase="redirect"`) ولا تُعاد المحاولة عليها، منعاً لتسريب ترويسة `Authorization` إلى مضيف خارجي.
- **تصنيف الأخطاء (`should_retry_exchange`):**
  - طلبات القراءة (`GET` / `HEAD`) متماثلة (Idempotent): تُعاد حتى `read_retries` عند أخطاء الشبكة أو الحالات `408, 429, 500, 502, 503, 504` بتراجع أسي مع احترام ترويسة `Retry-After` (ثوانٍ رقمية أو تاريخ RFC-7231 بسقف `60s`).
  - طلبات الإنشاء (`POST /v13/deployments` و `POST Deploy Hook`) غير متماثلة: **لا تُعاد مطلقاً** عند `502`/`503`/`504`/`429` أو عند انتهاء مهلة القراءة (`phase="read"`)، وتُعاد مرة واحدة فقط إذا فشل الاتصال في مرحلة `connect` قبل إرسال أي بايت تطبيق.
- **ميزانية زمنية شاملة (`deadline_sec`):** كل نوم في الاستطلاع أو التراجع الأسي مقصوص بالوقت المتبقي حتى `overall_deadline`. إذا طلبت ترويسة `Retry-After` مدة تتجاوز الوقت المتبقي، يقطع الوكيل المحاولة فوراً بدل تعليق العملية.
- **حارس الأسرار (`payload_is_secret_free`):** يرفض كتابة التقرير أو إرسال أي إشعار إن طابق النص أنماط المفاتيح المعروفة (`Bearer ...`, `sk-...`, `ghp_...`, `sb_secret_...`, أو مسار Deploy Hook).

### حدود معروفة (تُعلن صراحةً)

1. **التحقق الحي مرهون بالشبكة:** داخل صناديق العزل مقيدة الشبكة (حيث يُحجب `api.vercel.com` و `celasay.vercel.app`، راجع [`docs/TLS-PQ-PROBE-AR.md`](TLS-PQ-PROBE-AR.md))، يعمل وضع `plan` وحزمة الاختبارات (`tests/test_vercel_deploy_agent.py` — 18 اختباراً بما فيها خادم مقبس محلي على `127.0.0.1`) بالكامل، بينما يتطلب `status` و `deploy` بيئة ذات وصول شبكي خارجي (جهاز المطوّر أو GitHub Actions runner).
2. **حدود Deploy Hook مقارنةً بـ REST API:** مسار `VERCEL_DEPLOY_HOOK_URL` يبني أحدث التزام على الفرع `main` ولا يقبل تثبيت `sha` بعينه في جسم الطلب؛ لذلك لا يعلن الوكيل `SERVING` في هذا المسار إلا بعد أن يثبت `/api/health` خدمة الـ SHA المطلوب فعلياً.
3. **الفصل عن بوابة `/api/vercel` التفاعلية:** رمز الموافقة الموقّع (`DEPLOY_CONSENT_SECRET` في [`docs/KNOWN-LIMITS.md`](KNOWN-LIMITS.md)) يحمي مسار الويب `/api/vercel` للمستخدمين، بينما يُحمى هذا الوكيل النصي ببوابة الفرع (`main` حصراً) ومفتاح المشغّل `VERCEL_DEPLOY_HALTED`.

---

## التكامل مع GitHub Actions (`deploy-production.yml`)

يعمل الوكيل تلقائياً ضمن [`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml) **فقط بعد نجاح سير العمل `CI`** (`workflow_run` من نوع `completed` على فرع `main`)، وليس عند `push` مباشرةً (`push` أُلغي من الـworkflow، و`workflow_dispatch` أُزيل منه حتى لا يكون هناك مسار ينشر دون نجاح CI). تمرّ الوظيفة أولًا ببوّابة مصدر برمجية (`id: source`) تفشل برمز خروج غير صفري (`exit 1`) ما لم تكن: النتيجة `success`، والفرع `main` (`head_branch`) والمرجع `refs/heads/main` (`GITHUB_REF`)، وحدث CI `push`، ومستودع CI هو المستودع نفسه (لا fork)، والـSHA المراد نشره (`github.event.workflow_run.head_sha` — لا `github.sha` الذي هو رأس `main` لحظة التشغيل) مطابقًا لـ`head_sha` الذي اجتاز CI، وأن هذا الـ`head_sha` **يساوي رأس فرع `main` الحالي على origin** الذي تقرأه الخطوة حيًا عبر `git ls-remote "$MAIN_BRANCH_URL" refs/heads/main`:
- **إن تعذّر قراءة رأس `main` الحالي من origin أو لم يكن 40-hex صالحًا:** تخرج البوابة بـ `exit 1` (رفض fail-closed مع السبب في `$GITHUB_STEP_SUMMARY`).
- **إن كان `head_sha` المختبَر أقدم من رأس `main` الحالي** (لأن دمجًا أحدث وصل إلى `main` بعده أو لأن تشغيل CI قديم أُعيد تشغيله ونجح بعد دمج أحدث): **تتخطّى النشر عمدًا بلا فشل** (`exit 0` مع بقاء `allowed=false` و`reason=superseded-head-sha`) وتكتب السبب الكامل والـSHA الحالي لـ`main` في `$GITHUB_STEP_SUMMARY`. ولا تعمل خطوات checkout والنشر (فكل خطوات النشر مشروطة بـ `steps.source.outputs.allowed == 'true'`)، وتستمر وظيفة `readiness` القراءة-فقط كتقرير فقط دون أسرار.
- **تسلسل النشر (`concurrency`):** تبقى المجموعة `deploy-production` مع `cancel-in-progress: false` (لا يُلغى نشر جارٍ في منتصفه، وتعمل وظائف النشر واحدة بعد الأخرى). هذا التسلسل وحده لا يمنع تشغيلًا متأخرًا لـ`head_sha` قديم من نشر شيء قديم بعد نشر أحدث — حارس تطابق `head_sha` مع رأس `main` الحالي أعلاه هو ما يمنع ذلك (مع أنه لا يحذف التزامًا سُمّي على `main` ما لم يكن منفردًا بنشره، بل كل ما يُنشر يبقى التزام `main` ناجح `CI` عليه). وإن حُجب النشر بالتخطي السابق يمرّ `post-deploy-verify.yml` بالخطوة `dpdeployed` فتتخطّى فحص تطابق `commitSha` إن ثبت لها من Jobs API لذلك التشغيل أن خطوة `Deploy the merged SHA to production` كانت `skipped`، فلا ينشأ إنذار `commit-sha-mismatch` كاذب على تشغيل نُفِّذ التخطي فيه عمدًا (وعند فشل قراءة الـAPI تُجري الفحص عاديًا fail-safe).

بعدها (عند السماح بالنشر) يجري `checkout` على ذلك الـSHA حرفيًا ويُتحقّق من `git rev-parse HEAD`، ثم يمرّ الإنتاج بمفتاح الإيقاف (`VERCEL_DEPLOY_HALTED` في `vars` أو `secrets` — المعطّل افتراضيًا ما لم يضبطه المالك) وخطوة `plan` (`agent_plan`) ثم خطوة النشر (`node tools/vercelDeploy.mjs --sha "$TARGET_SHA" --wait-ms 0`): الوسيط `--wait-ms 0` يعني ألا تنتظر الأداة مدة للتسليم من تكامل Git قبل طلب النشر بنفسها (تفحص الصحة مرة واحدة فقط إن كانت تخدم الـSHA فتكتفي بـ `already-serving`، وإلا تنشئ نشرًا فورًا عبر REST `gitSource` أو Deploy Hook حسب المسار المتاح) — أما انتظار **بناء** ذلك النشر نفسه فباقٍ داخل `vercelDeploy.mjs` بمهلة `DEFAULT_DEADLINE_MS = 15 * 60_000` (15 دقيقة) وفحص كل `15s` (`DEFAULT_POLL_MS`)، ثم وكيل بايثون `deploy` بمهلة `--deadline-sec 300` (5 دقائق) وفحص كل `--poll-sec 15` (ويرصد `ALREADY_SERVING` فورًا إن كان الإنتاج يخدم الـSHA)، وأخيرًا خطوة `Re-verify` (`postDeployVerify.mjs --attempts 3 --delay-ms 10000 --require-sha` والتي تعمل بـ `if: always()` متى سُمح بالمصدر ولم يُفعّل الإيقاف) التي تعيد الفحص 3 محاولات بفاصل 10 ثوانٍ بينها (20 ثانية انتظار خالص = نحو 0.33 دقيقة + زمن طلبات HTTP لكل محاولة — بلا انتظار بعد المحاولة الثالثة). وفي سير `post-deploy-verify.yml` (`verify`) تعيد `postDeployVerify.mjs` الفحص `--attempts 15 --delay-ms 20000` (15 محاولة، 14 فاصلًا × 20 ثانية = **280 ثانية = 4 دقائق و40 ثانية** انتظار خالص داخل سقف `timeout-minutes: 10` للوظيفة) وعند استنفاد المحاولات يخرج بـ `exit 1` فلا تعمل خطوة `Production PASS gate` (لغياب `always()` عنها) ويُعلَن التشغيل فاشلًا:

1. **خطوة المعاينة (`id: agent_plan`):** تشغّل `python3 tools/vercel_deploy_agent.py plan` بلا أي أسرار للتحقق من سلامة `vercel.json` وحراس بايثون قبل لمس الشبكة.
2. **خطوة التقارب والإشعارات (`id: py_agent`):** تشغّل `python3 tools/vercel_deploy_agent.py deploy --notify` بالمهلات المفصولة (`5s` اتصال / `15s` قراءة / `3` محاولات قراءة) وتكتب `agent_verdict` و `agent_deployed` في `$GITHUB_OUTPUT`. إن كان النشر قد اكتمل للتو في الخطوة السابقة، يرصد الوكيل `ALREADY_SERVING` فوراً دون استهلاك أي حصة بناء إضافية ويرسل إشعار النجاح الاختياري.
3. **صفر تبعية سلسلة توريد إضافية:** يعتمد التشغيل على `python3` المثبّت مسبقاً في `ubuntu-latest` دون إضافة أي `uses:` خارجي، مما يُبقي سطح سلسلة التوريد مثبّتاً بـ SHA بنسبة `100%` (`17/17`).

### مسار الاسترداد (Recovery): Re-run failed jobs لنفس `head_sha`

بما أن `workflow_dispatch` أُزيل من `deploy-production.yml` ولا يمكن طلب نشر يدوي يتجاوز CI من هذا الملف، فمسار الاسترداد المعتمد من قِبل المالك عند الفشل المؤقت لنفس `head_sha` هو **Re-run failed jobs** (وحده يقوم عليه الاسترداد لنفس الالتزام بلا تغيير كود):

1. **متى يُستخدم:** إذا فشل سير `CI` على دفعة `push` في `main` لسبب مؤقت لا يتعلق بالكود (مثل انقطاع شبكة مؤقت أثناء تنزيل الحزم، أو خطأ عابر على الـrunner، أو فشل اختبار متقطع غير متكرر محليًا)، بينما الـ`head_sha` نفسه هو الالتزام الذي ما زلنا نريده على الإنتاج ولم يدفعه ولم يتقدّمه التزام أحدث.
2. **الخطوات بيد المالك من لوحة GitHub:**
   - افتح **Actions** ← سير العمل **CI** ← اختر التشغيل المحدد الخاص بـ**نفس `head_sha`** (افحص عمود الالتزام وطابق كامل الـSHA).
   - تأكّد أولاً أن هذا الـ`head_sha` **هو رأس فرع `main` الحالي** (قارنه مع آخر التزام في صفحة الفرع `main`). إن كان `main` قد تقدّم إلى التزام أحدث، فلا تستخدم إعادة التشغيل لنشر الـSHA القديم — راقب تشغيل `CI` التابع لرأس `main` الأحدث فقط (وإن أُعيد تشغيل القديم فبوابة `source` ستتخطّاه بـ `superseded-head-sha` مع كتابة السبب في ملخص التشغيل).
   - اضغط زر **Re-run failed jobs** أعلى صفحة التشغيل (يعيد المهام الفاشلة على **نفس الـ`head_sha` تمامًا** بلا إنشاء التزام جديد).
   - بعد انتهاء `CI` المعاد بنتيجة **`success`** يرسل GitHub حدث `workflow_run` من نوع **`completed`** (`types: [completed]` في `deploy-production.yml` — هذا النوع **يُطلق عند إعادة التشغيل أيضًا**، بخلاف النوع `requested` الذي لا يُطلق عند الـre-run بحسب توثيق GitHub). فتبدأ `Deploy production` وتعيد تقييم كل شروط بوابة `source` من الصفر ثم تنشر الـ`head_sha` نفسه.
3. **إن كان `CI` قد نجح بالفعل لكن `Deploy production` هو الذي فشل بسبب مؤقت (مثل خطأ شبكة مع Vercel):** افتح **Actions** ← **Deploy production** ← التشغيل الفاشل الذي `head_sha` الخاص به ما زال رأس `main` الحالي ← اضغط **Re-run failed jobs**. يُعاد تشغيل الخطوات الفاشلة داخل نفس تشغيل `Deploy production` (تحتفظ التشغيلة بالحمولة الأصلية `workflow_run` ومرجع `refs/heads/main`) فتمرّ على بوابة المصدر ومفتاح الإيقاف من جديد.
4. **حدود الاسترداد بهذه الطريقة (لا تُستعمل كتراجع Rollback):**
   - إذا فشل `CI` بسبب خطأ حقيقي في الكود (مثل بصمة مولّد قديمة أو حارس يفشل فعليًا)، فـ**Re-run failed jobs** لنفس `head_sha` سيُعيد إنتاج الفشل نفسه لأن الكود لم يتغير. في هذه الحالة الاسترداد هو **PR إصلاح جديد** يُدمج في `main` (مثلما حُلّت حالة `d629aca` بالالتزام الإصلاحي #268) ويأخذ `head_sha` جديدًا يمرّ المسار الطبيعي كاملًا.
   - لا يُستخدم Re-run لإعادة نشر SHA أقدم فوق SHA أحدث يعمل على `main` (حارس رأس `main` الحالي يحجبه تلقائيًا). التراجع الفعلي عن تغيير يكون عبر **PR تراجع (revert) إلى `main`** يمرّ منه `CI` كأي تغيير آخر (أو Redeploy لنشر سابق بيد المالك من لوحة Vercel حسب سياسة المالك).
   - الوكيل لا يشغّل أي `workflow_dispatch` ولا يستدعي إعادة تشغيل (`gh run rerun` أو ضغط زر الإعادة) ولا يطلق نشرًا على Vercel من لوحة المشروع بلا **إذن صريح** من المالك.

---

## استكشاف الأخطاء الشائعة

| العرض في مخرج JSON | السبب الجذري | الإجراء الصحيح |
|---|---|---|
| `project-http-403` أو `project-http-404` | التوكن مقيّد بفريق آخر، أو لا يملك صلاحية قراءة المشروع في النطاق المحدد | تأكد من ضبط `VERCEL_TEAM_ID=team_ubevSn7SuqnPhhBKARvtDqtQ` وتوليد التوكن ضمن نفس الفريق، أو أضف `VERCEL_DEPLOY_HOOK_URL` ليتراجع الوكيل إليه تلقائياً |
| `verdict: "HALTED"` (رمز خروج `2`) | مفتاح الطوارئ `VERCEL_DEPLOY_HALTED` مضبوط على `1` أو `true` أو `yes` | اضبط `VERCEL_DEPLOY_HALTED=0` أو أزل المتغير عندما ترغب باستئناف النشر الإنتاجي |
| `refused-non-main-branch:<branch>` | محاولة تشغيل `deploy` من فرع تطوير (مثل `arena/...`) | ادمج التغييرات عبر PR في `main` أولاً؛ النشر الإنتاجي من فروع جانبية مرفوض بالتصميم |
| `deadline-during-rate-limit` أو `create-http-429` | استنفاد حصة البناء في نافذة Vercel المتحركة (24 ساعة) أو تقييد معدل الطلبات | شغّل `python3 tools/deploy_gate.py quota` لمعرفة أقرب موعد لتحرير خانات البناء قبل إعادة المحاولة |
| `HEALTH_MISMATCH` بعد وصول البناء إلى `READY` | اكتمل البناء لكن النطاق الإنتاجي `celasay.vercel.app` لم ينتقل إليه (مثلاً بسبب إيقاف الترقية التلقائية في إعدادات Vercel) | شغّل `python3 tools/vercel_deploy_agent.py status --sha <SHA>` للتحقق من `live_sha` وراجع ربط نطاق الإنتاج في لوحة Vercel |
