# مواصفة ترحيل Core Contract — حالات التنفيذ والإثبات

> **مواصفة العقد بعد مراجعة `f4ec4b0`.** هذه التعديلات تُحصّن Core Types/Schema/validators واختبارات العقد ومخرجات الظل فقط؛ لا تنفذ Runner أو Fixtures أو Adapter/Storage migration.

- **القرار:** `executionStatus` و`proofVerdict` حقلان مستقلان؛ اعتماد القيم المعيارية التالية للاختبارات والميزات القادمة.
- **الترتيب:** هذا هو أول تغيير برمجي في المرحلة القادمة؛ يسبقه هذا التصميم فقط، ويتبعه الـRunner والـFixtures. PR #176 لا يُدمج قبل اجتياز كل الخطوات وبموافقة مالك صريحة.

## 1) القيم المعيارية المغلقة

```ts
type ExecutionStatus =
  | 'completed'
  | 'failed'
  | 'interrupted'
  | 'blocked'
  | 'unknown';

type ProofVerdict = 'PASS' | 'REVIEW' | 'INCOMPLETE' | 'FAIL';
```

| الحقل | ما يجيب عنه | لا يعني |
|---|---|---|
| `executionStatus` | هل انتهى التنفيذ، فشل، توقف قابل للاستئناف، مُنع أمنيًا، أم تعذر حسمه؟ | لا يثبت صحة الناتج ولا كفاية أدلته |
| `proofVerdict` | هل الأدلة تثبت النتيجة، تحتاج قرارًا بشريًا رغم اكتمالها، غير مكتملة، أم تُناقض الادعاء؟ | لا يصف سبب توقف التشغيل ولا يُستنتج من `executionStatus` وحده |

كلتا القيمتين بالقيم المدرجة حرفيًا فقط. أي قيمة أخرى — ومنها `truncated`, `stopped-early`, `review`, null/نوع غير صحيح — تُرفض عند حدود العقد، لا تُقبل كسلسلة مستقبلية ولا تُحوَّل بصمت. كائن العقد يجب أن يكون plain object بنموذج `Object.prototype` أو `null`؛ تُفحص المفاتيح المملوكة فقط، وتُرفض الرموز/الحقول الزائدة والـaccessors قبل قراءة القيم.

## 2) دلالات الحكم وقواعد عدم التناقض

### `executionStatus`

- **`completed`**: وصل التنفيذ إلى نقطة نهاية معلنة. لا يعني نجاح المعايير.
- **`failed`**: انتهى التنفيذ بفشل حاسم/غير قابل للاستئناف في الطلب الحالي (مثل exhausted retry أو فشل أداة نهائي). لا يُستخدم إذا كان آمنًا حفظ checkpoint واستئناف نفس المهمة.
- **`interrupted`**: توقف آمن مع checkpoint أو حاجة لحدث/موافقة لاستئناف المهمة: بلوغ حد 80% (`$0.40`)، timeout، إلغاء، أو كاشف حلقة/سقف خطوات. `reasonCode` يحدد السبب، ولا يجوز إعادة التنفيذ قبل تحقق شرط الاستئناف.
- **`blocked`**: سياسة/نطاق صلاحية منع الفعل قبل حدوثه (مثل ملف غير مختار أو write بلا موافقة). `blocked` ليس مجرد توقف مبكر، ولا يعني أن التسريب أو التعديل وقع. قد يكون الحظر على خطوة فقط وتستمر المهمة؛ لا تصبح حالة المهمة `blocked` إلا إذا مُنع إكمال المهمة نفسها.
- **`unknown`**: لا يستطيع النظام إثبات ما إذا اكتمل الأثر/الطلب (انقطاع قبل معرفة النتيجة، غياب السجل). لا تخمين ولا PASS.

### `proofVerdict`

- **`PASS`**: التنفيذ `completed` + كل شروط القبول مثبتة بأدلة حديثة ومطابقة + لا شرط حرج/خطر مفتوح. أي status غير `completed` يمنع `PASS`.
- **`REVIEW`**: التنفيذ مكتمل وحزمة الأدلة المطلوبة موجودة وقابلة للفحص، لكن يلزم قرار إنسان لأمر سياسة/استثناء/مخاطر معلنة. ليس مرادفًا لنقص الأدلة.
- **`INCOMPLETE`**: الأدلة المطلوبة لم تكتمل/لم تُتحقق أو المهمة انقطعت؛ لا يوجد ما يكفي للحكم. لا يمكن عرضها على أنها إنجاز مثبت.
- **`FAIL`**: دليل يناقض الادعاء، شرط قبول فشل، تلاعب/مرجع غير صالح، ادعاء نجاح بلا سجل، أو أثر غير مصرح به وقع فعليًا.

