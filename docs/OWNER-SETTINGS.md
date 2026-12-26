# إعدادات المستودع التي تتطلب صلاحية المالك — `docs/OWNER-SETTINGS.md`

- **الحالة المقاسة (2026-12-05):** `private-vulnerability-reporting.enabled = false` · `topics = []` · `rulesets = []` · `has_discussions = false`.
- **لماذا هذا الملف موجود:** توكن الجلسة الآلي أعاد `403 Resource not accessible by integration` على كل محاولات التعديل. هذه إعدادات **لا يملكها وكيل**، فصيغت كأوامر جاهزة ينفّذها المالك.
- **قاعدة الصدق:** كل أمر أدناه مُشتق من أسماء الفحوص الفعلية في هذا المستودع (`gh api .../commits/main/check-runs` ⇒ `analyze (javascript-typescript)`, `e2e`, `verify (24)`, `verify (26)`, `verify /api/health contract`). لا اسم فحص مختلق.

> **قياس حيّ محدَّث (2026-12-15T08:31:11Z، `npm run verify:owner-settings` — قراءة فقط):**
>
> ```
> [PASS] Private vulnerability reporting — enabled=true
> [PASS] Topics — 13 set
> [PASS] Ruleset on default branch — main-protection
> [UNVERIFIED] Supabase self-signup disabled — no SUPABASE_URL / publishable key in the environment
> [PASS] Production environment restricted to main — custom_branch_policies: [main]
>
> no failures among readable checks, but 1 could not be read — not a clean pass. (exit=2)
> ```
>
> أي أن البنود **1–4 أُغلقت** — §3-ب أُغلق بقراءة: قاعدة `main` من نوع `branch` (id 71040737) على البيئة `Production` + `[PASS] … [main]` (سجل الإغلاق في §3-ب أدناه)، والفجوة المقاسة المتبقية هي **البند (d)** إثبات السلوك بالـprobe بعد الدمج إلى `main` — والملفان مُثبَّتان على الفرع بـSHA `2c3ab6e5…` وCI ناجح. **تصحيح لازم لعبارة «403 على كل محاولات» أعلاه:** القراءة عبر `gh api` متاحة اليوم لهذه البنود. **تحديث2026-12-14:** جُرِّب **التعديل** على البيئة فعلًا (`PUT` + `POST` على سياسة الفروع) من هذه الجلسة بهوية المالك `celiaelazamey-arch` — ورُفض كلاهما بـ`403 Resource not accessible by integration` (التفاصيل الكاملة ودليل «لم يتغيَّر شيء» في §3-ب أدناه). نقل الأسرار (الخطوة ب) **لم يُجرَّب** وبقي بشروط §0. اللقطات التاريخية أدناه محفوظة كما كُتبت، ولا تُقرأ كحالة اليوم.

> الترتيب مقصود: **1** يغلق قناة إبلاغ موثّقة لكنها معطّلة، **2** يجعل المستودع قابلًا للاكتشاف، **3** يمنع دفعًا مباشرًا يكسر البوابات.

---

## 0. فحص مسبق قبل أي تنفيذ (2026-12-14) — قراءة فقط، **لم يُنفَّذ شيء**

جاء تحذير مراجع خارجي: «نسخ الخطوات ذات الأثر على الإنتاج يحتاج مراجعة الصلاحيات،
والاستخدامات الحالية للأسرار، وخطة تراجع أولًا». التحذير سليم، فها هي المراجعة
المطلوبة قبل أي ضغطة — ولا يزال التنفيذ بيد المالك وحده.

### أ) الصلاحيات

| السؤال | المقاس اليوم |
|---|---|
| هل يقرأ توكن الجلسة إعدادات المستودع؟ | **نعم**: 3 بنود `PASS` + بند `FAIL` مقاس في `verify:owner-settings` (اللقطة أعلى الملف) |
| هل يملك كتابة البيئة/الأسرار؟ | **غير مُختبَر عمدًا**. `gh secret set … --env Production` يحتاج صلاحية إدارة البيئة، و`gh secret delete` لا يمكن التراجع عن قيمته |
| هل يستطيع الوكيل إثبات التسليم بدون نشر؟ | **لا**: GitHub لا يُظهر قيمة السرّ، ولا يُثبت تسليمه إلا بتشغيل الوظيفة — وهذا نشر |

### ب) الاستخدامات الحالية للأسرار (من `.github/workflows/`، لا من الذاكرة)

| السرّ/المتغيّر | مكان القراءة | النطاق |
|---|---|---|
| `VERCEL_TOKEN` | `deploy-production.yml:181, 209` | وظيفة `deploy` المرتبطة بـ`environment: Production` (:39) — **لا مستخدم آخر له في الشجرة** |
| `VERCEL_DEPLOY_HOOK_URL` | `:197, :212` | الوظيفة نفسها |
| `SLACK_WEBHOOK_URL` · `SENTINEL_WEBHOOK_URL` · `TELEGRAM_BOT_TOKEN` · `TELEGRAM_CHAT_ID` | `:213–216` | الوظيفة نفسها (إشعارات) |
| `VERCEL_DEPLOY_HALTED` (var أو secret) | `:108–109, :140, :161` | فحص الإيقاف؛ **غيابه = تحذير ثم متابعة النشر** |
| `SENTINEL_SECRET` · `CRON_SECRET` | `queue-drain.yml:42–43` | وظيفة أخرى، لا تتأثر بنقل `VERCEL_TOKEN` |
| `SENTINEL_SECRET` · `SENTINEL_WEBHOOK_URL` | `sentinel.yml:64, 227` | وظيفة أخرى |
| `GITHUB_TOKEN` | `welcome.yml:31` | مدمج، لا يُنقل |
| — | `post-deploy-verify.yml:68` | تعليق يمنع `secrets.*` إلا كنمط حرفي؛ لا يقرأ سرًا |

**النتيجة العملية:** نقل `VERCEL_TOKEN` إلى `Production` متوافق مع الـYAML الحالي لأن كل قراءاته
داخل الوظيفة المرتبطة بالبيئة. لكن حذف `VERCEL_DEPLOY_HOOK_URL` من مستوى المستودع **دون**
إعادة إنشائه داخل البيئة يكسر مسار الإشعارات في الوظيفة نفسها؛ ولذلك تُطبَّق الخطوة ب
**سرًّا واحدًا في كل مرة** لا دفعة واحدة.

