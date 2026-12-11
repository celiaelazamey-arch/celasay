# وثيقة المرحلة 5: الحوكمة التكيفية وربطها بمنهج الخوارزمي في الجبر والمقابلة

تُوثّق هذه المواصفة التنفيذ الفعلي **للمرحلة 5** في مستودع `celasay`، وتجمع بين الضمانات البرمجية المطبَّقة في الشجرة والأساس المنهجي المستمد من كتاب **«المختصر في حساب الجبر والمقابلة»** لمحمد بن موسى الخوارزمي.

---

## أولاً: الأساس المنهجي (من الخوارزمي إلى هندسة الوكلاء الحتمية)

قام منهج الخوارزمي في تأسيس علم الخوارزميات على ثلاث عمليات قانونية صارمة تمنع التقدير الانطباعي وتضمن قابلية الإثبات، وهي ذاتها العمليات التي تحكم دورة الوكيل في المرحلة 5:

1. **الردّ إلى الأصول القانونية (`Canonical Reduction` ⟵ `Capability Profiles`):**
   لم يعالج الخوارزمي كل معادلة بوصفها حالةً مفردة مرتبطة بأرقامها الخام، بل ردّ جميع المعادلات إلى **ستة أصول قياسية مجردة**. وبالمثل، يفصل `classifyTaskComplexity` منطق تصنيف المسألة عن أسماء النماذج التجارية المتغيرة، ويردّ كل طلب إلى ثلاثة أصول قدرة قانونية فقط (`tier-fast`، `tier-balanced`، `tier-deep`) معرَّفة في سجل خارجي مستقل (`config/capability-profiles.json`).
2. **الجبر (`Al-Jabr — Structural Restoration & Boundary Completion`):**
   «الجبر» في أصل اصطلاح الخوارزمي هو **إكمال الناقص واسترداد الحدّ السالب كي لا تختلّ المعادلة عند النقل**. وفي معمارية المرحلة 5 يتجسد الجبر في مستويين:
   - **جبر السياق عند التراجع الاحتياطي (`Context-Window Fallback Guard`):** قبل نقل الطلب من نموذج متعثر ذي سعة كبيرة (مثل `1,000,000` رمز) إلى مرشح بديل أصغر سعةً (مثل `128,000` رمز)، يفحص المحرك شرط السلامة `estimatedInputTokens <= Math.floor(maxContextTokens * 0.9)`؛ فإن اختلّ الشرط استُبعد المرشح تلقائياً بوسم `skipped_context_overflow` وانتقل إلى المرشح الكافي سعةً بدلاً من انهيار الطلب.
   - **جبر المرجعية السعرية (`Rate-Card Drift & Provenance Guard`):** إرفاق بصمة حتمية لبطاقة الأسعار (`rateCardSnapshotHash`) وفحص عمرها الزمني (`effectiveFrom` + `maxAgeDays`)، بحيث يُوسم أي تقادم بـ `"rateCardStatus": "stale"` ويُرفع إلى `residualRisks` فيتحول حكم الإثبات آلياً من `PASS` إلى `REVIEW`.
3. **المقابلة (`Al-Muqabala — Cancellation of Equals & Symbolic Matching`):**
   «المقابلة» هي إسقاط المقادير المتماثلة من الطرفين وموازنة الباقي حداً بحدّ. وفي المرحلة 5 تتوسع المقابلة في `src/lib/patchProposal.ts` من إسقاط الأسطر المتطابقة وفحص وجود الملفات (`missingLocalRefs`) إلى **المقابلة الرمزية (`Named Export Matching`)**: كل رمز يستورده ملفٌ معدَّل عبر `import { sym } from './local'` يُقابَل بمجموعة الرموز المصدَّرة فعلياً في الملف الهدف (`export function/const/class/type/interface` وإعادات التصدير المحلي)، ويُحجب زر `Apply` إن بقي رمز مستورد بلا مقابل مصدَّر (`missingNamedExports`).

---

## ثانياً: مصفوفة التنفيذ الفعلي في الشيفرة والاختبارات

| المحور الهندسي | الملفات المنفِّذة في الشجرة | الضمانة الحتمية | أمر التحقق |
|---|---|---|---|
| **1. سجل ملفات القدرات (`Capability Profiles Registry`)** | `config/capability-profiles.json`، `src/lib/models.ts`، `src/lib/agentEngine.ts` | فصل `classifyTaskComplexity` عن أسماء النماذج الثابتة؛ تمرير `capabilityProfileId` (`tier-fast` / `tier-balanced` / `tier-deep`) وتسجيل `profileId` بجانب `routedModelId` في `ExecutionProof`. | `npx vitest run tests/phase5Architecture.test.ts` |
| **2. حارس تقادم وبصمة بطاقة الأسعار (`Rate-Card Drift Guard`)** | `src/lib/models.ts` (`evaluateRateCardFreshness`)، `src/lib/executionProof.ts` | حساب `rateCardSnapshotHash` وفحص `maxAgeDays`؛ عند انتهاء الصلاحية يُسجَّل `rateCardStatus: 'stale'` مع إضافة `stale-rate-card` في `residualRisks` وتحويل الحكم إلى `REVIEW`. | `npx vitest run tests/phase5Architecture.test.ts` |
| **3. حارس نافذة السياق عند التراجع الاحتياطي (`Context-Window Guard`)** | `src/lib/models.ts` (`exceedsModelContextWindow`)، `src/lib/agentEngine.ts` (`callOnce`) | فحص `estimatedInputTokens > Math.floor(maxContextTokens * 0.9)` قبل استدعاء كل مرشح؛ استبعاد المرشح الضيق وتسجيل `skipped_context_overflow` في `ExecutionProof`. | `npx vitest run tests/phase5Architecture.test.ts` |
| **4. خطاف الحزمة السرية الخارجية (`External Holdout Hook`)** | `src/lib/goldenRunner.ts`، `tools/golden/run-public.mjs` | بقاء المستودع العام صادقاً بـ `not-configured-in-public-repo` افتراضياً، مع دعم تمرير مسار حزمة سرية معزولة (`GOLDEN_HOLDOUT_CASES_PATH`) وإصدار ملخص مجمع بلا تسريب لنصوص الحالات. | `npm run eval:golden` |
| **5. المقابلة الرمزية للمصادرات (`Named Export Matching`)** | `src/lib/patchProposal.ts`، `src/components/WorkspaceStudio.tsx` | كشف المسارات النسبية المفقودة والرموز المستوردة غير المصدَّرة (`missingNamedExports`) خطياً `O(n)` مع تجاهل التعليقات النصية وحجب التطبيق الصامت. | `npx vitest run tests/patchProposal.test.ts` |
