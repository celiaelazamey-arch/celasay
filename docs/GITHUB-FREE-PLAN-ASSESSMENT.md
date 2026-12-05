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
  "git": {
    "deploymentEnabled": { "main": true }
  }
}
```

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
| `npm test` | ✅ **282/282** في 30 ملفًا (275 + 7 حرّاس جدد) |
| `npm run build` | ✅ Next 16.5 Turbopack |
| `npm audit --audit-level=high` | ✅ 0 ثغرات |
| `codeql.yml` | ✅ **نُفِّذ على PR #50 ونجح** — `analyze (javascript-typescript)` pass (1m2s) |
| Vercel | ⚠️ يفشل بـ `build-rate-limit` (حصة، ليس كودًا) — أُصلح جذريًا بـ `deploymentEnabled` |

**حدّ موثّق:** CodeQL لا يعمل محليًا في هذه البيئة (لا محرّك/شبكة)؛ التحقق الفعلي هو تشغيله في CI على هذا الـ PR.