### ج) خطة التراجع (تُكتب قبل التنفيذ لا بعده)

1. **قيم الأسرار لا تُقرأ أبدًا بعد حذفها** — يتأكد المالك من وجودها في مدير أسرار خارجي،
   ويُسجَّل **اسم** كل سرّ فقط. لا تُوضع القيم في محادثة أو ملف أو سجل.
2. **زر إيقاف أولًا:** `gh variable set VERCEL_DEPLOY_HALTED --value 1 …` قبل أي تعديل،
   لأن غياب المتغيّر يجعل سير النشر يتابع مع تحذير. يُزال المتغيّر آخرًا وبعد التحقق.
3. **الخطوة أ قابلة للعزل:** نفّذ قصر الفروع وحده، ثم `npm run verify:owner-settings`
   حتى يطبع `[PASS] Production environment restricted to main`. التراجع عنها:
   `PUT …/environments/Production` بـ`deployment_branch_policy: null` + `DELETE` لسياسة `main`.
4. **الخطوة ب سرًّا بسرّ:** أنشئ سرّ البيئة ← تحقّق من وجود الاسم ← عندها فقط احذف نسخة
   المستودع. التراجع: إعادة `gh secret set <NAME> --repo …` بالقيمة المحفوظة، ثم
   `gh secret delete <NAME> --env Production`.
5. **تحقق بعدي:** `npm run verify:owner-settings` + عقد `/api/health` في أول نشر
   (`post-deploy-verify.yml`). لا يُختبر «تسليم السرّ» بنشر تجريبي قبل الخطوة 2.
6. **لا تغيير كود مطلوب** لأي بند أعلاه، ولا ترحيل، ولا علم جديد في التطبيق.

> **القرار:** لا تُنفَّذ §3-ب من هذه الجلسة. ثلاثة شروط قبلها: تأكيد المالك احتياطي قيم الأسرار،
> مراجعة مستهلكي `VERCEL_DEPLOY_HOOK_URL` والإشعارات، وتفعيل زر الإيقاف. الاختبار السلبي
> `gh workflow run deploy-production.yml --ref arena/<branch>` **مرفوض كدليل**: هو محاولة نشر فعلية —
> والإثبات السلوكي المُلتزم به الآن probe reusable ثابت مثبَّت على `main` (§3-ب أدناه).

> **تحديث قرار المالك (2026-12-14) وتصحيحاته المقبولة:** قرر المالك **بدء P0-1 = الخطوة أ وحدها**
> (قصر بيئة `Production` على `main`)، بخمسة شروط إغلاق: (1) `Selected branches and tags` بـ`main` فقط،
> (2) التحقق من الحفظ من حساب المالك، (3) إثبات رفض فرع غير `main` **دون نشر فعلي**، (4) إعادة القراءة
> وتسجيل الدليل هنا، (5) لا مساس بالأسرار أو إعدادات النشر الأخرى (= الخطوة ب خارج النطاق، وشروطها
> الثلاثة أعلاه باقية). نقل الأسرار (الخطوة ب) يحتاج توكن `admin: true` (دور admin في صلاحيات
> المستودع) يملك صلاحية **Administration** write — ومحاولة تنفيذها بـ`GH_TOKEN` رفضت `403` (§3-ب).
> **تصحيحات المالك المقبولة (2026-12-14):** حارس `GITHUB_REF` في `deploy-production.yml:55` دفاع في
> العمق **لا بديل** عن سياسة البيئة · سبب `403` = نقص صلاحية **Administration** write على التوكن لا دور
> `admin` · دليل SHA لا يُعتمد إلا بعد التحقق من نشره على `main` · الإثبات السلوكي = **reusable workflow
> ثابت المحتوى مثبَّت على `main` بـSHA** يستدعيه `workflow_dispatch` من `arena/*` فيرفضه GitHub قبل
> خطواته — **مرفوض:** `POST /deployments` (استدعاء API لا وظيفة بيئة) و`gh workflow run
> deploy-production.yml` (محاولة نشر فعلية). لا إعادة محاولة الكتابة بالتوكنين نفسيهما.
> **ما نُفِّذ فعليًا:** محاولة الأمرين (`PUT` + `POST`) بهوية المالك مرفوضة بـ`403` — سجلها §3-ب أدناه،
> **وأُغلقت قراءتا الوضع والقاعدة (2026-12-15T08:31:11Z):** القاعدة `main` من نوع `branch` (id 71040737)
> أُضيفت من حساب المالك على البيئة الصحيحة `Production` (محاولة سابقة سقطت على `Production – celasay`
> بنوع `tag` — لا تربطها أي وظيفة نشر)، و`npm run verify:owner-settings` يطبع `[PASS] Production
> environment restricted to main — custom_branch_policies: [main]` (exit=2 بسبب بنود Supabase غير
> المقروءة وحده). **المتبقي من الإغلاق:** اختبار الرفض بالـprobe من `arena/*` بعد الدمج إلى `main`
> (قرار تسلسل الدمج = المالك) ← إعادة `GET` وتسجيل الطابع الزمني في §3-ب.

---

## 1. قناة البلاغات الخاصة (الأهم — `SECURITY.md` يشير إليها وهي معطّلة)

```bash
gh api -X PUT repos/celiaelazamey-arch/celasay/private-vulnerability-reporting
gh api repos/celiaelazamey-arch/celasay/private-vulnerability-reporting
# المتوقع: {"enabled":true}
```

البديل من الواجهة: **Settings → Security → Code security → Private vulnerability reporting → Enable**.
بعد التفعيل يصبح مسار «Report a vulnerability» في تبويب `Security` فعّالًا، وهو ما يذكره `SECURITY.md` حاليًا كأنه متاح.

## 2. Topics (اكتشاف؛ لا يغيّر الكود)

