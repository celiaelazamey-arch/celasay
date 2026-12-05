# تقرير التحقق من النشر — 5 ديسمبر 2026

## القرار

**CONDITIONAL GO**

- **LIVE · CI GREEN**
- **DEPLOYMENT VERIFICATION PENDING**

الموقع يستجيب، وفحص الصحة سليم، وCI على `main` ناجح. لكن لا يوجد دليل متاح
يثبت أن نشر Production الحالي يطابق الالتزام `43165e0`، كما أن تحديد المعدل
Mوزّع غير مُعدّ في البيئة المنشورة.

هذا التقرير **للقراءة والتوثيق فقط**. لم يُجرِ أي نشر أو إعادة نشر، ولم يغيّر
إعدادات الإنتاج أو الأسرار أو الصلاحيات.

## الأدلة المجمّعة

| البند | الحالة | الدليل |
|---|---|---|
| واجهة Production | تم التحقق | استجابة `https://celasay.vercel.app/` تعرض عنوان `celasay.pro · Arena Agent Mode` وصفحة تسجيل الدخول. |
| فحص الصحة | تم التحقق | `/api/health` أعاد `ok: true` و`status: "healthy"`. |
| جاهزية المصادقة والمزامنة | تم التحقق | `authConfigured: true` و`supabaseSyncConfigured: true`. |
| مزوّدو LLM المباشرون | تم التحقق | ظهرت `openai` و`gemini` و`openrouter` في `liveLlmProviders`. |
| CI على `main` | تم التحقق | التشغيل `47493640831` للالتزام `43165e06f646518e84096f0802c36925d5cdab0c` اكتمل بنجاح. |
| مطابقة نشر Production للالتزام | **معلّقة** | لم تتوفر بيانات Production Deployment أو Git SHA من Vercel عبر التكامل المتاح. |
| تحديد المعدل الموزّع | **فجوة مفتوحة** | فحص الصحة المنشور أعاد `distributedRateLimit: false`. |
| تكاملات الخادم الاختيارية | **غير مُعدّة** | `vercelApiConfigured: false` و`googleDriveConnectorConfigured: false`. |

## 1. استجابة Production وفحص الصحة

فُحصت العناوين التالية دون مصادقة:

- `https://celasay.vercel.app/` — ظهرت واجهة تسجيل الدخول؛ لا يثبت ذلك وحده
  إصدار النشر.
- `https://celasay.vercel.app/api/health` — أعاد JSON بالحقول التالية:

```json
{
  "ok": true,
  "status": "healthy",
  "timestamp": "2026-12-05T08:46:17.607Z",
  "checks": {
    "authConfigured": true,
    "supabaseSyncConfigured": true,
    "distributedRateLimit": false,
    "vercelApiConfigured": false,
    "googleDriveConnectorConfigured": false,
    "liveLlmProviders": ["openai", "gemini", "openrouter"]
  }
}
```

`timestamp` هو وقت الاستجابة المسجلة في الفحص، وليس وقت بناء النشر. نقطة
الصحة لا تكشف Git SHA أو معرّف Vercel Deployment؛ لذلك لا يمكن استخراج مطابقة
الإصدار منها.

## 2. CI على الفرع والالتزام المستهدفين

