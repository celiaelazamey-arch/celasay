# المرحلة السابعة (`Phase 7`) — حلقة تعلّم محلية خوارزمية بلا API (`Local API-Free Verified Learning Loop`)

**الحالة:** منفَّذة ومختبرة وموصولة بالمسار المحلي الخالي من API (`runBuiltinAgent` / `src/lib/localLearningLoop.ts`) دون ترحيلات قواعد بيانات (`NO MIGRATION`) ودون ازدواج للأنظمة القائمة.  
**الوحدات المتكاملة:** `src/lib/localLearningLoop.ts` · `src/lib/learningCore.ts` · `src/lib/semanticMemory.ts` · `src/lib/repoRetrieval.ts` · `src/lib/patchProposal.ts` · `src/lib/piiGuard.ts` · `src/lib/agentEngine.ts`.

---

## ١. المسار الخوارزمي ذو الخطوات الست

يمر كل طلب محلي عبر ترتيب خوارزمي حتمي صارم بلا أي استدعاء شبكي خفي (`externalApiCalls: 0`):

1. **تصنيف المهمة محلياً (`classifyLocalTask`):** يصنّف الطلب حتمياً إلى إحدى الفئات الخمس: `calculation` (حساب)، `workspace-search` (بحث داخل المشروع)، `code-edit` (تعديل كود)، `question` (سؤال)، أو `other` (غير ذلك)، مع الاستعانة بنموذج تصنيف محلي صغير متخصص (`LocalSpecialistClassifier` ذي 128 بُعداً) عند الحاجة.
2. **استرجاع أمثلة ناجحة موثّقة (`VerifiedExemplarMemory`):** يسترجع أقرب الأمثلة الناجحة هجينيّاً (تشابه متجهي + جذور عربية/إنجليزية من `semanticMemory.ts`) مع حفظ **سبب نجاحها (`whySucceeded`)** و**مصدرها (`sourceRef`)**، مع رفض قاطع لحفظ أي أسرار أو بيانات شخصية (`piiGuard.ts`) أو تفكير مطوّل (`validateExperienceRecord`).
3. **تجربة أبسط أداة مناسبة أولاً (`Simplest-First Solver`):**
   - للحسابات: محلّل حسابي نازل عودياً (`safeEvaluateArithmetic`) يدعم الأرقام العربية-الهندية والغربية والأقواس دون `eval`.
   - للبحث داخل المشروع: ترتيب معجمي حتمي عبر `rankFiles` (`repoRetrieval.ts`).
   - عند غياب أداة أو مثال محلي موثّق: يُصرّح النظام بحدوده بوضوح (`status: 'local-limit-declared'`) بدلاً من التخمين أو الاتصال بأي خدمة خارجية خفية.
4. **التحقق وبوابة معاينة الرقع (`Verification & Patch Preview`):** يتحقق من صحة الناتج بقواعد قبول حتمية؛ وفي أي تعديل ملفات يُخرج `PendingWorkspacePatch` عبر بوابة الجبر (`patchProposal.ts`) بانتظار موافقة المستخدم الصريحة (`requiresUserApproval: true`) قبل المساس بأي ملف.
5. **تسجيل النتيجة المنقّحة ودالة المكافأة المقيدة (`Sanitized Outcome & Constrained Reward`):** يسجل فقط الفئة والأداة ونجاح الاختبارات وقبول المستخدم والزمن والموارد (`cpuSteps`, `memoryBytes`, `externalApiCalls: 0`) بلا محتوى حساس.
6. **التدريب الدوري على دفعات لا اللحظي (`Periodic Batch Training + Holdout Gate`):** تبقى أوزان المصنّف ثابتة أثناء التنفيذ (`weightsMutatedInline: false`)؛ وتُجمَّع الأمثلة المقبولة والمتحقق منها دورياً عبر `curatePeriodicTrainingBatch` ثم يُختبر المصنّف الجديد على حزمة `holdout` منفصلة تماماً عبر `trainAndEvaluateLocalSpecialistBatch` وبوابة `evaluatePromotion` قبل اعتماده.

---

## ٢. دالة المكافأة وشروط الأمان الإلزامية غير القابلة للمقايضة

يحسب `computeConstrainedLearningReward` المكافأة وفق الصيغة:

$$R = w_s(\text{نجاح متحقق}) + w_a(\text{قبول المستخدم}) - w_t(\text{الزمن المطبَّع}) - w_c(\text{الموارد المطبَّعة})$$

غير أن **الأمان (`securityPassed`) والخصوصية (`privacyPassed`) وانعدام الاتصال الخفي (`externalApiCalls === 0`) شروط إلزامية قاطعة قبل حساب النقاط**: أي إخلال بأحدها يُعيد فوراً `{ eligible: false, reward: null }` مهما بلغت سرعة الأداة أو انخفاض استهلاكها.

---

## ٣. حدود التميّز الصادقة في 2027

تتركز القوة القابلة للإثبات هنا في **العمل المحلي الكامل بلا API، وذاكرة المشروع القابلة للتدقيق، والتنفيذ القابل للمراجعة والتراجع قبل التطبيق، واختبارات الانحدار الصارمة، والقياس الصريح للموارد**—وهي مجالات تميّز محددة ومقيسة داخل مستودع المستخدم وسير عمله الخاص، دون ادعاء تفوق شمولي على النماذج السحابية العامة خارج هذه الحدود المثبتة.

---

## ٤. أوامر التحقق الآلي

```bash
npx vitest run tests/localLearningLoop.test.ts
npm test
```