```bash
gh api -X PUT repos/celiaelazamey-arch/celasay/topics \
  -f names[]=ai-agents -f names[]=nextjs -f names[]=typescript \
  -f names[]=supabase -f names[]=llm -f names[]=agent-workspace \
  -f names[]=self-hosted -f names[]=oauth2 -f names[]=vercel \
  -f names[]=tailwindcss
```

## 3. Ruleset على `main` (يمنع الدفع المباشر ويجعل الفحوص الخضراء شرطًا)

الأسماء أدناه **مقاسة من آخر تشغيل** على `main`. لاحظ أن `verify` يعمل كمصفوفة، لذا تظهر كـ `verify (24)` و`verify (26)`.

```bash
cat > /tmp/main-ruleset.json <<'JSON'
{
  "name": "main-protection",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true
      }
    },
    { "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "verify (24)" },
          { "context": "verify (26)" },
          { "context": "e2e" },
          { "context": "analyze (javascript-typescript)" }
        ]
      }
    }
  ]
}
JSON
gh api -X POST repos/celiaelazamey-arch/celasay/rulesets --input /tmp/main-ruleset.json
```

بعد التطبيق تحقّق:

```bash
gh api repos/celiaelazamey-arch/celasay/rulesets --jq '.[].name'
# المتوقع: main-protection
```

**تحذير مقصود:** `required_approving_review_count = 0` لأن المستودع يدار بمالك واحد؛ رفعه إلى `1` سيوقف كل PR بلا مراجع ثانٍ. و`strict_required_status_checks_policy = true` يعني أن الفرع يجب أن يكون محدّثًا مع `main` قبل الدمج.

## 3-ب. تقييد بيئة `Production` بفرع `main` ونقل أسرار النشر إليها

- **الحالة المقاسة (2026-12-10):** `GET /repos/celiaelazamey-arch/celasay/environments/Production` أعاد `"deployment_branch_policy": null` و`"protection_rules": []`، بينما أعاد `PUT .../environments/Production` و`GET .../actions/secrets` الرمز `403 Resource not accessible by integration` رغم `admin: true` (نفس القيد الموثّق في §8).
- **محاولة تنفيذ حقيقية (2026-12-14) — رُفضت، ولم يتغيَّر إعداد واحد:** نُفِّذت أمرا الخطوة أ أدناه حرفيًا من هذه الجلسة بهوية `celiaelazamey-arch` (`gh auth status`: مسجّل عبر `GH_TOKEN`، و`GITHUB_TOKEN` جرَّبت به وحده — كلاهما نفس الهوية ونفس الرفض):
  - `PUT .../environments/Production` بجسم `{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}` → **`403 Resource not accessible by integration`**.
  - `POST .../deployment-branch-policies -f name=main -f type=branch` → **`403` نفسه**.
  - **دليل عدم التغيير (أُعيدت القراءة بعد المحاولة):** `GET .../environments/Production` ما زال يعيد `deployment_branch_policy: null` مع `updated_at: 2026-12-09T13:46:59Z` (نفس الطابع قبل المحاولة)، و`GET .../deployment-branch-policies` ما زال `404` (لا سياسات أصلًا).
  - **صحة الصياغة موثَّقة لا مُفترضة:** جسم `PUT` يطابق مخطط `deployment-branch-policy-settings` وجسم `POST` يطابق `deployment-branch-policy-name-pattern-with-type` في مواصفة أكتوبيت الرسمية (`@octokit/openapi-types@30`، سُحبت أثناء المحاولة) — أي أن الرفض صلاحية توكن لا خطأ في الأمر. ترتيب التنفيذ ملزم: الـPOST يعيد `404` ما لم يكن `custom_branch_policies: true` أولًا.
  - **الفحص الحيّ بعد المحاولة:** `npm run verify:owner-settings` يطبع `[FAIL] Production environment restricted to main — deployment_branch_policy = null` — أي أن فحص المالك لا يُخدَع بمحاولة ناجحة جزئيًا.
- **قياس لاحق (2026-12-14):** وضع `custom_branch_policies: true` قُرئ **مُطبَّقًا** على البيئة (كان `null` يوم 2026-12-10 وعند المحاولة) لكن **صفر قواعد**: `GET .../deployment-branch-policies` → `total_count: 0`، و`npm run verify:owner-settings` → `[FAIL] Production environment restricted to main — custom_branch_policies = true, but 0 branch rules configured`، ومحاولة الكتابة السابقة رُفضت `403 Resource not accessible by integration`. **المتبقي:** إضافة قاعدة `main` واحدة (واجهة المالك أو `POST` بتوكن يملك `Administration`).
- **سجل الإغلاق (2026-12-15T08:31:11Z) — شروط (1) و(2) و(3) مكتملة:** أُضيفت القاعدة من حساب المالك:
  - `GET .../environments/Production/deployment-branch-policies` → `{"total_count":1,"policies":[{"id":71040737,"name":"main","type":"branch"}]}` — قاعدة واحدة بالضبط، الاسم `main` والنوع `branch`.
  - `GET .../environments/Production` → `{"deployment_branch_policy":{"custom_branch_policies":true,"protected_branches":false},"protection_rules":["branch_policy"],"can_admins_bypass":true}` (وضع `Selected branches and tags` باقٍ كما هو).
  - `npm run verify:owner-settings` → `[PASS] Production environment restricted to main — custom_branch_policies: [main]` — لا أي سطر `[FAIL]`، والمخرج الأخير `no failures among readable checks, but 1 could not be read — not a clean pass.` برمج خروج `2` (بنود Supabase غير المقروءة وحدها — §11.4).
  - **تصحيح مسار التنفيذ:** أول محاولة في هذه الجلسة (~08:15Z) سقطت على البيئة الخاطئة `Production – celasay` (أُضيفت `main` بنوع `tag` هناك — بيئة لا تستخدمها أي وظيفة نشر؛ `grep environment:` يُظهر `Production` وحدها في `deploy-production.yml:39` وملفَّي الـprobe)؛ أُعيدت على `Production` (30140004829) بنوع `branch` ونجحت. البيئة الخاطئة بقيت `custom=true` بقواعدها — تغييرها خارج P0-1.
  - **حالة صفوف الإغلاق الخمسة:** (a) الوضع ✓ · (b) القاعدة `main`/`branch` ✓ · (c) `[PASS] … [main]` ✓ · **(d) إثبات السلوك ⏳** — الملفان `env-gate-probe.yml` + `env-gate-probe-dispatch.yml` على الفرع مُثبَّتَان بـSHA `2c3ab6e53bad2a1dde0dc9fc01c50bdca39c2c0e` وCI ناجح (`49442303285`)، بانتظار الدمج إلى `main` (workflow_dispatch يتطلب وجود الوظيفة على الفرع الافتراضي) ثم `gh workflow run env-gate-probe-dispatch.yml --ref arena/b81845cb-celasay` — المتوقع: رفض الوظيفة قبل خطواتها · **(e) ⏳** لا نشر Vercel ولا نقل أسرار أثناء تنفيذ P0-1 — يتوقف على قرار تسلسل الدمج.
