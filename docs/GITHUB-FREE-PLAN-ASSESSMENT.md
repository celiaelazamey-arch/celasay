# تقييم «خطة GitHub Free» مقابل المستودع الفعلي — 2026-12-05

- **السياق:** ثلاثة مقترحات خطط (أساسية · متقدمة · متقدمة جدًا) للاستفادة القصوى من GitHub Free.
- **الطريقة:** فحص فعلي لكل بند مقابل هذه الشجرة وإعدادات المستودع الحية (`gh api`)، لا افتراض.
- **حقيقة حاكمة اكتُشفت أولًا:** المستودع **عام (public)** — `visibility: public`, `private: false` (فحص `gh api repos/...`).

> **أثر ذلك:** معظم بنود «تقليل استهلاك الدقائق» في الخطط لا تنطبق. المستودعات العامة
> تحصل على دقائق Actions **غير محدودة**، وكذلك CodeQL وSecret Scanning وBranch
> Protection (على المستودعات العامة). المكسب الحقيقي هنا **زمن المطوّر وسلامة
> السلسلة**، لا الفاتورة.

---

## 1. ما كان مطبَّقًا أصلًا (لا عمل مطلوب)

| البند | الدليل |
|---|---|
| `actions/cache` لـ npm | `cache: npm` في كتلتَي `setup-node` بـ `ci.yml` |
| `dependabot.yml` مجمّع أسبوعيًا (npm + actions) | `.github/dependabot.yml` بمجموعتَي `npm-updates` و`actions-updates` |
| `concurrency` لمهمة ما بعد النشر | `post-deploy-verify.yml:13` |
| تثبيت actions بـ SHA | `ci.yml` + `post-deploy-verify.yml` (من جولة التدقيق السابقة) |
| `permissions: contents: read` (أقل صلاحية) | `ci.yml` |
| مصفوفة Node 24/26 | `ci.yml` `matrix.node` |

---

## 2. ما أُضيف في هذه الجولة (ينطبق فعلًا)

| # | الإضافة | الأثر الحقيقي |
|---|---|---|
| 1 | **`.github/workflows/codeql.yml`** — `javascript-typescript` بـ `build-mode: none` | تحليل دلالي أمني مجاني على مستودع عام: يكشف XSS/حقن/مسارات غير آمنة في `src/`. **بلا بناء** ⇒ صفر دقائق بناء. مثبّت بـ SHA، أسبوعيًا + كل PR. |
| 2 | **`concurrency` في `ci.yml`** | دفعان متتاليان على الفرع نفسه: يُلغى الأول بدل تراكمه — وقت انتظار أقصر على كل PR. |
| 3 | **`e2e` على PRs + `main` فقط** | أكبر وظيفة (بناء + Chromium ≈ 46s) لم تعد تعمل عند كل دفع لفرع جانبي. |
| 4 | **`.devcontainer/devcontainer.json`** | بيئة كاملة (Node 24 + gh CLI + Playwright extension) من المتصفح؛ `postCreateCommand: npm ci`، منافذ 3000/3100، **بلا أي سر داخل الملف**. |
| 5 | **`vercel.json` → `git.deploymentEnabled: { main: true }`** | **إصلاح فشل حقيقي مُلاحَظ:** حصة بناء Vercel استُهلكت (`build-rate-limit`). الآن صفر بناء لغير `main`. |
| 6 | **حُرّاس في `tests/repoConsistency.test.ts`** (+7 اختبارات) | يمنع الانحدار: `concurrency`، نطاق e2e، الكاش، CodeQL بـ SHA، سياسة نشر Vercel، والـ devcontainer بلا أسرار. |

---

## 3. ما لا ينطبق على هذا المستودع — ولماذا (بصراحة)

