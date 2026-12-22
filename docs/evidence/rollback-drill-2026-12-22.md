# تمرين rollback — تطبيق dry-run لاستعادة `a328d5a` (2026-12-22)

- **النطاق:** محاكاة كاملة (dry-run) عبر وضع `plan` في `tools/vercel_deploy_agent.py` — **لا يمس الإنتاج، ولا يرسل أي طلب نشر** (`mutation_performed: false` مُتحقق في المخرجات).
- **الالتزام المستهدف:** `a328d5aaa6bbe7bb7070a40a3ab74ff1f50ac00d` (آخر رأس أخضر قبل سلسلة #278/#279).
- **الالتزام قيد التراجع عنه (الأصلي):** `8445eb0589d31e8ec1063d0562abb5d8e586635d`.
- **الحدّ المعلن:** هذا تمرين على مستوى الإجراء والجاهزية. زر Instant Rollback في وحدة تحكم Vercel **لم يُضغط**، وفحص الشبكة الحيّ `verify-live` لم يُنفَّذ من بيئة التدقيق (لا شبكة إلى `api.vercel.com` ولا توكن). ما لم يُقاس هنا مُعلن لا مخفي.
- **الأدلة الخام:** [`rollback-drill-plan-a328d5a.json`](./rollback-drill-plan-a328d5a.json) (مخرج الأداة حرفيًا).

## 1) فحص التوافق مع قاعدة البيانات — **0 ترحيلات**

```bash
git diff a328d5a..8445eb0 --name-only -- supabase/   # ⇒ 0 ملف
```

النطاق الكامل بين الالتزامين: 7 ملفات (`.github/workflows/ci.yml` · `README.md` · `docs/STATE-DOSSIER-AR.md` · `docs/evidence/retrieval-eval-2026-12-16.json` · `tests/repoConsistency.test.ts` · `tests/test_nation_builder.py` · `tools/nation_builder.py`) — **لا `.sql` ولا `src/`**. أي رجوع كودي إلى `a328d5a` لا يترك جدولًا أو دالةً خلفه.

**القاعدة الصارمة (مطبَّقة في هذا التمرين):**

1. إرجاع Vercel = إرجاع **التطبيق وحده**. لا أمر في هذا الإجراء يلمس Supabase.
2. أي أثر في الجداول (ملح/ترحيل جديد) يُعالَج بـ**Forward-Fix Migration مستقل** — لا بإرجاع النشر أبدًا.
3. استثناء مُعلن من `docs/CRYPTO-INVENTORY.md §ب`: لا تراجع نسخة التطبيق إلى ما قبل دعم `TOKEN_ENCRYPTION_KEY_PREVIOUS` بعد تشفير أي سجل بالمفتاح الجديد — تراجع كودي هنا يتطلب تحليل تشفير أولًا.

## 2) المحاكاة — أمر واحد ونتيجة واحدة

```bash
python3 tools/vercel_deploy_agent.py plan \
  --sha a328d5aaa6bbe7bb7070a40a3ab74ff1f50ac00d \
  --branch main --out docs/evidence/rollback-drill-plan-a328d5a.json
# ⇒ exit 0 · verdict: PLAN_READY · at_utc: 2026-12-22T08:36:34Z
```

| الحقل | القيمة المقاسة |
|---|---|
| `verdict` | **PLAN_READY** |
| `mutation_performed` | **false** (لا يُصدَّر إلا في وضع `deploy`) |
| `halted` | false (بوابة `VERCEL_DEPLOY_HALTED` مفتوحة) |
| `target_sha` / `branch` | `a328d5aa` / `main` |
| `auth_mode` | `none-honest-noop` (بلا توكن في بيئة التدقيق — إعلان صريح لا نجاح وهمي) |
| `api_endpoint` | `https://api.vercel.com/v13/deployments?forceNew=1&teamId=team_ubevSn7SuqnPhhBKARvtDqtQ` |
| `pre_checks` | **5/5 ناجحة**: `git diff --quiet` · `git diff --cached --quiet` · `python3 -m unittest` (542) · `verify_real.py --static-only` · `nodeTestSuite.mjs` (49/48 pass) · `vercel_json: ok` |

الحمولة المخططة (تُرسَل فعليًا فقط بأمر `deploy` ومع `VERCEL_TOKEN`):

```json
{"name": "celasay", "target": "production",
 "gitSource": {"type": "github", "repoId": "1482187308", "ref": "main",
               "sha": "a328d5aaa6bbe7bb7070a40a3ab74ff1f50ac00d"},
 "projectSettings": {"framework": "nextjs", "buildCommand": "npm run build", "installCommand": "npm ci"},
 "project": "prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR"}
```

## 3) توفر هدف التراجع (أدلة تاريخية — لا استعلام حيّ)

البناء المستهدف **نُشر واجتاز عقد الصحة ذاته** سابقًا:

| الدليل | Run |
|---|---|
| Deploy production @ `a328d5a` — success | [50992302916](https://github.com/celiaelazamey-arch/celasay/actions/runs/50992302916) |
| Post-deploy verify @ `a328d5a` (health + بصمة SHA + productionPass) — success | [50992302782](https://github.com/celiaelazamey-arch/celasay/actions/runs/50992302782) |
| الإنتاج حاليًا يخدم `8445eb0` — success | [51010262412](https://github.com/celiaelazamey-arch/celasay/actions/runs/51010262412) |

**الحدّ:** وجود نشر قديم في سجل Vercel لا يُستعلم عنه هنا (لا توكن/شبكة)؛ التحقق النهائي من قابلية الاستعادة يبقى على المشغّل في الوحدة قبل أي تمرين حقيقي.

## 4) إجراء التراجع المعتمد (مساران) وما بعد كل منهما

**المسار 1 — Instant Rollback (الأسرع، ثوانٍ):** Vercel Dashboard → Project `celasay` → Deployments → نشر `a328d5a` → *Instant Rollback*. لا يعيد بناءً ولا يلمس متغيّرات/أسرار.

**المسار 2 — إعادة نشر الـSHA (ما تفحصه المحاكاة أعلاه):** `VERCEL_TOKEN=<secret> python3 tools/vercel_deploy_agent.py deploy --sha a328d5a… --branch main` — نفس الحمولة التي بُرمجت في §2.

**قبول ما بعد التراجع (إلزامي في الحالتين):**

```bash
node tools/postDeployVerify.mjs --url https://celasay.vercel.app/api/health \
  --expected-sha a328d5aaa6bbe7bb7070a40a3ab74ff1f50ac00d --require-sha
node tools/productionPass.mjs --sha a328d5aaa6bbe7bb7070a40a3ab74ff1f50ac00d
```

**الميزانية الزمنية المقاسة (لا مُقدَّرة):** انتشار الإنتاج مرصود ~4 دقائق (2026-12-06، مذكور في ترويسة `post-deploy-verify.yml`)، وبوابة الانتظار ميزانيتها `15×20s≈5m` داخل `timeout-minutes: 10`.

## 5) النتيجة

| البند | الحكم |
|---|---|
| توافق قاعدة البيانات للرجوع (`0` ترحيلات) | ✅ مُتحقق |
| مسار إعادة النشر يخطط ويجتاز بواباته بلا بعثرة | ✅ `PLAN_READY` + 5/5 |
| فصل Vercel عن Supabase موثّق كقائمة تحقق | ✅ §1 |
| قبول ما بعد التراجع + الميزانية الزمنية | ✅ §4 |
| ضغط Instant Rollback فعليًا + `verify-live --sha` حيًّا | ⬜ لم يُنفَّذ — معلن، للتمرين الحقيقي القادم |

**الحكم: التمرين الافتراضي ناجح (PASS على مستوى dry-run).** الفجوة الوحيدة المعلنة هي التنفيذ الحيّ — وهي بدورها تتطلب موافقة منفصلة قبل لمس الإنتاج.

## 6) إعادة الإنتاج

```bash
git diff a328d5a..8445eb0 --name-only -- supabase/        # ⇒ فارغ
python3 tools/vercel_deploy_agent.py plan --sha a328d5aaa6bbe7bb7070a40a3ab74ff1f50ac00d \
  --branch main --out /tmp/plan.json && python3 -c "import json;print(json.load(open('/tmp/plan.json'))['verdict'])"
# ⇒ PLAN_READY
```