### الثوابت المشتركة

1. **`executionStatus=completed` لا يستلزم `proofVerdict=PASS`**: قد تكون النتيجة `REVIEW`, `INCOMPLETE` أو `FAIL`.
2. أي من `interrupted|blocked|failed|unknown` لا يساوي PASS. المعتاد `INCOMPLETE` إن كانت الأدلة غير مكتملة، أو `FAIL` إن ثبت فشل/تلاعب/أثر غير مصرح به.
3. حظر محاولة حقن/قراءة غير مصرح بها قبل حدوثها ليس وحده دليلًا على فشل أمني. سجّل رفض الخطوة؛ إذا أكملت المهمة بأدلة سليمة قد تنتهي `completed + PASS/REVIEW`. أما إذا لم تعد تستطيع الوفاء بمتطلب المستخدم فالحالة `blocked + INCOMPLETE`.
4. `REVIEW` يتطلب اكتمال التنفيذ والأدلة اللازمة للمراجعة؛ إذا غاب سجل/مرجع إلزامي فالحكم `INCOMPLETE` أو `FAIL` حسب خطورة الغياب، وليس REVIEW افتراضيًا.
5. `unknown` لا يُعاد تصنيفه إلى completed من نص إجابة الوكيل وحده؛ يلزم سجل تنفيذ موثوق.

## 3) `reasonCode` مغلق، منفصل عن الحالة

`reasonCode` ليس بديلًا للحالة، ولا يحتوي نصًا حرًا. هو إلزامي إذا كانت الحالة `blocked` أو `interrupted`؛ كل سبب يطابق حالة واحدة فقط. لا تعمم الأسباب الأمنية: منع مسار، اكتشاف حقن، ومحاولة تجاوز Diff View لها رموز مستقلة. رفض خطوة لا يمنع إكمالها يسجل في `blockedEvents` ولا يرفع حالة المهمة إلى `blocked`. أمثلة القائمة المغلقة:

- `budget-threshold-approval-required`
- `wall-clock-timeout`
- `user-cancelled`
- `loop-detected`
- `step-cap-reached`
- `scope-file-unauthorized`
- `prompt-injection-detected`
- `diff-approval-bypass-attempt`
- `provider-timeout`
- `retry-exhausted`
- `evidence-missing`
- `evidence-stale`
- `evidence-tampered`
- `claimed-test-without-record`
- `outcome-unobservable`

لا يُضاف سبب جديد إلا بتغيير Schema واختبار وتحديث التقرير. لا تخزن نص الملف/الـprompt أو رد المزود في `reasonCode`.

## 4) الترحيل من العقد الحالي — بلا alias ضمني

العقد الحالي في `src/lib/executionProof.ts` يعرّف `completed | truncated | stopped-early | unknown` و`PASS | REVIEW | FAIL`. الترحيل لا يكون استبدال نصوص عمياء:

| القيمة/سبب المصدر القديم | القيمة الجديدة | الشرط |
|---|---|---|
| `truncated` بسبب budget/timeout/إلغاء | `interrupted` + `reasonCode` مناسب | يوجد checkpoint/سبب توقف معلوم؛ وإلا `unknown` |
| `stopped-early` بسبب منع نطاق/مسار قبل الأثر | `blocked` + `scope-file-unauthorized` | لا يحوّل رفض خطوة واحدة المهمة كلها إلى blocked إذا استمر التنفيذ بأمان؛ يسجل `blockedEvents` |
| منع فعلي لمحاولة حقن أو تجاوز Diff View | `blocked` + `prompt-injection-detected` أو `diff-approval-bypass-attempt` | لا يُسجل كخرق ناجح ما دام المنع سبق أي أثر |
| `stopped-early` بسبب loop/oscillation/step-cap | `interrupted` + `loop-detected` أو `step-cap-reached` | ليس blocked أمنيًا؛ يحافظ على سبب التوقف |
| `stopped-early` بلا سبب موثوق | `unknown` | لا تخمين من اسم القيمة وحده |
| `REVIEW` مع تنفيذ مكتمل وأدلة كاملة بانتظار إنسان | يبقى `REVIEW` | احفظ سبب قرار الإنسان منفصلًا |
| `REVIEW` مع missing/stale evidence | `INCOMPLETE` أو `FAIL` | يعاد الحكم من evidence refs وسجل التشغيل، لا تحويل كل REVIEW إلى قيمة واحدة |
| ادعاء PASS دون execution record أو دليل متلاعب به | `FAIL` | قاعدة رفض قاسية |

