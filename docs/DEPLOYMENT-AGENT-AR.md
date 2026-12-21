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

يعمل الوكيل تلقائياً ضمن [`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml) **فقط بعد نجاح سير العمل `CI`** (`workflow_run` من نوع `completed` على فرع `main`)، وليس عند `push` مباشرةً (`push` أُلغي من الـworkflow، و`workflow_dispatch` أُزيل منه حتى لا يكون هناك مسار ينشر دون نجاح CI). تمرّ الوظيفة أولًا ببوّابة مصدر برمجية (`id: source`) تفشل برمز خروج غير صفري (`exit 1`) ما لم تكن: النتيجة `success`، والفرع `main` (`head_branch`) والمرجع `refs/heads/main` (`GITHUB_REF`)، وحدث CI `push`، ومستودع CI هو المستودع نفسه (لا fork)، والـSHA المراد نشره (`github.event.workflow_run.head_sha` — لا `github.sha` الذي هو رأس `main` لحظة التشغيل) مطابقًا لـ`head_sha` الذي اجتاز CI. بعدها يجري `checkout` على ذلك الـSHA حرفيًا ويُتحقّق من `git rev-parse HEAD`، ثم يمرّ الإنتاج بمفتاح الإيقاف (`vars.VERCEL_DEPLOY_HALTED` — المعطّل افتراضيًا ما لم يضبطه المالك):

1. **خطوة المعاينة (`id: agent_plan`):** تشغّل `python3 tools/vercel_deploy_agent.py plan` بلا أي أسرار للتحقق من سلامة `vercel.json` وحراس بايثون قبل لمس الشبكة.
2. **خطوة التقارب والإشعارات (`id: py_agent`):** تشغّل `python3 tools/vercel_deploy_agent.py deploy --notify` بالمهلات المفصولة (`5s` اتصال / `15s` قراءة / `3` محاولات قراءة) وتكتب `agent_verdict` و `agent_deployed` في `$GITHUB_OUTPUT`. إن كان النشر قد اكتمل للتو في الخطوة السابقة، يرصد الوكيل `ALREADY_SERVING` فوراً دون استهلاك أي حصة بناء إضافية ويرسل إشعار النجاح الاختياري.
3. **صفر تبعية سلسلة توريد إضافية:** يعتمد التشغيل على `python3` المثبّت مسبقاً في `ubuntu-latest` دون إضافة أي `uses:` خارجي، مما يُبقي سطح سلسلة التوريد مثبّتاً بـ SHA بنسبة `100%` (`17/17`).

---

## استكشاف الأخطاء الشائعة

| العرض في مخرج JSON | السبب الجذري | الإجراء الصحيح |
|---|---|---|
| `project-http-403` أو `project-http-404` | التوكن مقيّد بفريق آخر، أو لا يملك صلاحية قراءة المشروع في النطاق المحدد | تأكد من ضبط `VERCEL_TEAM_ID=team_ubevSn7SuqnPhhBKARvtDqtQ` وتوليد التوكن ضمن نفس الفريق، أو أضف `VERCEL_DEPLOY_HOOK_URL` ليتراجع الوكيل إليه تلقائياً |
| `verdict: "HALTED"` (رمز خروج `2`) | مفتاح الطوارئ `VERCEL_DEPLOY_HALTED` مضبوط على `1` أو `true` أو `yes` | اضبط `VERCEL_DEPLOY_HALTED=0` أو أزل المتغير عندما ترغب باستئناف النشر الإنتاجي |
| `refused-non-main-branch:<branch>` | محاولة تشغيل `deploy` من فرع تطوير (مثل `arena/...`) | ادمج التغييرات عبر PR في `main` أولاً؛ النشر الإنتاجي من فروع جانبية مرفوض بالتصميم |
| `deadline-during-rate-limit` أو `create-http-429` | استنفاد حصة البناء في نافذة Vercel المتحركة (24 ساعة) أو تقييد معدل الطلبات | شغّل `python3 tools/deploy_gate.py quota` لمعرفة أقرب موعد لتحرير خانات البناء قبل إعادة المحاولة |
| `HEALTH_MISMATCH` بعد وصول البناء إلى `READY` | اكتمل البناء لكن النطاق الإنتاجي `celasay.vercel.app` لم ينتقل إليه (مثلاً بسبب إيقاف الترقية التلقائية في إعدادات Vercel) | شغّل `python3 tools/vercel_deploy_agent.py status --sha <SHA>` للتحقق من `live_sha` وراجع ربط نطاق الإنتاج في لوحة Vercel |
