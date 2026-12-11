# إعدادات المستودع التي تتطلب صلاحية المالك — `docs/OWNER-SETTINGS.md`

- **الحالة المقاسة (2026-12-05):** `private-vulnerability-reporting.enabled = false` · `topics = []` · `rulesets = []` · `has_discussions = false`.
- **لماذا هذا الملف موجود:** توكن الجلسة الآلي أعاد `403 Resource not accessible by integration` على كل محاولات التعديل. هذه إعدادات **لا يملكها وكيل**، فصيغت كأوامر جاهزة ينفّذها المالك.
- **قاعدة الصدق:** كل أمر أدناه مُشتق من أسماء الفحوص الفعلية في هذا المستودع (`gh api .../commits/main/check-runs` ⇒ `analyze (javascript-typescript)`, `e2e`, `verify (24)`, `verify (26)`, `verify /api/health contract`). لا اسم فحص مختلق.

> الترتيب مقصود: **1** يغلق قناة إبلاغ موثّقة لكنها معطّلة، **2** يجعل المستودع قابلًا للاكتشاف، **3** يمنع دفعًا مباشرًا يكسر البوابات.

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

### التحقق السلوكي بعد التطبيق (الفرع مقابل `main`)

```bash
# 1) فحص السياسة آليًا (يجب أن يطبع [PASS] Production environment restricted to main):
npm run verify:owner-settings

# 2) اختبار سلبي — تشغيل النشر من فرع غير main يجب أن يرفضه GitHub قبل تسليم أي سر:
gh workflow run deploy-production.yml --ref arena/<branch> --repo celiaelazamey-arch/celasay
```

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