| البند المقترح | لماذا لا ينطبق |
|---|---|
| **GitHub Pages + Static Export** | التطبيق **server-rendered** بالكامل: 33 مسار API (`ƒ`) + Supabase SSR + `proxy.ts` لبثّ CSP بنَوْنس لكل طلب. `output: 'export'` سيحوّله إلى موقع بلا خادم ⇒ يُعطّل المصادقة الإلزامية والمزامنة الذرية والحدود الموزّعة. **مستحيل تقنيًا بلا إعادة كتابة المنتج.** |
| **GitHub Container Registry (GHCR)** | لا يوجد أي `Dockerfile`؛ النشر عبر Vercel (Git Integration). إضافة صورة حاوية = تكلفة صيانة بلا مستهلك. |
| **GitHub Issues كقاعدة بيانات / JSON + jsDelivr** | **المصدر الموحّد للحقيقة هو Supabase** (Postgres 17 + RLS deny-by-default + `sync_owned_session` الذرّي). استبداله بـ Issues يهدم عزل المستخدمين (Security-01) ويُلغي المعاملات. مرفوض أمنيًا. |
| **Actions كخادم خلفي مجدول (`schedule`)** | المنطق الحسّاس (رموز OAuth، المفاتيح، حدود المعدل) يجب أن يبقى في مسار خادم مُصادَق مع تشفير `v1:iv:tag:ct`؛ لا يُنقل إلى عامل بلا سياق جلسة. |
| **فرع يتيم لتخزين البيانات** | مخرجات التشغيل الحقيقية في Supabase؛ ومخرجات الأدوات (`tools/evidence/`) صغيرة (KB) ومقصود أنها في Git للتدقيق. فرع يتيم = تعقيد بلا فائدة. |
| **`paths-ignore: ['**.md','docs/**']`** | **مُجرَّب ذهنيًا وقد يفشل هنا:** مراجعة `f52d7cf` نفسه كانت تغيير **docs فقط** بعد `43165e0`، وسلسلة «التكافؤ البنيوي» في `docs/real-verification` تعتمد على أن CI يمرّ على تلك الالتزامات. كما أن بعض التقارير تحرسها `tests/repoConsistency.test.ts` ⇒ تخطّيها يُخفي انحدار توثيق حقيقيًا (حدث فعلًا في هذه الجولة: 159→275). |
| **GitHub Models API** | الكتالوج الحالي `gpt-6-luna` / `gemini-3.6-flash` / `claude-sonnet-*-4-6/5-5` موصول بمزوّدين حقيقيين ومثبت في `/api/health`; إضافة مزوّد رابع يحتاج قرارًا ومفاتيح (مؤجَّل صراحة في `developer-rules-and-architecture.md`). |
| **`vercel deploy --prebuilt`** | مؤجَّل: يضيف توكنًا سريًا ومسار نشر ثانٍ موازٍ لتكامل Git. **البديل الأبسط الذي نُفِّذ:** `git.deploymentEnabled` في `vercel.json` (أدناه) — يوقف البناء لكل فرع وكل دفعة داخل PR، ويبقي الإنتاج على `main` فقط. |
| **Copilot Free / Student Pack** | إعداد حسابي شخصي، لا ملف في المستودع — لا شيء أستطيع تنفيذه هنا. |

---

## 3.1 اكتشاف حقيقي أثناء هذه الجولة — حصة بناء Vercel استُهلكت

على PR #50 نفسه، ظهر أن فحصَي Vercel فشلا:

```
Vercel – celasay        fail   → …?upgradeToPro=build-rate-limit
Vercel – celasay-m63k   fail   → …?upgradeToPro=build-rate-limit
```

**هذا ليس عيبًا في الشجرة:** كل مهام GitHub Actions كانت خضراء (verify 24/26 · e2e ·
CodeQL). الفشل من **حصة بناء Vercel المجانية** التي استُهلكت بكثرة البناء لكل دفعة
داخل كل PR على هذا الفرع الطويل.

**الإصلاح المُطبَّق — `vercel.json`:**