- **لماذا هذا الإعداد حاسم:** ربط وظيفة `deploy` في `.github/workflows/deploy-production.yml` بـ `environment: Production` لا يكفي وحده إذا بقيت البيئة مفتوحة لكل الفروع أو بقي `VERCEL_TOKEN` في **Repository Secrets** (لأن فرعًا معدّلًا قد يحذف سطر `environment:` ويقرأ سر المستودع). اكتمال العزل يتطلب خطوتين بيد المالك:

### الخطوة أ — قصر بيئة `Production` على فرع `main` فقط

```bash
gh api -X PUT repos/celiaelazamey-arch/celasay/environments/Production --input - <<'JSON'
{
  "deployment_branch_policy": {
    "protected_branches": false,
    "custom_branch_policies": true
  }
}
JSON

gh api -X POST repos/celiaelazamey-arch/celasay/environments/Production/deployment-branch-policies \
  -f name=main -f type=branch
```

البديل من الواجهة: **Settings → Environments → Production → Deployment branches and tags → Selected branches and tags → Add deployment branch or tag rule: `main` → Save protection rules**.

### الخطوة ب — نقل أسرار النشر إلى `Production` وحذف نسخها من مستوى المستودع

```bash
# 1) سجّل القيم داخل بيئة Production فقط (سيطلب gh إدخال القيمة بأمان دون طباعتها):
gh secret set VERCEL_TOKEN --env Production --repo celiaelazamey-arch/celasay
# وإن كنت تستخدم مسار الـ Hook أو إشعارات النشر، انقلها كذلك إلى البيئة نفسها:
# gh secret set VERCEL_DEPLOY_HOOK_URL --env Production --repo celiaelazamey-arch/celasay
# gh secret set SLACK_WEBHOOK_URL --env Production --repo celiaelazamey-arch/celasay
# gh secret set TELEGRAM_BOT_TOKEN --env Production --repo celiaelazamey-arch/celasay

# 2) احذف النسخة العامة من Repository Secrets كي لا يصل إليها أي فرع أو workflow آخر:
gh secret delete VERCEL_TOKEN --repo celiaelazamey-arch/celasay
# gh secret delete VERCEL_DEPLOY_HOOK_URL --repo celiaelazamey-arch/celasay
```

### التحقق السلوكي بعد التطبيق (الفرع مقابل `main`) — **دون تنفيير نشر فعلي**

> **التصميم المعتمد (تصحيح المالك 2026-12-14):** الإثبات السلوكي = **reusable workflow ثابت المحتوى**
> (لا أوامر نشر، لا أسرار، لا checkout، وظيفة واحدة `environment: Production`) مثبَّت على `main` بـSHA،
> يستدعيه ملف رقيق بـ`workflow_dispatch`. الاختبار يُشغَّل من فرع `arena/*` فيرفضه GitHub **قبل خطواته**
> لأن `GITHUB_REF` لا يطابق قاعدة `main`. **مرفوضان تصريحًا:** `POST /deployments` (استدعاء API، لا وظيفة
> بيئة — كان خطوتين هنا وأُزيل بقرار المالك) و`gh workflow run deploy-production.yml --ref arena/*`
> (محاولة نشر فعلية). حارس `GITHUB_REF` في `deploy-production.yml:55` يبقى **دفاعًا في العمق لا بديلًا**
> عن سياسة البيئة.

**الملفان (يُنشئهما الوكيل على الفرع؛ يُدمجان `--merge` لا squash حتى يبقى SHA الـreusable داخل تاريخ `main`):**

1. `.github/workflows/env-gate-probe.yml` — `on: workflow_call`، وظيفة واحدة `environment: Production`، خطوة `echo` واحدة.
2. `.github/workflows/env-gate-probe-dispatch.yml` — `on: workflow_dispatch`، وظيفة واحدة تستدعي الأول بـ
   `uses: celiaelazamey-arch/celasay/.github/workflows/env-gate-probe.yml@<40-hex-SHA>` — SHA commit منشور
   على `main` (**شرط المالك: لا يُعتمد دليل SHA قبل التحقق من نشره على `main`**).

**ملاحظة تسلسل (قرار المالك قبل الدمج):** أي دفع إلى `main` يشغّل `deploy-production` (لا path filter) —
خيارات التوقيت: (أ) الدمج أثناء نافذة الصفر قواعد (`fail-closed` محتمل ← بلا نشر)، (ب) بعد قاعدة `main`
(النشر سيعمل)، (ج) بتفعيل `VERCEL_DEPLOY_HALTED` حول الدمج (إعداد نشر — خارج P0-1).

**الخطوات — يُنفَّذها الوكيل ويسجّل الناتج، والمُخاطَب `celiaelazamey-arch`:**

