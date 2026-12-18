# فرز نتائج الأمان السبع — `desloppify` (2026-12-18)

> **نوع:** سجلّ فرز مؤرَّخ. **الحالة:** 6 مُغلقة بتعليل كتابي (1 إيجاب كاذب + 5 `wontfix`
> مبرَّر) و1 نتيجة حقيقية **مفتوحة** تنتظر إصلاحًا.
> **أمر إعادة القراءة:** `desloppify show security` — تُظهر الآن نتيجة واحدة مفتوحة فقط.
> الخط الأساس السابق في [`desloppify-baseline-2026-12-18.json`](desloppify-baseline-2026-12-18.json).

## الجدول الكامل — ادعاء ← دليل ← حكم ← تصرف

| # | الموقع | النتيجة | الحكم | الدليل من الشيفرة الفعلية | التصرف المسجَّل |
|---|---|---|---|---|---|
| 1 | `src/lib/piiGuard.ts:157` | hardcoded_secret — **high** | **إيجاب كاذب** | السطر: `const token = \`[${KIND_LABEL[kind]}_${vault.counts[kind]}]\`` داخل `tokenFor()` — يُنشئ رمز إخفاء مثل `[EMAIL_1]`، لا سرًّا. الوحدة نفسها هي وحدة حماية PII، وطابع الكاشف اسم المتغيّر `token` + قيمة نصية | `plan skip --false-positive` بإشهاد |
| 2 | `src/lib/templates/analyticsDashboard.ts:52` | innerHTML — medium | نمط حقيقي **غير قابل للاستغلال هنا** | `baseKpis` / `days` / `baseBars` ثابتة مُضمَّنة في الملف؛ لا يمرّ أي مدخل مستخدم إلى هذا الغارق. مسار المدخلات الوحيد (`prompt`) يُهرَّب ويُختبر في [`tests/previewTemplateXss.test.ts`](../../tests/previewTemplateXss.test.ts)، والمعاينة تعمل في iframe معزول أصل شفاف (`src/app/preview-tab/page.tsx` · `sandbox="allow-scripts"`) | `plan skip --permanent` |
| 3 | `src/lib/templates/analyticsDashboard.ts:60` | innerHTML — medium | كذلك | نفس الدليل: `barsChart` يُبنى من `days` و`baseBars` الثابتتين | `plan skip --permanent` |
| 4 | `src/lib/templates/cloudOrganizer.ts:61` | innerHTML — medium | كذلك | `DRIVE_ITEMS` / `EMAIL_ITEMS` مصفوفات ثابتة؛ المعامل الوحيد `isDrive: boolean` | `plan skip --permanent` |
| 5 | `src/lib/templates/landingPage.ts:39` | innerHTML — medium | كذلك | `plans` ثابتة؛ التغيّر الوحيد `annual` (منطق سعر) | `plan skip --permanent` |
| 6 | `src/lib/requireAuth.ts:187` | log_sensitive — medium | **مبرَّر — wontfix** | المُسجَّل: `sessionError?.message ?? 'no access token in session'` — نصّ رسالة خطأ مصادقة أو سطر ثابت؛ `access_token` لا يُسجَّل أبدًا، والتبرير موثَّق بالتعليق فوقه (تشخيص الفشل ≠ قفل المستخدم) | `plan skip --permanent` |
| 7 | `src/lib/llmTransport.ts:159` | json_parse_unguarded — low | **حقيقي — مفتوح** | `JSON.parse(bodyText)` على استجابة مزوّد خارجي بلا تغليف في الدالة نفسها؛ المُتصلان يلفّان الاستدعاء بـ `try/catch` (`src/lib/agentEngine.ts:882-884` و`1844-1862`) فالانفجار محتضَن، لكن رسالة الخطأ تبقى خامّة | **يبقى في الطابور** — إصلاح المرحلة 3: تغليف برسالة خطأ مكتوبة |

## الأثر على الدرجة بعد الفرز (مقابل خط الأساس)

| المؤشر | قبل | بعد |
|---|---|---|
| objective | 94.4 | **94.5** |
| open (in-scope) | 393 | **387** |
| Security lenient / strict | 99.0 / 99.0 | **99.9 / 99.2** |

الفجوة بين lenient وstrict هي الديون الخمسة المعلَّنة: `wontfix` تُحتسب في strict وحده —
تصميم مقاومة الغش يعمل كما أُعلن، والإغلاق لا يُخفى. الدرجة الصارمة الكلية (23.6) لم
تتغيّر بقصد لأن الأبعاد الذاتية (75% من الوزن) ما زالت بلا تقييم — المرحلة 2.

## حدّ معلن

- فرز بشرية على شيفرة فعلية مع اختبار قائم — لا يكتشف مشكلات جديدة ولا يفحص مسارات أخرى.
- أحكام «غير قابل للاستغلال» مشروطة بثلاثة افتراضات مذكورة في كل تعليل: ثبات البيانات،
  تغطية مسار المدخلات بـ`previewTemplateXss.test.ts`، وعزل iframe. **أيٌّ من هذه الثلاثة
  يتغيّر ⇒ يُعاد فتح البنود:** `desloppify plan unskip <id>`.
- `wontfix` لا تُحذف: تظهر في الفجوة lenient/strict إلى الأبد ما لم تُحلّ.