المصدر: [GitHub Actions — Run 47493640831](https://github.com/celiaelazamey-arch/celasay/actions/runs/47493640831)

- الفرع: `main`
- الالتزام:
  [`43165e06f646518e84096f0802c36925d5cdab0c`](https://github.com/celiaelazamey-arch/celasay/commit/43165e06f646518e84096f0802c36925d5cdab0c)
- العنوان: `chore: refresh release readiness metadata (#24)`
- البدء: `2026-12-05T07:21:35Z`
- الاكتمال: `2026-12-05T07:22:46Z`
- النتيجة: `success`

الوظائف الثلاث الظاهرة في GitHub API ناجحة:

1. `verify (24)` — بما فيها audit وESLint وTypeScript والاختبارات وبناء
   Production.
2. `verify (26)` — التحقق نفسه على Node 26.
3. `e2e` — خطوة Playwright E2E ناجحة.

**حدود هذا الدليل:** نجاح CI يثبت قابلية الالتزام للفحص والبناء والاختبار، لكنه
لا يثبت أن Vercel نشر ذلك الالتزام أو أن النطاق الإنتاجي يشير إليه.

## 3. لماذا بقيت مطابقة النشر معلّقة؟

عند فحص Vercel للقراءة فقط:

- `list_projects` أعاد قائمة فارغة للنطاق الشخصي والفريق الافتراضي المتاحين.
- `list_deployments` أعاد قائمة فارغة للنطاقين نفسيهما.
- طلبات تفاصيل الفريق المتاحة رُفضت بسبب صلاحية/نطاق التوكن.

هذه النتيجة تعني **عدم القدرة على إثبات النشر من هذا التكامل**، ولا تعني أن
المشروع أو النشر غير موجودين. لذلك لم تُسجّل مطابقة الالتزام كمكتملة، ولم
تُطلب صلاحيات جديدة أو تُستخدم التفافيات على القيود.

لإغلاق هذا البند يلزم دليل من Vercel Dashboard أو تكامل مصرّح به للقراءة يبيّن
آخر **Production Deployment** وحقوله: `state=READY`، والمعرّف/الرابط، ووقت
الإنشاء، وGit SHA الكامل المرتبط به. تُقبل المطابقة فقط إذا كان SHA هو
`43165e06f646518e84096f0802c36925d5cdab0c`.

## 4. الفجوات التشغيلية

### P1 — إثبات نسخة Production

**الحالة:** مفتوح.

مطلوب الحصول على دليل القراءة الموضح أعلاه. لا يغيّر هذا التقرير أي نشر ولا
يفترض أن نجاح CI دليل على النشر.

### P1 — تحديد المعدل عبر المثيلات

**الحالة:** مفتوح؛ `distributedRateLimit: false` في الاستجابة المنشورة.

التنفيذ الحالي في `src/lib/rateLimit.ts` يستخدم Upstash عند تهيئته، ويعود إلى
حارس ذاكرة محلي/احتياطي عند غيابه أو تعذره. توجد اختبارات للأفرع المحلية
وUpstash والمهلة والرفض دون fail-open في `tests/rateLimit.test.ts`، ونجحت ضمن
CI. لكنها لا تثبت وجود حصص مشتركة بين مثيلات Serverless في Production ما دامت
التهيئة الموزّعة مغلقة.

الإغلاق يتطلب، في تغيير مصرّح به ومنفصل:

1. تهيئة Upstash/Redis في بيئة Production.
2. إعادة فحص `/api/health` حتى يصبح `distributedRateLimit: true`.
3. إثبات سلوكي بأن طلبات متوازية على أكثر من مثيل تتقاسم الحصة نفسها، مع بقاء
   الرفض دون fail-open.

### P2 — Vercel API وGoogle Drive

**الحالة:** غير مُعدّين؛ الأثر الوظيفي يحتاج تصنيفًا من مالك المنتج.

- `vercelApiConfigured: false` يخص استخدام `VERCEL_TOKEN` من مسارات الخادم؛ لا
  يثبت وحده أن نشر Git Integration معطل.
- `googleDriveConnectorConfigured: false` يعني أن تكامل Google Drive الخادمي
  غير جاهز حتى تُضبط بياناته.
- لا تُضاف أسرار أو صلاحيات ضمن هذا التحقق؛ يُحدَّد أولًا هل التكاملان مطلوبان
  للإصدار الحالي أم مؤجلان.

## معايير إغلاق التحقق

- [ ] توثيق Production Deployment ID/URL وحالته `READY`.
- [ ] مطابقة Git SHA المنشور مع `43165e06f646518e84096f0802c36925d5cdab0c`.
- [ ] بقاء `/api/health` سليمًا بعد المطابقة.
- [ ] إغلاق فجوة تحديد المعدل الموزّع أو تسجيل قبول صريح ومحدود لها.
- [ ] تصنيف Vercel API وGoogle Drive كمتطلب حالي أو فجوة لاحقة مستقلة.

إلى أن تتحقق البنود أعلاه، يبقى التصنيف **CONDITIONAL GO** ولا يُعلن اكتمال
`Production Verification` بنسبة 100%.