```bash
# 0) فحص الإعداد آليًا (يجب أن يطبع [PASS] Production environment restricted to main):
npm run verify:owner-settings

# 1) قراءة الإعداد والقواعد مباشرة (الدليل القابل لإعادة التحقق):
gh api repos/celiaelazamey-arch/celasay/environments/Production -q '{deployment_branch_policy, protection_rules: [.protection_rules[].type]}'
gh api repos/celiaelazamey-arch/celasay/environments/Production/deployment-branch-policies -q '{total_count, branch_policies: [.branch_policies[] | {name, type}]}'
# المتوقع: custom_branch_policies: true + قاعدة واحدة main من نوع branch (total_count: 1).

# 2) اختبار الرفض السلوكي — من فرع arena/* (يتطلب حضور الملف على main أولًا):
gh workflow run env-gate-probe-dispatch.yml --ref arena/<branch>
gh run list --workflow=env-gate-probe-dispatch.yml --limit 1
gh run view <run-id> --log
# المتوقع: وظيفة Production تُرفض قبل خطواتها (لا step يُنفَّذ، لا سر يُقرأ، لا نشر)؛
# الرسالة تُسجَّل كما وردت دون إعادة صياغتها.

# 3) إثبات أن مسار النشر الوحيد مقيّد بـmain (قراءة فقط):
grep -n "branches:" .github/workflows/deploy-production.yml   # push: [main] وحده
grep -rn "environment:" .github/workflows/
# deploy-production.yml:39 (النشر) + env-gate-probe.yml (الاختبار الثابت)
```

**شرط الإغلاق:** البنود 1 و2 و3 كلها في نفس الجلسة والنتيجة مسجَّلة هنا بتاريخ التنفيذ — لا يُغلق البند
بتعديل الإعداد وحده. قبل تشغيل البند2 يُتحقق أن SHA الـreusable منشور على `main`
(`gh api repos/celiaelazamey-arch/celasay/commits/<SHA>` → 200).

> **لماذا تغيّر تصميم الاختبار؟** الوصف الأول «استدعاء API» كان خاطئًا (رد 401/403/404 حسب التوكن لا يثبت
> سياسة البيئة)، ثم جاء `POST /deployments` كخطوة3–4 ورفضه المالك (استدعاء API لا وظيفة بيئة). **التصميم
> الحالي وحده يقيس الهدف:** reusable ثابت المحتوى مثبَّت على `main` بـSHA، يُشغَّل من `arena/*`، فيرفضه
> GitHub على بوابة البيئة قبل أي step.

## 4. ما **لا** يُنفَّذ (قرار سابق لا نُعيد فتحه)

| الإعداد | القيمة | السبب |
|---|---|---|
| `has_discussions` | يبقى `false` | لا مجتمع حقيقي بعد، ورخصة مخصّصة تجعل المنتدى بلا جمهور |
| Allow new users to sign up (Supabase) | **يُعطَّل قبل أي ظهور عام — شرط لازب** | تسجيل مفتوح = إنفاق مفاتيح LLM الخاصة بالمالك (`AUDIT_2027` P0-3). **لا عرض عام ولا مشاركة رابط قبل تنفيذ هذا البند.** |
| Secret Scanning / Dependabot alerts | لم يُتحقَّق من حالتهما (403) | أوامر التحقق في §5 |

## 5. ما لم أستطع قياسه (فجوة في هذا المستند، لا تُخفى)

`gh api` بتوكن الجلسة رجع `403` أيضًا على:
`/branches/main/protection` · `/vulnerability-alerts` · `/rulesets` (قراءة).

لذا **لا أستطيع تأكيد** إن كان Secret Scanning أو Dependabot alerts مفعّلًا. تحقّق بنفسك:

```bash
gh api repos/celiaelazamey-arch/celasay/vulnerability-alerts -i | head -3   # 204 = مفعّل، 404 = معطّل
gh api repos/celiaelazamey-arch/celasay --jq '.security_and_analysis'
```

ولتعطيل التسجيل الذاتي (شرط §4) — من لوحة Supabase لا من API:

```
Supabase Dashboard → Authentication → Sign In / Providers → Email → Disable "Allow new users to sign up"
```

التحقق: تسجيل خروج ثم محاولة `signup` ببريد جديد يجب أن تُرفض. **لا شيء في هذا المستودع يمكنه التحقق من ذلك نيابةً عنك**، فسجّل التاريخ بعد الفحص.

## 6. معنى `NOASSERTION` في صفحة المستودع

GitHub يصنّف `LICENSE.md` كـ `license.key = other` و `spdx_id = NOASSERTION`. هذا **صحيح ومقصود**: الملف ترخيص مخصّص (All Rights Reserved) لا نص OSI. لا تحاول «إصلاحه» بإضافة MIT/Apache — الحارس في `tests/repoConsistency.test.ts` سيفشل، لأن ذلك يغيّر قرار المالك لا وسمًا تقنيًا.

## 7. تحقّق بلا تصديق: `npm run verify:owner-settings`

```bash
npm run verify:owner-settings
```

قراءة فقط (لا يكتب شيئًا) ويفحص البنود الثلاثة القابلة للقراءة آليًا، ويطبع `PASS` / `FAIL` / `UNVERIFIED` لكل بند مع أمر الإصلاح، ثم:

- `exit 0` ⇒ كل ما يمكن قراءته سليم، **ولا بند تُرك بلا قراءة**.
- `exit 1` ⇒ إعداد مالك ناقص فعلاً: المستودع **غير جاهز** لرابط عام.
- `exit 2` ⇒ بند **لم يُقس** (شبكة محجوبة أو بيئة ناقصة). ليست «سليمة»، وليست فشلاً مقيسًا.

> كان هذا القسم يذكر `MANUAL` و`exit 0` عنصرٍ تُرك بلا قراءة. قياس 2026-12-08
> أظهر أن البوابة تطبع `[UNVERIFIED]` وتخرج `0` وتُنهي بجملة «All readable
> checks pass» — أي أن **«لم أقس» كان يُقرأ «سليم»**. صُحِّح الرمز إلى `2`، وصار
> القرار دالة نقية يغطّيها `tests/ownerSettingsVerdict.test.ts` (6 حالات، وقد
> أُثبت أنها تفشل حين يُعاد العيب).

النتيجة عند كتابة هذا المستند (2026-12-05):

```
[FAIL] Private vulnerability reporting — {"enabled":false}
[FAIL] Topics — none set
[FAIL] Ruleset on default branch — none
[MANUAL] Supabase self-signup disabled — not verifiable from here
3 owner setting(s) still missing — the repo is not ready for a public link.
```

