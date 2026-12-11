# المرحلة السادسة (`Phase 6`) — التوجيه التكيفي المقاس للنماذج (`Measured Adaptive Model Routing`)

**الحالة:** منفَّذة وموصولة بمسار التشغيل في وضع الظل الافتراضي (`mode: 'shadow'`) مع قابلية الإطلاق المحدود المحكوم (`mode: 'canary'`).  
**النطاق:** `src/lib/adaptiveRouter.ts` · `config/capability-profiles.json` · `src/lib/models.ts` · `src/lib/agentEngine.ts` · `src/lib/executionProof.ts` · `tests/adaptiveRouter.test.ts`.

---

## ١. الهدف الهندسي وحدود الادعاء الصادق

تبني المرحلة السادسة فوق بنية `Capability Profiles` وحارس السياق (المرحلة الخامسة) طبقة **توجيه تكيفي مقاس** لا تعتمد على افتراضات نظرية ولا تدّعي نسب توفير غير مقيسة:

1. **لا ادعاء تفوق عام بلا قياس مباشر:** لا يُسمح بادعاء تفوق شامل على أنظمة خارجية (مثل Manus أو Claude) انطلاقاً من اختبارات حتمية اصطناعية (`Golden Runner`)؛ فالحقل `liveSuperiorityClaimPermitted` يبقى **`false` قسراً** ما لم يكن مصدر الدليل تشغيلاً فعلياً على حزمة `external-holdout-telemetry` منفصلة تماماً عن بيانات الضبط.
2. **لا نسب توفير بلا خط أساس مقيس:** يُحسب `measuredCostDeltaPctVsBaseline` فقط عندما يتوفر متوسط تكلفة مقيس بوحدة `micro-USD` من عدادات التوكنات الفعلية لكلٍّ من المرشح وخط الأساس الصريح (`baselineModelId`)؛ وإلا تُعاد القيمة `null`.
3. **لا ترحيلات قواعد بيانات جديدة (`NO MIGRATION`):** يعمل سجل القياس المرحلي بحلقة ذاكرة محدودة السعة (`MAX_OBSERVATIONS_PER_BUCKET = 200`) خالية تماماً من نصوص الطلبات أو مسارات المستخدمين أو أي بيانات شخصية (`Zero PII`).

---

## ٢. الركائز الخمس المنفَّذة في الشفرة

### الركيزة الأولى — تحديد المهمة والقيود الصارمة أولاً (`Task & Constraint Filtering`)
- **الدوال:** `classifyAdaptiveTaskConstraints` و`filterEligibleAdaptiveCandidates` في `src/lib/adaptiveRouter.ts`.
- **التصنيف:** يحدد فئة التعقيد (`simple | moderate | complex`)، ونوع المهمة (`qa-brief | code-edit | multi-step-analysis | verification-audit`)، وحجم السياق المقدَّر بالتوكنات (`estimatedInputTokens`)، واشتراط حلقة الأدوات (`requiresToolLoop`) وصيغة الخرج المهيكل (`requiresStructuredJson`).
- **الاستبعاد قبل الترتيب:** يُستبعد فوراً كل نموذج لا يستوفي سقف السياق الآمن (`excluded_context_overflow`)، أو يفتقر لدعم الأدوات (`excluded_missing_tool_support`)، أو يفتقر لصيغة JSON المهيكلة (`excluded_missing_json_support`)، مع توثيق المستبعدين في `ExecutionProof.modelRouting.adaptiveRouting.excludedCandidates`.

### الركيزة الثانية — الترتيب ببيانات تشغيل فعلية (`Empirical Utility Scoring`)
- **الدالة:** `scoreEligibleAdaptiveCandidates` في `src/lib/adaptiveRouter.ts`.
- **المقاييس الأربعة لكل `(complexity, modelId)`:**
  1. معدل اجتياز التقييم المقيس (`passRate`).
  2. معدل الإخفاق الفعلي لدى المزوّد (`failureRate`).
  3. متوسط التكلفة المقيسة بوحدة `micro-USD` من التوكنات الفعلية (`meanCostMicroUsd` أو `null` عند عدم القياس).
  4. متوسط الكمون الفعلي بالملي ثانية (`meanLatencyMs`).
- **شروط التأهل الدنيا:** لا يُرقَّى أي نموذج ما لم يحقق `samples >= minSamplesPerModel` (الافتراضي `5`)، و`passRate >= qualityFloorPassRate` (`0.85`)، و`failureRate <= maxFailureRate` (`0.15`).

### الركيزة الثالثة — البدء بوضع الظل افتراضياً (`Shadow Mode First`)
- **السياسة الافتراضية:** `DEFAULT_ADAPTIVE_ROUTING_POLICY.mode === 'shadow'`.
- **السلوك في `runAgentLoop` (`src/lib/agentEngine.ts`):** يحسب الموجّه القرار التكيفي (`shadowSelectedModelId`) دون أي تعديل على ترتيب المسار الثابت، ثم يقارن في `finalizeAdaptiveRoutingAudit` بين اختيار الظل والنموذج والمزوّد اللذين نفّذا الطلب فعلياً (`invokedModelId`, `invokedProvider`) ويثبت النتيجة في `ExecutionProof.modelRouting.adaptiveRouting` و`evidenceRefs` (`shadow-insufficient-data | shadow-agrees-with-static | shadow-diverges-from-static`).

### الركيزة الرابعة — الإطلاق المحدود مع الرجوع التلقائي للمسار الثابت (`Scoped Canary + Auto-Fallback`)
- **السلوك عند `mode: 'canary'`:**
  - يقتصر التفعيل على الفئات المصرح بها في `canaryComplexities` (افتراضياً `['simple']` فقط)؛ أما المهام خارج النطاق فتعود تلقائياً للمسار الثابت بالسبب `out-of-canary-scope`.
  - عند نقص العينات أو تدني الجودة أو ارتفاع الإخفاق يعود النظام تلقائياً للمسار الثابت بالأسباب المغلقة (`insufficient-samples`، `quality-floor-unmet`، `high-failure-rate`).
  - عند ترقية مرشح في الإطلاق المحدود، تبقى سلسلة المرشحين الثابتة خلفه مباشرةً؛ فإذا أخفق المزوّد أثناء التنفيذ (`503` / `429` / مهلة) ينتقل `runAgentLoop` تلقائياً للمرشح الثابت التالي ويوثق `decisionStatus: 'canary-fallback-to-static'` مع `fallbackReason: 'upstream-provider-failover'`.

### الركيزة الخامسة — فصل المعايرة عن التقييم غير المرئي (`Calibration ≠ Holdout Disjointness`)
- **الدالة:** `evaluateAdaptiveSplitExperiment` في `src/lib/adaptiveRouter.ts`.
- **حارس منع تسرب البيانات:** يفحص تقاطع معرفات المعايرة (`calibrationCaseIds`) مع معرفات حزمة التقييم غير المرئية (`evalCaseId`). أي تداخل واحد يجعل `disjointVerified = false` و`claimPermitted = false` فوراً.
- **تمييز مصدر الدليل:** يفصل صراحةً بين `'deterministic-synthetic-replay'` (حيث يُقفل `liveSuperiorityClaimPermitted = false`) وبين `'external-holdout-telemetry'` على مهام خارج الشجرة لم تُمسّ أثناء ضبط الموجّه.

---

## ٣. أوامر التحقق الآلي

```bash
npx vitest run tests/adaptiveRouter.test.ts
npm run eval:golden
npm test
```