```json
{
  "ignoreCommand": "if [ \"$VERCEL_GIT_COMMIT_REF\" = \"main\" ]; then exit 1; else exit 0; fi",
  "git": {
    "deploymentEnabled": {
      "main": true,
      "arena/**": false,
      "feat/**": false,
      "fix/**": false,
      "chore/**": false,
      "docs/**": false,
      "test/**": false,
      "ci/**": false,
      "refactor/**": false,
      "hotfix/**": false,
      "release/**": false,
      "dependabot/**": false,
      "copilot/**": false,
      "claude/**": false,
      "codex/**": false
    }
  }
}
```

> **[تصحيح 2026-12-07 — مُثبَت عمليًا على الإنتاج]:**
> 1. الصيغة `{"main": true}` وحدها لم توقف بناء الفروع لأن Vercel يضبط الفروع غير المذكورة على `true` افتراضيًا.
> 2. الصيغة `{"**": false, "main": true}` التي دُمجت في `9dfa1f2f` (PR #125) **أوقفت نشر `main` نفسه بصمت** (`0` حالات Vercel)، رغم أن توثيق Vercel يقول إن قاعدة `true` تغلب عند التداخل.
> 3. لذلك استُبدلت بقواعد بادئات غير متداخلة (`arena/**`, `feat/**`, `fix/**`, `dependabot/**`, … → `false`) مع `"main": true` (بلا أي قاعدة تتقاطع مع `main`) + حارس `ignoreCommand` كخط دفاع ثانٍ لأي فرع غير مدرج.

معناه: **صفر بناء Vercel** لأي فرع آخر أو أي دفعة داخل PR؛ الإنتاج يُبنى مرة واحدة عند
الدمج إلى `main`. أثر مباشر: تُستعاد الحصة، ويتوقف «الفشل الأحمر» الذي لا علاقة له
بجودة الكود.

**ما تفقده:** روابط المعاينة (Preview URLs) لكل PR. مقابل ذلك: `npm run build` يعمل
كاملًا في CI على كل PR، و`e2e` يشغّل بناءً إنتاجيًا حقيقيًا — أي أن البناء مُتحقَّق منه
فعليًا بلا حاجة إلى Vercel.

> **حدّ موثّق (مهم):** سياسة `deploymentEnabled` تُقرأ من `main`. لذلك **الـ PR الحالي
> سيظل يُظهر فشل Vercel حتى بعد إضافة الملف** (الفحص أُعيد بعد الإصلاح: ما زال
> `build-rate-limit`). الإصلاح يصبح ساريًا من أول التزام على `main` بعد الدمج،
> وتتحقق فعاليته من اختفاء فحص Vercel من PR التالي.

**شرط رجوع المعاينات:** رفع الحد (Vercel Pro) أو تضييق التفعيل لمسارات محددة عند وجود
حاجة حقيقية لمراجعة بصرية.

---

## 3.2 الطبقة الثالثة (Cloud OS) — ما نُفِّذ وما رُفض

### نُفِّذ: **Sentinel** (الوكيل المراقب) — `.github/workflows/sentinel.yml`

| القرار | التفصيل |
|---|---|
| **بلا تكرار لمنطق التحقق** | يستدعي `tools/postDeployVerify.mjs` نفسه (مصدر العقد الواحد) — حارس اختبار يرفض أي نسخة مضمّنة من `REQUIRED_HEALTH_BITS`. |
| **جدولة** | `cron: '17 */6 * * *'` + `workflow_dispatch`. |
| **أقل صلاحية** | المستوى الأعلى `contents: read`؛ `issues: write` **فقط** لوظيفة `probe`. |
| **عند الفشل** | يفتح/يحدّث Issue موسوم `sentinel` (لا تكرار Issues — تعليق على المفتوح). |
| **Webhook اختياري** | `SENTINEL_WEBHOOK_URL` من أسرار GitHub؛ غير مهيأ ⇒ **no-op صادق** لا نجاح وهمي. |
| **حمولة خالية من الأسرار** | `tools/sentinelNotify.mjs` يرفض أي حمولة تطابق نمط سرّ (`sb_secret_`, JWT, `sk-`, `ghp_`, `v1:…`). |

**تحقق فعلي (لا موك):** شُغِّل `sentinelNotify.mjs` مقابل سيرفر HTTP محلي:
`no webhook → skipped` · `sb_secret_… → رُفض، exit 1` · `http-500 → HTTP 204` بحمولة نظيفة.

### مُراجَع ومرفوض (هذه الطبقة)

| البند | الحكم والسبب |
|---|---|
| **Dynamic Matrix (20 حاوية) / Artifacts كذاكرة** | لا عبء معالجة موزّعة في هذا المستودع؛ إضافته = تعقيد بلا مستهلك. |
| **SQLite داخل المستودع / Releases كمخزن كائنات** | **حرج:** مستودع **عام** ⇒ كل ملف `.sqlite` أو Release Asset **مقروء للعالم**. بيانات المستخدمين في Supabase (RLS)، ونسخها إلى Git العام = تسريب مباشر. **مرفوض أمنيًا.** |
| **GitHub Discussions كتعليقات (Giscus)** | يضيف سطح حقن محتوى عام بلا مصادقة إلى واجهة تحتوي جلسات ومفاتيح BYOK. `previewBundle` وCSP مصمّمان لمنع هذا تحديدًا. مرفوض. |
| **بيئات معاينة عبر Pages/Cloudflare** | التطبيق server-rendered (33 مسار API) — لا يمكن تصديره ثابتًا (انظر §3). ولا حاجة: البناء كامل في CI. |
| **`attest-build-provenance`** | لا نُصدر حزمًا أو صورًا؛ لا شيء نُوقّعه. يُضاف عند أول إصدار حقيقي (Release). |
| **Multi-cloud mirroring (GitLab/HF)** | يحتاج توكن خارجي؛ المستودع العام مستنسخ أصلًا من GitHub. مؤجَّل. |
| **بريد `ID+username@users.noreply.github.com`** | إعداد حسابي شخصي، لا ملف في المستودع. |

---

## 4. ما يبقى بيدك (لا يفعله أي ملف في المستودع)

هذه إعدادات **حساب/مستودع** تتطلب صلاحية المالك. فحص `gh api` أعاد `403 Resource not accessible` لواجهة الحماية (`/rulesets` فارغ، `/branches/main/protection` مرفوض) — أي أن توكن الجلسة لا يملك صلاحية قراءتها أو كتابتها:

1. **Ruleset على `main`** — اشتراط `verify (24)` + `verify (26)` + `e2e` + CodeQL قبل الدمج، ومنع الدفع المباشر.
2. **Secret Scanning + Push Protection** — مجاني لهذا المستودع العام.
3. **Dependabot alerts + security updates** — (ملف `dependabot.yml` موجود لكن التنبيهات تُفعَّل من الإعدادات).
4. **Codespaces Secrets** — إن أردت تشغيل `npm run dev` داخل الـ devcontainer بمفاتيح حقيقية.

`/api/health` يظل المرجع الصادق لما هو مهيَّأ فعلًا على Vercel.

---

## 5. البوابات بعد هذه الجولة

| البوابة | النتيجة |
|---|---|
| `npm run lint` | ✅ 0 أخطاء |
| `npx tsc --noEmit` | ✅ 0 أخطاء |
| `npm test` | ✅ **297/297** في 31 ملفًا (282 + 14 اختبارًا للـ Sentinel) |
| `npm run build` | ✅ Next 16.5 Turbopack |
| `npm audit --audit-level=high` | ✅ 0 ثغرات |
| `codeql.yml` | ✅ **نُفِّذ على PR #50 ونجح** — `analyze (javascript-typescript)` pass (1m2s) |
| Vercel | ⚠️ يفشل بـ `build-rate-limit` (حصة، ليس كودًا) — أُصلح جذريًا بـ `deploymentEnabled` |
| `sentinel.yml` | ▶️ أول تشغيل عند الجدولة التالية أو `workflow_dispatch` (لا يمكن تشغيله محليًا) |

**حدّ موثّق:** CodeQL لا يعمل محليًا في هذه البيئة (لا محرّك/شبكة)؛ التحقق الفعلي هو تشغيله في CI على هذا الـ PR.