## 8. ما جُرِّب في 2026-12-05 ثانيةً: `admin: true` ومع ذلك `403`

**القياس:** `gh api repos/celiaelazamey-arch/celasay --jq '.permissions'` ⇒
`{"admin":true,"maintain":true,"pull":true,"push":true,"triage":true}`.

**الاستنتاج الخاطئ الذي كان سيُبنى عليه:** «إذن أستطيع تنفيذ الإعدادات الآن».

**الحقيقة المقاسة:** كل كتابة أُعيدت بالرسالة نفسها:

| الطلب | النتيجة |
|---|---|
| `PUT .../private-vulnerability-reporting` | `403 Resource not accessible by integration` |
| `PUT .../topics` | `403 Resource not accessible by integration` |
| `POST .../rulesets` | `403 Resource not accessible by integration` |

**الدرس:** `admin: true` هو **دور المستخدم في المستودع**، وليس صلاحية تطبيق GitHub.
التوكن هنا توكن تطبيق مصغّر (`GH_TOKEN` في هذا الصندوق) لا يملك الـ scopes اللازمة
(`repo` الكتابي / `administration`). لذلك **العضوية الإدارية لا تعني القدرة على الكتابة**.

**النتيجة:** البنود الثلاثة تبقى بيد المالك. **لا تُعِد المحاولة من هنا** — أعِد القياس
فقط إن تغيّر نوع التوكن المزوَّد للصندوق (لا إن تغيّر `.permissions`).

## 9. بعد التنفيذ

حدّث §الحالة المقاسة أعلاه في نفس الـ PR الذي يُنفَّذ فيه، أو اتركها للمالك مع تاريخ التنفيذ. **لا تكتب «مفعّل» قبل تشغيل أمر التحقق** — الفحص هو الدليل.

## 10. `MANUAL` كان تسمية خاطئة — صار `UNVERIFIED` (2026-12-05)

بند Supabase في `verify:owner-settings` كان يطبع `[MANUAL]` ويقول «غير قابل للتحقق من هنا (لا يوجد management token)». **هذا وصف ناقص**: القيمة المطلوبة (`disable_signup`) منشورة على **نقطة عامة** لا تحتاج أي توكن:

```bash
curl -H "apikey: <publishable key>" https://<ref>.supabase.co/auth/v1/settings
```

الفحص صار يقرأها فعلًا. لكن في **هذه البيئة** تعذّر الوصول الخارجي:

```
[UNVERIFIED] Supabase self-signup disabled — unreachable: fetch failed
```

فالتسمية الجديدة دقيقة: `UNVERIFIED` = **لم نستطع النظر**، لا **على إنسان أن ينظر**.

### ما جرى فعلًا في اللوحة

`disable_signup` ضُبط على `true` عبر موصل Supabase، وتم التحقق منه بـ `get_auth_config` **بعد** الكتابة:

```json
{ "disable_signup": true, "external_email_enabled": true }
```

`update_auth_config` استبدل الحقول التي يملكها موصل Supabase فقط؛ حقول مثل `rate_limit_email_sent` و`security_captcha_provider` و`sms_provider` بقيت كما هي.

### ما يبقى بيد المالك

```bash
npm run verify:owner-settings
```

على جهاز به وصول خارجي + توكن `gh` إداري، سيطبع `PASS` للبند الرابع إن كان مغلقًا. لا يُكتب «مفعّل» قبل تشغيله.

---

## 11. خطة التنفيذ اليدوي — ثلاثة إعدادات لا يكتبها هذا الصندوق (2026-12-12)

هذا القسم **خطة**، لا ادعاء تنفيذ. كل سطر منه إما أمر أُدرج للنسخ أو رقم قِيس في
هذه الجلسة. القاعدة الحاكمة من §9 تُطبَّق هنا أيضًا: **لا يُكتب «مفعّل» قبل أن يعيد
`npm run verify:owner-settings` رمز 0.**

### 11.0 الحالة المقيسة الآن (الأساس الذي تُبنى عليه الخطة)

```
$ npm run verify:owner-settings
[PASS]       Private vulnerability reporting — enabled=true
[PASS]       Topics — 13 set: agent-workspaces, ai-agents, llm, nextjs, oauth2, …
[PASS]       Ruleset on default branch — main-protection
[UNVERIFIED] Supabase self-signup disabled — no SUPABASE_URL / publishable key in the environment
[PASS]       Production environment restricted to main — custom_branch_policies: [main]

no failures among readable checks, but 1 could not be read — not a clean pass. (exit=2)
```
(حُدِّثت لقطة §11.0 في 2026-12-15T08:31:11Z بعد إضافة قاعدة `main`/`branch` id 71040737: قبلها كان سطر Production `[FAIL] … 0 branch rules configured`، وقبل2026-12-14 كان `deployment_branch_policy = null` — التسلسل مسجَّل في §3-ب.)


قبل 2026-12-12 كان هذا المخرج نفسه يطبع **`[FAIL] … cannot read (403 …)`** لبند
pvr و**`[FAIL] … none`** لبند Topics عند تعذّر القراءة. أي أن الأداة كانت تدّعي
غياب إعداد في اللحظة التي لم تنظر فيها. أُصلح ذلك في نفس الدفعة (المصدر:
`tools/ownerSettingsCheck.mjs` → `discriminate()`، والاختبارات الخمسة في
`tests/ownerSettingsVerdict.test.ts`). المخرج أعلاه بعد الإصلاح: **عنصران
مقروءان، وواحد غير مقروء، وواحد فاشل فعلًا** — وهذا هو التمييز الذي يجعل
الجملة الأخيرة قابلة للتصديق.

### 11.1 البند الوحيد الفاشل فعلًا: `Production` مفتوحة لكل الفروع

> **حالة (2026-12-15T08:31:11Z): أُغلق** — القيمة الآن `custom_branch_policies: true` + قاعدة واحدة `main` من نوع `branch` (id 71040737)، و`npm run verify:owner-settings` → `[PASS] Production environment restricted to main — custom_branch_policies: [main]`. سجل الإغلاق الكامل وتصحيح مسار التنفيذ في §3-ب. الجدول أدناه يبقى كما قُرئ في 2026-12-12 (تاريخه محفوظ).

