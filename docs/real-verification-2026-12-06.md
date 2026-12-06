# تقرير التحقق والمعالجة — 6 ديسمبر 2026

- **الفرع:** `arena/0e85fd43-celasay` (من `main` عند `515969e4` — PR #74)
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
- **تصلّب GitHub Actions:** نقل `steps.probe.outputs.*` إلى `env:` في `sentinel.yml`، رفع `post-deploy-verify.yml` إلى Node 24 مع `--expected-sha "$EXPECTED_SHA"`، وإضافة `timeout-minutes` وبوابة بايثون السريعة إلى `ci.yml`.
- **تنظيف `tools/readinessScore.mjs` وتزامن التوثيق:** إزالة المتغيرات الميتة، حساب عدد الحدود `R[1-9]` ديناميكيًا، وإصلاح رابط `SECURITY.md` وإشعار الترخيص في `CONTRIBUTING.md`.

## 3. لقطة `/api/health` الحيّة (`2026-12-06T08:00:34.797Z`)

- `ok: true`, `status: "healthy"`
- **مفعّل (`true`):** `authConfigured` · `supabaseSyncConfigured` · `distributedRateLimit` · `vercelApiConfigured` · `googleDriveConnectorConfigured` · `liveLlmProviders: ["openai", "gemini", "openrouter"]`
- **غير مهيأ بصدق (`false`):** `githubConnectorConfigured` · `notionConnectorConfigured` · `linearConnectorConfigured` · `dropboxConnectorConfigured`

## 4. الحدود المتبقية وإجراءات المالك

| المعرّف | البند | الحالة / الإغلاق |
|---|---|---|
| R1 | حدّ النشر اليومي في Vercel (`api-deployments-free-per-day`) | 17 من آخر 20 PR رُفضت بعد >100 نشر/24h (آخر `READY`: PR #72 `eef6610`). يُعاد نشر `main` بعد انقضاء النافذة، ثم يثبت `commitSha` في `/api/health` النسخة تلقائيًا. |
| R2 | الإثبات التشاركي لـ Redis Rate Limit عبر مثيلات متعددة | `distributedRateLimit=true` حيًا وكل 33 مسار API محمي؛ الإثبات السلوكي المتزامن يتطلب جلسة اختبار مصرّح بها. |
| R3 | استدعاء LLM حي | التوصيل مختبر و3 مزوّدين مفعّلون حيًا؛ لم يُنفق توكن ضمن التحقق. |
| O1 | 3 إعدادات مالك في GitHub + Dependabot alerts | `GH_TOKEN` في الصندوق يُعيد `403` رغم `admin:true` (`docs/OWNER-SETTINGS.md` §8). تُنفَّذ بتوكن المالك. |
| O2 | فشل بدء `.github/workflows/welcome.yml` (`24/24 startup_failure`) | كل تشغيلات `pull_request_target` تنتهي خلال `0s` بصفر jobs؛ فحص سبب الرفض يتطلب فتح تبويب Actions في واجهة GitHub. |
| O3 | `password_hibp_enabled = false` في Supabase Auth | يتطلب خطة Supabase Pro (قيد الخطة المجانية). |
| P3 | الدالة القديمة `public.sync_agent_session` | غير مستدعاة في الكود ومحصورة في `service_role`؛ مرشحة لحذف في ترحيل مستقل لاحقًا. |
