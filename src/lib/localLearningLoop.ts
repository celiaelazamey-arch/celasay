/**
 * Phase 7 — حلقة تعلّم محلية خوارزمية بلا API (`Local API-Free Verified Learning Loop`).
 *
 * تنبيه منهجي صريح حول حدود النموذج المحلي المتخصص:
 * - المصنّف المحلي ذو 128 بُعداً (`LocalSpecialistClassifier`) مصمَّم حصراً
 *   لتصنيف الفئات وتوجيه اختيار الأداة (`non-generative-tool-router`)، وليس
 *   نموذجاً لغوياً توليدياً مدرَّباً على الاستدلال اللغوي الحر (`generativeReasoningTrained: false`).
 *
 * المبادئ والضمانات الستة:
 * 1. تصنيف المهمة محلياً مع سلوك رجوع صريح عند انخفاض الثقة أو ضيق الهامش (`low-confidence-fallback`).
 * 2. ذاكرة أمثلة موثّقة قابلة للتدقيق تحفظ `whySucceeded` و`sourceRef`، وترفض
 *    حفظ الأسرار أو التوكنات أو مسارات النظام الخاصة أو البيانات الشخصية.
 * 3. منع الاتصال الخارجي فعلياً على مستوى بيئة التشغيل (`runWithNetworkEgressBlocked`)،
 *    لا بالاعتماد على عدّاد نظري وحده.
 * 4. التحقق الحتمي وبوابة `PendingWorkspacePatch` قبل تطبيق أي تعديل ملفات.
 * 5. دالة المكافأة المقيدة R مع جعل الأمان والخصوصية وانعدام الاتصال الخفي شروطاً
 *    إلزامية قاطعة لا تقبل المقايضة بالسرعة أو الموارد.
 * 6. التدريب الدوري على دفعات مع عزل رباعي الطبقات لحزمة `holdout` (منع تطابق المعرف،
 *    وتطابق المشروع/المصدر `sourceGroup`، والتشابه المعجمي الجذعي، والتشابه المتجهي).
 */

/**
 * G1 (تفكيك God Files) — صار هذا الملف واجهةَ تصدير فقط: نُقلت العناقيد
 * حرفيًا إلى وحدات وحيدة المسؤولية (`localLearningTypes`،
 * `localLearningGuards`، `localExemplarMemory`، `localTaskClassification`،
 * `localArithmetic`، `localLearningReward`، `localAlgorithmicTurn`،
 * `localTrainingBatch`، `localSpecialistBenchmark`)، وأبقى هذا الملف
 * كل التصديرات العامة السابقة بلا أي تغيير — فلا ينكسر أي مستورِد.
 * الاعتماديات بين الوحدات أحادية الاتجاه نحو `localLearningTypes` الورقية.
 */

export {
  ALL_LOCAL_TASK_KINDS,
  DEFAULT_LOCAL_REWARD_WEIGHTS,
  type ConstrainedRewardInput,
  type ConstrainedRewardResult,
  type LocalAlgorithmicTurnResult,
  type LocalExecutionTier,
  type LocalGenerativeEscalationEngine,
  type LocalGenerativeEscalationResult,
  type LocalResourceUsage,
  type LocalSolverId,
  type LocalSpecialistClassifier,
  type LocalTaskKind,
  type RecalledExemplarMatch,
  type RewardWeights,
  type SanitizedLearningOutcome,
  type TaskClassificationDecision,
  type VerifiedTaskExemplar,
} from '@/lib/localLearningTypes';

export {
  LocalNetworkEgressForbiddenError,
  runWithNetworkEgressBlocked,
  scanTextForSensitiveLeakage,
  auditSanitizedOutcomeSample,
  type SanitizedSampleAuditReport,
} from '@/lib/localLearningGuards';

export { VerifiedExemplarMemory } from '@/lib/localExemplarMemory';

export {
  extractArithmeticExpression,
  classifyLocalTask,
} from '@/lib/localTaskClassification';

export { safeEvaluateArithmetic } from '@/lib/localArithmetic';

export { computeConstrainedLearningReward } from '@/lib/localLearningReward';

export {
  runLocalAlgorithmicTurn,
  recordUserAcceptanceOnOutcome,
  type RunLocalAlgorithmicTurnOptions,
} from '@/lib/localAlgorithmicTurn';

export {
  curatePeriodicTrainingBatch,
  verifyHoldoutIsolation,
  type BatchCurationReport,
  type CuratedTrainingExample,
  type HoldoutLeakageFinding,
  type HoldoutLeakageReason,
  type SpecialistHoldoutCase,
} from '@/lib/localTrainingBatch';

export {
  evaluatePerCategoryLocalBenchmark,
  trainAndEvaluateLocalSpecialistBatch,
  type BatchSpecialistTrainingReport,
  type PerCategoryRoutingMetrics,
} from '@/lib/localSpecialistBenchmark';