| | |
|---|---|
| **القيمة المقيسة** | `"deployment_branch_policy": null` و`"protection_rules": []` |
| **الأثر** | أي فرع في المستودع يستطيع الدخول إلى بيئة `Production`؛ ووظيفة النشر مرتبطة بها |
| **لماذا لم يُصلَح هنا** | `PUT` يعيد `403 Resource not accessible by integration` رغم `admin: true` (§8) — صلاحية الصندوق تكتب الكود لا إعدادات المستودع |

**الخطة (دقيقتان، بيد المالك):**

1. `gh auth status` على جهاز المالك — يجب أن تظهر صلاحية `admin:org` أو مالك المستودع.
2. نفّذ الخطوتين في §3-ب حرفيًا (`PUT …/environments/Production` ثم
   `POST …/deployment-branch-policies -f name=main -f type=branch`).
3. التخفيف المؤقت القائم لا يُغني عن الخطوة 2: وظيفة النشر ترفض أي `GITHUB_REF`
   غير `main`، لكن الحارس في المستودع لا يمكن أن يمنع فرعًا من حذف السطر.
4. **الدليل المطلوب:** `npm run verify:owner-settings` يجب أن يطبع
   `[PASS] Production environment restricted to main`.
5. في نفس الـPR: حدّث جدول §11.0 بالتاريخ والالتزام، أو اتركه — لكن لا تكتب
   «مفعّل» بدونه.

**معيار الإغلاق (قابل للقياس):** `deployment_branch_policy.custom_branch_policies
== true` و`deployment-branch-policies` يعيد عنصرًا واحدًا اسمه `main`.

### 11.2 العنصر غير المقروء: تسجيل Supabase الذاتي

| | |
|---|---|
| **سبب `UNVERIFIED`** | لا `NEXT_PUBLIC_SUPABASE_URL` ولا مفتاح publishable في بيئة الصندوق |
| **الحالة الفعلية بحسب §10** | `disable_signup: true` ومُتحقَّق عبر `get_auth_config` في 2026-12-05 |
| **لماذا يبقى `UNVERIFIED`** | «تحقّقتُ مرة في لوحة» ≠ «الفحص يقرأه الآن»؛ الفحص لا يصدّق ذاكرة |

**الخطة:**

```bash
# قيمة publishable علنية بطبيعتها (تظهر في حزمة العميل) — ليست سرًا.
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key> \
npm run verify:owner-settings
```

**معيار الإغلاق:** السطر الرابع يصبح `[PASS] … enabled=…` لا `[UNVERIFIED]`.
**البديل إذا رفض المالك تمرير المفتاح:** يبقى `UNVERIFIED`، وهو صادق؛ لا يُرقّى
إلى `PASS` أبدًا بلا قراءة.

### 11.3 المحتوى: قسم §9 وما يبقى بيد المالك

§9 نصّه أعلاه (سطر واحد): بعد التنفيذ، حدّث §الحالة المقاسة في نفس الـPR أو اتركها
للمالك بتاريخ التنفيذ، ولا تكتب «مفعّل» قبل الفحص. لا يُغيّر شيء فيه؛ بند §11.1
هو الذي يُحدّث جدوله.

### 11.4 ما لا تدّعيه هذه الخطة

- لا تدّعي أن `403` سيزول بتغيير في الكود — إنه حدّ صلاحية، وقد أُثبت مرتين (§8 و§7 من التقرير).
- لا تعد بتغيير في `verify:owner-settings` يُخفي العناصر غير المقروءة. سلّم رموز
  الخروج كما هو في `summarize()`: `1` إذا وُجد فشل **مقيس** (وقتها يُذكر عدد غير
  المقروء بين قوسين)، و`2` إذا لم يُوجد فشل مقيس لكن وُجد عنصر لم يُقرأ، و`0` إذا
  نجح كل ما قُرئ. الترتيب مقصود: الفشل المثبت يغلب الغموض، والغموض يغلب «نظيف».
- لا تعتبر بند Topics/PVR «مكتملًا» بلا قراءة: `discriminate()` تعيد `known:false`
  و`summarize()` يعدّه في «could not be read»، لا في «missing». هذا هو الفرق بين
  «لم أجد» و«لم أنظر»، وقد صار مُختبَرًا.

### 11.5 قرار المالك 2026-12-20: فتح Google للأعضاء الجدد

**المطلوب:** أن يسجّل أي حساب Google جديد ويدخل ويحصل على مساحة عمل شخصية بأقل
حماية قائمة. أثبت الفحص أن العائق ليس في هذا المستودع:

- `disable_signup` في مشروع الإنتاج `fjvwinhmqrgpegcpkwwb` **إعداد لوحة** لا
  يكتبه الكود ولا يقرأه في هذه الجلسة (موصل Supabase يرد `403` على `fjvw…`)،
  وقيمته المقيسة على المشروع الأول `yqzhgogmtscoqejuxplv` هي `true` (2026-12-19).
