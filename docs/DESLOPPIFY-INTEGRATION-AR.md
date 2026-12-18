# خطة اعتماد `desloppify` — فحص صحة الشيفرة ودورة إصلاح مستمرة

> **نوع المستند:** خطة اعتماد أداة خارجية (تفسير + how-to). **الحالة:** المراحل 0 و1
> منفَّذتان (2026-12-18)؛ المراحل 2–4 مُرتَّبة، والقرار 1.4 ينتظر المالك. **التاريخ:** 2026-12-18.
> **خط الأساس:** [`docs/evidence/desloppify-baseline-2026-12-18.json`](evidence/desloppify-baseline-2026-12-18.json)
> — كل رقم أدناه لقطة منه، لا وصف للشجرة اليوم.

## 1) ما الذي تُضيفه الأداة — وما لا تُضيفه

[`peteromallet/desloppify`](https://github.com/peteromallet/desloppify) حزام تشغيل (agent harness)
لتحسين جودة قاعدة الشيفرة: كاشفات ميكانيكية (dead code، تكرارات، تعقيد، فجوات تغطية، أمان)
تُدمج مع مراجعة ذاتية عبر LLM (تسمية، تجريد، حدود وحدات) في **درجة واحدة مقاومة للغش**، ثم
دورة تنفيذ مُثبَّت الحالة: `scan → review → triage → execute → rescan` في مجلد `.desloppify/`.
التقدير المزدوج (lenient مقابل strict) يكشف الديون المقبولة عبر `wontfix` — الرقم لا يرتفع إلا
بتحسين حقيقي.

**أين يقع بالنسبة لبوابات `celasay` الحالية — تكامل لا تنافس:**

| البوابة الحالية | تقيس | `desloppify` تقيس |
|---|---|---|
| `hikmah:audit` · `readiness:check` · `theories:check` · `compliance/` | صدق الادعاءات وربوطها بملف ودليل | — |
| — | — | صحة الشيفرة نفسها: تكرارات، دوال وحشية، تغطية، أمان، اقتران، بنية |

لا تُلغي أي بوابة قائمة ولا تُضَف إلى ادّعاءات README ما لم يُنفَّذ ويُوثَّق. **ما لا تقيسه
الأداة** (إعلانها في `docs/scoring.md`): اكتمال الميزات، الأداء، تجربة المستخدم.

## 2) القرار الترخيصي — OSNL-0.2

الترخيص: **Open Source Native License 0.2** — مجاني للاستخدام الداخلي على أي حال (أفراد وشركات،
§2(a))؛ الشحن ضمن منتج لطرف ثالث تجاري لغير شركات المصدر المفتوح (§2(c)).

**القرار المعتمد: استخدام كأداة تطوير وCI فقط** —

- ✅ تشغيلها على شجرتنا، محليًا وفي CI، مثبَّتة بإصدار.
- ❌ لا تُشحن مع منتج `celasay` ولا كخدمة لطرف ثالث (يُبقِ §2(c) خارج التطبيق).
- ❌ لا نسخ كودها إلى الشجرة، لا تعديلها داخل الشجرة، لا تحوّلها إلى تبعية npm أو runtime
  dependency لتطبيق Next.js — سكربتات `health:*` تُشغّلها عبر تغليف فقط.
- ✅ **التسجيل مُنفَّذ (2026-12-18):** المصدر الثاني عشر في
  [`EXTERNAL-SOURCE-REGISTER-AR.md`](EXTERNAL-SOURCE-REGISTER-AR.md) §9 و
  `docs/evidence/externalSourceRegister.json` بحقل `codeCopied: false`، مع صفّ في
  [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) — و`externalSourceGuard --check` = PASS.
- 📌 **تثبيت إصدار في CI:** `desloppify==1.0` صراحة — لا `--upgrade` غير مقيَّد.

## 3) خط الأساس المُقسَّم — 2026-12-18

**ادّعاء ← ملف ← أمر ← حدّ** (نمط `docs/compliance/README.md`):

| الادّعاء المقيَّس | الملف | أمر إعادة الإنتاج | الحدّ |
|---|---|---|---|
| objective 94.4 · strict 23.6 · verified 94.4 | [`evidence/desloppify-baseline-2026-12-18.json`](evidence/desloppify-baseline-2026-12-18.json) | `desloppify status --json` | TypeScript فقط · آخر فحص بـ `--profile ci` · الأبعاد الذاتية كلها 0.0 · العشرية في اللقطة مقرَّبة إلى 6 منازل (حارس PII في `tests/repoConsistency.test.ts` يرفض أي تتابع 16 خانة) |
| 393 issue مفتوحة · 408 ملف · 97K LOC · 72 دليلًا | نفس الملف | `desloppify status` | ضوضاء مكبوتة بحدّ 10/كاشف (`show <detector>` للأرقام الكاملة) |
| خط أساس CI على حالة نظيفة = 94.2 | **غير مُثبَت** — ملاحظة جلسة 2026-12-18 | إعادة: حذف `.desloppify/state-*.json` ثم `scan --profile ci` | يُثبَّت ملفًا من أول تشغيل CI ناجح (§4 مرحلة 4)؛ الرقم هنا مذكور لا مُستند |

**جدول الأبعاد الميكانيكية (من ملف الخط الأساس):**

| البُعد | الدرجة | الفحوصات |
|---|---|---|
| Code quality | 95.7 | 1,744 |
| Duplication | 95.1 | 965 |
| Test health | 94.5 | 2,839 |
| File health | 90.9 | 202 |
| Security | 99.0 | 435 |

**قراءة أمينة لـ strict = 23.6:** الدرجة = 25% ميكانيك + 75% ذاتي، وكل الأبعاد الذاتية = 0.0
لأن المراجعة لم تُجَرَّ بعد. الرقم الحالي **لا يصلح كهدف ولا كحكم** — النجمة الحالية هي
`objective`، ويجب أن يتغيّر `strict` جذريًا بعد `review --prepare` (قد يرتفع وقد ينخفض —
يُقبل كما هو؛ هذا جزء من مقاومة الغش).

**أهم النتائج الأولية (أوامر `desloppify show …`):**

- **7 نتائج أمان — فُرِزت السبع في 2026-12-18** (السجل الكامل بدليل الشيفرة:
  [`evidence/desloppify-security-triage-2026-12-18.md`](evidence/desloppify-security-triage-2026-12-18.md)):
  إيجاب كاذب واحد (`piiGuard.ts:157` — رمز إخفاء لا سر)، و5 `wontfix` مبرَّر
  (4 `innerHTML` ببيانات ثابتة داخل معاينة معزولة مغطّاة بـ`previewTemplateXss.test.ts`،
  وتسجيل `requireAuth.ts:187` لرسالة خطأ بلا رمز وصول)، و1 **حقيقي مفتوح**
  (`llmTransport.ts:159` — تغليف `JSON.parse`، محتضَن حاليًا بـtry/catch المُتصلين).
- **دوال وحشية (>150 LOC)** في `src/app/api/supabase/route.ts` (253 سطرًا) و`src/app/manus-tour/page.tsx`
  و`src/app/api/agent/route.ts` ومسارات أخرى.
- **ثقل هيكلي:** `src/lib` = 88 بندًا · `src/app` = 61 · `src/components` = 28.
- **أدوات Python (خط أساس منفصل لم يُتَّخذ بعد):** `npm run health:python`
  (= `desloppify --lang python scan --path tools --profile ci`)
  → 156 أمان · 141 رائحة · 68 اقتران على 85 ملفاً — تُقيَّم كمرحلة مستقلة.

## 4) خطة التنفيذ على مراحل

### المرحلة 0 — منفَّذة (هذه الجلسة)

- تثبيت معزول: `python3 -m venv .venv-desloppify && .venv-desloppify/bin/pip install "desloppify[full]==1.0"`.
- استبعادات مُسجَّلة: `.vendor` (لا عائد — نُقل المستودع المرجعي خارج الشجرة) و`.venv-desloppify`.
- خط الأساس + ملف evidence + هذه الوثيقة + قواعد `.gitignore` (مرفقة بهذه التغييرات).
- **مخرجات:** أربعة ملفات مُثبَتة، والحالة المحلية `.desloppify/` خارج Git.

### المرحلة 1 — تهيئة مؤسسة (يوم واحد) — **منفَّذة 2026-12-18** (بند 4 بانتظار المالك)

1. ✅ مراجعة نتائج الأمان السبع قبل أي تعديل — السجل الكامل بحكم لكل نتيجة:
   [`evidence/desloppify-security-triage-2026-12-18.md`](evidence/desloppify-security-triage-2026-12-18.md)
   (1 إيجاب كاذب + 5 `wontfix` مبرَّر + 1 حقيقي مفتوح ينتظر حلقة المرحلة 3).
2. ✅ تسجيل المصدر في سجلّ المصادر وتحديث [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md)
   (المصدر 12 · OSNL-0.2 · `codeCopied: false` · `reviewBy` 2027-01-18).
3. ✅ سكربتات `package.json`: `health:scan` (TypeScript للشجرة) · `health:python`
   (Python لـ`tools/`) · `health:status` — كلها عبر تغليف [`tools/desloppify.mjs`](../tools/desloppify.mjs)
   الذي يتحقق من البيئة المعزولة ويطبع خطوات التثبيت عند غيابها، بلا افتراض ضبط PATH.
4. قرار المالك (بانتظار): هدف الدرجة (`desloppify config set target_strict_score <n>` — الافتراضي 85).

### المرحلة 2 — القياس الذاتي (شرط لأي هدف `strict`)

`desloppify review --prepare` ثم مراجعة الأبعاد على دفعات (`review_batch_max_files: 80`)
وفق دورة العمل التي تحدّدها رسالة الفحص — ثم حفظ خط أساس حقيقي جديد في
`docs/evidence/` باسم مؤرَّخ. **لا يُعلَن رقم strict كهدف قبل هذه المرحلة.**

### المرحلة 3 — حلقة الإصلاح

- فرع مخصَّص: `desloppify/code-health` — لا صحة شفرة على `main` مباشرة.
- الدورة: `desloppify next` → إصلاح → أمر `resolve` كما تطبعه (مع الإشهاد المطلوب) →
  `desloppify plan commit-log record` عند كل دفعة منطقية → PR صغير قابل للمراجعة.
- أولوية: طابور التنفيذ كما يرتّبه `plan` — ومعه تثبيت `File health` (الأثقل) و`src/lib` أولًا.
- اختبارات حمراء = توقف فوري؛ لا `rescan` في منتصف الطابور (تُنجز الدفعة أولًا).

### المرحلة 4 — بوابة CI (فصل عن الوظائف stdlib-only)

Job منفصل في `.github/workflows/ci.yml` (لا يُلمس jobs الاثنا عشر القائم):

```yaml
# مخطط تنفيذ — أسماء actions تُثبَّت بـ SHA حسب عرف المستودع
- uses: actions/setup-python@<pinned>
  with: { python-version: "3.11" }
- run: pip install "desloppify[full]==1.0"
- run: desloppify --lang typescript scan --path . --profile ci --no-badge
- run: desloppify status --json > desloppify-status.json
# عتبة: objective ≥ خط أساس CI المثبَّت (يُسجَّل من أول تشغيل ناجح)، لا عتبة على strict قبل المرحلة 2
```

- الفحص مقيَّد بـ `--lang typescript` حتى لا يتحرّك الكشف التلقائي للغة مع تغيّر الشجرة.
- زمن الفحص المقاس محليًا: ~8–13 ثانية (`--profile ci`) — تكلفة job زائدة بسيطة.

### المرحلة 5 — اختياري

- شارة scorecard في README (قرار ملكية: تكشف مقياسًا عامًا لمشروع مغلق).
- فحص دوري لـ `tools/` بـ `--lang python` مع خط أساس خاص به.
- تحديث لقطة `strict`/`objective` في evidence كل N دمج رئيسي.

## 5) قواعد تشغيل إلزامية — من تجارب اليوم

1. **لا `--by-language` في هذه الشجرة.** جرَّبه: ألصق 15,067 بنداً من النسخة المرجعية داخل
   النتيجة (وقبل نقلها خارج الشجرة)، ثم انهار فحص `javascript` بخطأ تنزيل محلّل
   `tree-sitter` من إصدارات GitHub (شبكة خارجة عن نطاق الوصول هنا). الفحص الافتراضي بـ
   `--lang typescript` يعمل ونظيف.
2. **لا نسخ المستودع داخل الشجرة أبدًا** — المرجع يُقرأ من موقع خارجي (`/home/user/desloppify-ref`
   في هذه الجلسة) أو من GitHub مباشرة.
3. **`.desloppify/` و`.venv-desloppify/` في `.gitignore`** — حالة محلية (بلغت 38MB) تبنيها CI من
   الصفر؛ خلافًا لثقافة الأ artefacts المُثبَّتة، upstream ينص على عدم رفعها، ولا ادّعاء يحتاجها
   داخل الشجرة.
4. **لا تبعية npm ولا runtime** — الأداة خارج `dependencies` وخارج حزمة Next.js؛ سكربتات
   `health:*` تُشغّلها عبر `tools/desloppify.mjs` ولا تُضمَّن في البناء.
5. **لا `wontfix` جماعي** لرفع الرقم: الفرق بين strict وlenient مصمَّم لكشفه، ووثيق الصدق
   (`README.md` §Honesty) يُلزم بتعليل كل إغلاق.
6. **أي رقم يُذكر في README أو وثيقة** = ملف evidence + أمر إعادة إنتاج (قاعدة البوابة نفسها).

## 6) المخاطر والمعالجات

| الخطر | الأثر | المعالجة |
|---|---|---|
| ضوضاء النتائج (حدّ 10/كاشف) | إخفاء تفاصيل القائمة | `desloppify show <detector>` للأرقام الكاملة |
| تكرار القياس مع `hikmah`/`readiness` | إرباك المسؤوليات | تكامل معلن في §1: صدق ادعاء ↔ صحة شيفرة |
| تغيّر الأرقام بين الإصدارات أو بروفيلات الفحص | انحراف العتبة | قفل إصدار + خط أساس مؤرَّخ + عتبة CI تُقاس بـ profile نفسه |
| شبكة CI (pypi + إصدارات GitHub) | فشل job | إن تعذّر التنزيل: cache للحزم أو تثبيتها في صورة CI |
| تحويل الدرجة إلى vanity metric | إخفاء دين حقيقي | strict هو النجمة + الفرق lenient يُعرض في التقارير |
| مراجعة ذاتية سلبية بلا منهج | رقم ذاتي منخفض بلا فائدة | اتباع دورة `review --prepare` المُعلَنة، لا تقدير شخصي |

## 7) معايير القبول

- [ ] نتائج الأمان السبع مُراجَعة: إصلاح أو `false_positive` معلَّل — الملفات في PR واحد.
- [x] المصدر مسجَّل في `externalSourceRegister.json` (المصدر 12)، و`python3 tools/externalSourceGuard.py --check` يمرّ (2026-12-18).
- [ ] خط أساس بعد `review --prepare` محفوظ في `docs/evidence/` بأمر إعادة إنتاج.
- [ ] فرع `desloppify/code-health` أُصدر منه PR واحد على الأقل بسجلّ `plan commit-log`.
- [ ] بوابة CI قائمة على عتبة موثَّقة، ولا تمسّ الوظائف stdlib-only.
- [ ] `git status` نظيف: لا `.desloppify/` ولا `.venv-desloppify/` ولا نسخ مرجعية.

## حدّ معلن

الأرقام كلها لقطات 2026-12-18 من ملف خط الأساس — تُقرأ كقياس لنفس الشجرة وقتها، لا كوصفة
أبدية ولا كمقارنة مع مشاريع أخرى (إعلان `docs/scoring.md`: الدرجات بين المشاريع غير قابلة
للمقارنة). الفحص نصّي ثابت لا يكتشف كل المشكلات، والمراجعة الذاتية تقدير — القرار النهائي
للمالك.