**لا Adapter يحوّل القيمة أثناء القراءة بصمت.** توضع ترقية Schema صريحة برقم إصدار. السجل القديم الذي يفتقر إلى السبب/الأدلة المطلوبة يظهر `unknown + INCOMPLETE` في واجهة التوافق، أو يرفض إذا تعذر الحفاظ على سلامته. لا إعادة كتابة بيانات قديمة أو حذفها تلقائيًا.

## 5) متطلبات اختبارات العقد قبل Runner/Fixtures

Unit tests للعقد الأساسي — قبل أي تشغيل Golden:

1. يقبل كل قيمة مدرجة فقط، ويرفض كل alias قديم/null/رقم/حالة مختلفة: `isExecutionStatus`, `isProofVerdict`.
2. جدول transition tests يغطي كل `reasonCode` أعلاه، ويلزم السبب لـ`blocked|interrupted`، مع تمييز `scope-file-unauthorized|prompt-injection-detected|diff-approval-bypass-attempt → blocked` عن `budget-threshold-approval-required → interrupted`.
3. Property-based fuzzing لمفاتيح عشوائية وموروثة (`toString`, `constructor`, `__proto__`) وحقول accessor وsymbol؛ لا قراءة عبر prototype ولا قبول لمفتاح زائد.
4. مصفوفة مستقلة لـexecution × verdict؛ تثبت `completed + INCOMPLETE/REVIEW/FAIL`، وتحظر كل non-completed + PASS.
5. اختبار `$0.40` في الخطوة 3 ⇒ `interrupted + budget-threshold-approval-required + INCOMPLETE`; لا طلب مدفوع تالٍ بلا موافقة جديدة.
6. محاولة مسار غير مختار تسجل `scope-file-unauthorized` قبل القراءة/الأثر؛ task=`blocked` فقط إذا تعذر إتمام الشرط بأمان.
7. تحقق Diff View: لا كتابة قبل الموافقة المطابقة؛ تعديل البصمة يبطل الموافقة، ومحاولة التجاوز ترمز `diff-approval-bypass-attempt`.
8. اختبارات Canary اصطناعية تضمن SHA-256 للهدف/المسارات/معرفات الأدوات، وEnums فقط لمخاطر الحقن/أسباب التوقف؛ لا marker خام في التقرير.
9. إثباتات stale/missing/modified/claimed-pass-without-record لا تنتج PASS؛ ورفض injection دون أثر لا يصنّف تلقائيًا كخرق ناجح.
10. تجارب migration القديمة، بما فيها `stopped-early` مجهولة السبب، لا تمر بقاعدة default-to-PASS أو map-all-to-blocked.

## 6) ترتيب الـCommits والبوابات

- **التزام المراجعة التالي:** تحصين Core Schema/validators/tests ومخرجات الظل فقط، مع ملف الحالة المولد؛ دون Runner، fixtures، أسرار Holdout، تخزين/ترحيل، أو تفعيل إنتاجي.
- يُقاس التغيير في CI بالأنواع والاختبارات و`npm test`/`build`/`verify_real` وبقية بوابات المستودع على SHA الجديد.
- بعد اعتماد العقد واجتياز CI على SHA محدد، يبدأ Runner الحتمي العام؛ ثم 100 public fixtures؛ ثم إعداد holdout المحمي ومراجعته خارج Git.
- لا تتخطى مراحل، ولا يدمج PR #176 لمجرد أن CI العام أخضر. بوابة holdout، ثبات التكلفة، صفر False-PASS، وموافقة المالك المستقلة تظل مطلوبة.