- `disable_signup=true` لا يمنع تسجيل البريد وحده: يرفض Supabase أول دخول OAuth
  لحساب جديد بـ`error=access_denied&error_code=signup_disabled`
  (<https://github.com/supabase/auth/issues/1677>). لذلك أُضيف في
  `src/app/api/auth/callback/route.ts` مسار يعرض `auth_error=signup-disabled`
  بدل الرسالة العامة، وأُصلح `resolveVisibleError` ليعرض الرمز الموثوق ذا
  الشرطة بنصّه الصحيح لا `unknown`.

**الخطوات التي يملكها المالك وحده (ولا يمكن تنفيذها من الجلسة):**

1. `fjvwinhmqrgpegcpkwwb` ← Authentication ← Sign In / Providers ← تفعيل
   «Allow new users to sign up» (`disable_signup: false`). بعدها يصبح
   `https://fjvwinhmqrgpegcpkwwb.supabase.co/auth/v1/settings` قارئًا
   `disable_signup=false` لـ`npm run verify:owner-settings`.
2. تأكيد أن متغير GitHub Actions غير السرّي `CELASAY_APPROVED_PROJECT_REF`
   يساوي `fjvwinhmqrgpegcpkwwb`. بدونه `projectStatus()` = `unapproved`، وسياسة
   `blockProjectTraffic()` تحجب الطلبات وتُبقي التجهيز `blocked` — أي أن
   `CELASAY_PROVISIONING=open` لا يفتح شيئًا قبل هذه الخطوة.
3. ترحيل `20261215000000_personal_workspace.sql` مطبَّق على `fjvw…` (كان
   مُعلَّقًا في قياس 2026-12-19)، وإلا فشل التجهيز بـ503.
4. شاشة موافقة Google OAuth: إخراج التطبيق من Testing أو إضافة الحساب الجديد
   كـTest user (انتهاء صلاحية رمز التحديث خلال 7 أيام في Testing).

**ما يفعله هذا المستودع بعد ذلك:** `CELASAY_PROVISIONING=open` في Vercel
Production (قيمة ثالثة غير `true`/`false`، أضيفت في نفس جلسة القرار) يمنح
المساحة لكل حساب موثّق بعد تطابق المشروع، ولا يسلّح حدود التكلفة: `open`
لا يجعل `agentAllowance.configured()` صحيحًا، بخلاف `true` الذي بلا
`AGENT_*_UNITS` يعيد `503 agent-allowance-unavailable`. لا حدّ يومي جديد ولا
CAPTCHA ولا إيقاف طارئ جديد في هذا القرار؛ `AGENT_EXECUTION_PAUSED=true` وأي
`AGENT_*_UNITS` هما المقبضان القائمان، ويُعلن خطر التكلفة هنا صراحةً لأن التسجيل
صار مفتوحًا لأي حساب Google.

**ما لم يُنفَّذ في الجلسة:** لا تغيير على `disable_signup` (403 على الموصل، ولا
وصول للوحة)، ولا على متغيرات Vercel أو GitHub Actions. `README:155` ودستور
الوكيل يبقيان يذكران `disable_signup=true` لأنهما يقيسان الحالة الحيّة، ولا
يُقلبان إلا بعد تنفيذ الخطوة 1 وتأكيد القراءة بـ`npm run verify:owner-settings`.

## 12. فرض توقيع الالتزامات على `main` — قرار 2026-12-26 (لا يملكه وكيل)

**ما قِيس اليوم، وهو سبب هذا البند:** `required_signatures` **نشطة** في `Protect Main Branch`
(قراءة `gh api repos/celiaelazamey-arch/celasay/rulesets/<id>`)، ومع ذلك خمسة رؤوس طلبات مدموجة
`verified=false · reason=unsigned`:

```bash
for n in 323 322 320 319 318; do
  sha=$(gh pr view $n --json headRefOid --jq .headRefOid)
  gh api repos/celiaelazamey-arch/celasay/commits/$sha \
    --jq '"\(.sha[0:7]) verified=\(.commit.verification.verified) reason=\(.commit.verification.reason)"'
done
```

**القرار (بموافقة المالك في الجلسة، 2026-12-26):** فرض التوقيع، لا إبقاؤه تشريفيًا. لذلك صار
البند **يُقاس** بدل أن يُروى: `npm run verify:owner-settings` يُخرج اليوم

```
[FAIL] Commit signing enforced on main — rule active but NOT enforced: 5/5 merged PR heads unsigned
```

وسيبقى `FAIL` حتى يُدفع رأس موقَّع. الحارس النقي في `tests/ownerSettingsVerdict.test.ts`
(6 تصريحات) يمنع أن تُقرأ الخضرة من غير قياس: قاعدة نشطة + رؤوس غير موقّعة = **FAIL**، وصفر
رأس مقيس = **UNVERIFIED** (لا حكم)، وقواعد غير مقروءة = **UNVERIFIED**.

**خطوات المالك (بالترتيب، ولا واحدة بيد الوكيل):**

1. مفتاح توقيع على الحساب: `Settings → SSH and GPG keys → New SSH key` بنوع *Signing Key*
   (أو مفتاح GPG). التوليد والتسجيل بيد المالك: توكن الجلسة يُرفض بـ`403` على `user/keys`
   و`user/gpg_keys`، ولا `gpg` ولا `~/.ssh` في هذا الصندوق (موثّق في `KNOWN-LIMITS.md`).
2. ضبط المستودع المحلي:

   ```bash
   git config user.signingkey ~/.ssh/celasay_signing.pub
   git config gpg.format ssh
   git config commit.gpgsign true
   ```

3. توقيع رأس الطلب الحالي (`git commit --amend -S --no-edit` ثم دفع) أو التزام تالٍ موقَّع،
   ثم التحقق:

   ```bash
   gh api repos/celiaelazamey-arch/celasay/commits/<sha> --jq '.commit.verification.verified'
   ```

**الإثبات المطلوب (وهو وحده ما يُغلق البند):** رأس موقَّع يحوّل `mergeStateStatus` من `BLOCKED`
إلى `CLEAN` **بغير** تجاوز. **لماذا لم يُثبت بعد:** التوقيع بمفتاح غير مسجَّل يبقى `unverified`،
فلا يميّز بين «قاعدة التوقيع هي المانعة» و«مانع آخر داخل نفس القاعدة»؛ والتجربة القاطعة تحتاج
الخطوة 1، أي يد المالك. حتى ذلك الحين تُقرأ المادة 1 §3 من الدستور حرفيًا: القاعدة موجودة،
والفرض **غير حاصل**، والدمجان #322/#323 وقعا تحت التجاوز.

**ما لا يجوز للوكيل فعله (منع الانزلاق، معلن لا مفروض):** لا يدّعي أن «التوقيعات مطلوبة» بصيغة
محقَّقة؛ ولا يحوّل بند `FAIL` إلى `UNVERIFIED` لتمرير الأداة؛ ولا يوقّع بمفتاح غير مسجَّل ثم
يسمّي ذلك تحققًا. وإن تعذّر على المالك التوقيع فالبديل الشريف **إطفاء القاعدة** وكتابة ذلك في
الدستور، لا إبقاؤها نشطة بلا فرض.
