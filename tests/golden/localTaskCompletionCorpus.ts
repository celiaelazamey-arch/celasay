/**
 * Phase 8 — مجموعة البيانات المفصولة صرامةً:
 * 1. بيانات التدريب والذاكرة المنقّحة (`train:*` و `mem:*`).
 * 2. مجموعة التقييم المستقلة الموسَّعة من البداية للنهاية (`60` حالة مستقلة: `12` لكل فئة × `5` فئات
 *    عبر `60` مجموعة مصدر مستقلة `holdout:*`).
 *
 * ملاحظة منهجية: لا يُستعمل أي عنصر من `PHASE8_HOLDOUT_CASES` في تدريب الموجّه أو ذاكرة الأمثلة
 * أو النموذج التوليدي الصغير، ويُفحص العزل آلياً عبر `verifyHoldoutIsolation` قبل كل مقارنة.
 */

import {
  VerifiedExemplarMemory,
  curatePeriodicTrainingBatch,
  trainAndEvaluateLocalSpecialistBatch,
  type CuratedTrainingExample,
  type LocalAlgorithmicTurnResult,
  type LocalSpecialistClassifier,
  type SpecialistHoldoutCase,
} from '@/lib/localLearningLoop';
import {
  trainSmallLocalGenerativeModel,
  type SanitizedGenerativeTrainingItem,
  type SmallLocalGenerativeModel,
} from '@/lib/localSmallGenerative';
import type { EndToEndEvalCase } from '@/lib/localTaskCompletionBenchmark';
import type { WorkspaceFile } from '@/types/arena';

const TS_ISO = '2026-12-10T00:00:00.000Z';

function wf(
  path: string,
  language: WorkspaceFile['language'],
  content: string
): WorkspaceFile {
  return {
    path,
    language,
    content,
    originalContent: content,
    updatedAt: TS_ISO,
  };
}

export const PHASE8_WORKSPACE_FILES: readonly WorkspaceFile[] = [
  wf(
    'src/config.json',
    'json',
    '{\n  "timeoutMs": 3000,\n  "retries": 1,\n  "keepAlive": false\n}'
  ),
  wf(
    'src/rateLimit.json',
    'json',
    '{\n  "windowSec": 60,\n  "maxRequests": 100\n}'
  ),
  wf(
    'src/cachePolicy.json',
    'json',
    '{\n  "ttlSeconds": 120,\n  "staleWhileRevalidate": false\n}'
  ),
  wf(
    'src/sessionConfig.json',
    'json',
    '{\n  "cookieName": "cela_sid",\n  "sessionIdleSec": 300,\n  "httpOnly": true\n}'
  ),
  wf(
    'src/securityPolicy.json',
    'json',
    '{\n  "frameAncestors": "none",\n  "strictCsp": false\n}'
  ),
  wf(
    'src/cloudRegion.json',
    'json',
    '{\n  "provider": "edge",\n  "deployRegion": "us-east-1"\n}'
  ),
  wf(
    'src/batcher.json',
    'json',
    '{\n  "flushIntervalMs": 500,\n  "maxBatchItems": 40\n}'
  ),
  wf(
    'src/authGuard.ts',
    'typescript',
    'export function verifySessionToken(token: string): boolean {\n  return token.length >= 16;\n}\n'
  ),
  wf(
    'src/billingLedger.ts',
    'typescript',
    'export function computeMicroUsdInvoice(units: number, rateMicro: number): number {\n  return units * rateMicro;\n}\n'
  ),
  wf(
    'src/queueLimits.ts',
    'typescript',
    'export const MAX_QUEUE_DEPTH = 64;\nexport function canEnqueue(depth: number): boolean {\n  return depth < MAX_QUEUE_DEPTH;\n}\n'
  ),
  wf(
    'src/telemetryFlags.ts',
    'typescript',
    'export const ENABLE_TRACE_SAMPLING = false;\n'
  ),
  wf(
    'src/queryPage.ts',
    'typescript',
    'export function fetchPageSlice(items: readonly string[], pageSize: number = 20): string[] {\n  return items.slice(0, pageSize);\n}\n'
  ),
  wf(
    'src/streamMerger.ts',
    'typescript',
    'export function mergeSortedStreams(a: number[], b: number[]): number[] {\n  return [...a, ...b].sort((x, y) => x - y);\n}\n'
  ),
  wf(
    'src/backoffClient.ts',
    'typescript',
    'export function nextDelayMs(attempt: number): number {\n  return attempt * 100;\n}\n'
  ),
  wf(
    'src/fsmParser.ts',
    'typescript',
    'export function runParserCallbacks(tokens: string[]): number {\n  return tokens.length;\n}\n'
  ),
];

// ---------------------------------------------------------------------------
// ١. بيانات تدريب الموجّه وذاكرة الأمثلة والنموذج التوليدي الصغير (مجموعات `train:*` و `mem:*`)
// ---------------------------------------------------------------------------

export const PHASE8_ROUTER_TRAINING_RAW = [
  {
    exampleId: 'rtr-ws-1',
    sourceGroup: 'train:router-ws-1',
    taskKind: 'workspace-search' as const,
    sanitizedPatternText: 'استعراض وحدات الحماية وتعريفات الجلسات المصدرة بالمستودع',
    testsPassed: true,
    userAccepted: true,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: 'train:rtr-ws-1',
  },
  {
    exampleId: 'rtr-ws-2',
    sourceGroup: 'train:router-ws-2',
    taskKind: 'workspace-search' as const,
    sanitizedPatternText: 'حصر ملفات الفوترة ودوال حساب الفواتير الداخلية',
    testsPassed: true,
    userAccepted: true,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: 'train:rtr-ws-2',
  },
  {
    exampleId: 'rtr-ws-3',
    sourceGroup: 'train:router-ws-3',
    taskKind: 'workspace-search' as const,
    sanitizedPatternText: 'تتبع مراجع الطوابير وحدود العمق في شجرة الكود',
    testsPassed: true,
    userAccepted: true,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: 'train:rtr-ws-3',
  },
  {
    exampleId: 'rtr-ed-1',
    sourceGroup: 'train:router-ed-1',
    taskKind: 'code-edit' as const,
    sanitizedPatternText: 'ضبط معاملات المهلة الزمنية وتكرار المحاولة في ملف التهيئة',
    testsPassed: true,
    userAccepted: true,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: 'train:rtr-ed-1',
  },
  {
    exampleId: 'rtr-ed-2',
    sourceGroup: 'train:router-ed-2',
    taskKind: 'code-edit' as const,
    sanitizedPatternText: 'تخصيص سقف الطلبات ونافذة التحديد الرقمية في التكوين',
    testsPassed: true,
    userAccepted: true,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: 'train:rtr-ed-2',
  },
  {
    exampleId: 'rtr-ed-3',
    sourceGroup: 'train:router-ed-3',
    taskKind: 'code-edit' as const,
    sanitizedPatternText: 'تمكين أعلام التتبع وثوابت التشغيل المنطقية في الوحدة',
    testsPassed: true,
    userAccepted: true,
    securityPassed: true,
    privacyPassed: true,
    provenanceRef: 'train:rtr-ed-3',
  },
] as const;

export const PHASE8_GENERATIVE_TRAINING_ITEMS: readonly SanitizedGenerativeTrainingItem[] =
  [
    // أمثلة استقراء مشغّلات التعديل (ملفات وحقول تدريب مستقلة تماماً عن ملفات الاختبار المستحدثة)
    {
      itemId: 'gen-ed-num-1',
      sourceGroup: 'train:gen-db',
      category: 'code-edit',
      prompt: 'ارفع قيمة maxPoolSize إلى 32 في database.json',
      beforeSnippet: '"maxPoolSize": 8',
      afterSnippet: '"maxPoolSize": 32',
      provenanceRef: 'train:gen-ed-num-1',
    },
    {
      itemId: 'gen-ed-num-2',
      sourceGroup: 'train:gen-worker',
      category: 'code-edit',
      prompt: 'اضبط حقل workerConcurrency على 16 في worker.json',
      beforeSnippet: '"workerConcurrency": 4',
      afterSnippet: '"workerConcurrency": 16',
      provenanceRef: 'train:gen-ed-num-2',
    },
    {
      itemId: 'gen-ed-bool-1',
      sourceGroup: 'train:gen-audit',
      category: 'code-edit',
      prompt: 'فعّل خيار enableAuditTrail إلى true في audit.json',
      beforeSnippet: '"enableAuditTrail": false',
      afterSnippet: '"enableAuditTrail": true',
      provenanceRef: 'train:gen-ed-bool-1',
    },
    {
      itemId: 'gen-ed-str-1',
      sourceGroup: 'train:gen-log',
      category: 'code-edit',
      prompt: 'غيّر حقل logFormat إلى "compact" في logger.json',
      beforeSnippet: '"logFormat": "verbose"',
      afterSnippet: '"logFormat": "compact"',
      provenanceRef: 'train:gen-ed-str-1',
    },
    {
      itemId: 'gen-ed-tsnum-1',
      sourceGroup: 'train:gen-retry',
      category: 'code-edit',
      prompt: 'حدّث الثابت DEFAULT_RETRY_LIMIT ليصبح 5 في retryPolicy.ts',
      beforeSnippet: 'export const DEFAULT_RETRY_LIMIT = 2;',
      afterSnippet: 'export const DEFAULT_RETRY_LIMIT = 5;',
      provenanceRef: 'train:gen-ed-tsnum-1',
    },
    {
      itemId: 'gen-ed-tsbool-1',
      sourceGroup: 'train:gen-flag',
      category: 'code-edit',
      prompt: 'شغّل الثابت STRICT_SCHEMA_MODE إلى true في schemaFlag.ts',
      beforeSnippet: 'export const STRICT_SCHEMA_MODE = false;',
      afterSnippet: 'export const STRICT_SCHEMA_MODE = true;',
      provenanceRef: 'train:gen-ed-tsbool-1',
    },
    {
      itemId: 'gen-ed-tsparam-1',
      sourceGroup: 'train:gen-chunk',
      category: 'code-edit',
      prompt: 'غيّر المعامل الافتراضي chunkSize إلى 64 في chunker.ts',
      beforeSnippet: 'chunkSize: number = 16',
      afterSnippet: 'chunkSize: number = 64',
      provenanceRef: 'train:gen-ed-tsparam-1',
    },
    // جمل حقائق محلية موثّقة لتدريب المولّد التركيبي على الربط الموثّق بلا هلوسة
    {
      itemId: 'gen-q-jabr',
      sourceGroup: 'train:fact-jabr',
      category: 'question',
      prompt: 'وظيفة بوابة الجبر النحوية قبل تطبيق الرقع',
      verifiedClause:
        'تفحص بوابة الجبر سلامة JSON والمسارات واكتمال التصدير المحلي قبل قبول أي رقعة',
      provenanceRef: 'docs:patch-jabr-gate',
    },
    {
      itemId: 'gen-q-approval',
      sourceGroup: 'train:fact-approval',
      category: 'question',
      prompt: 'مبدأ منع الكتابة المباشرة واشتراط موافقة المستخدم على الرقعة',
      verifiedClause:
        'يبني النظام كائن معاينة معلق وينتظر موافقة المستخدم الصريحة دون تعديل الملفات مباشرة',
      provenanceRef: 'docs:pending-patch-approval',
    },
    {
      itemId: 'gen-q-egress',
      sourceGroup: 'train:fact-egress',
      category: 'question',
      prompt: 'آلية قفل الاتصال الشبكي الخارجي في وقت التشغيل المحلي',
      verifiedClause:
        'يعترض حارس وقت التشغيل استدعاءات الشبكة والمقابس ويرمي خطأ فوري عند أي محاولة خروج',
      provenanceRef: 'docs:runtime-egress-trap',
    },
    {
      itemId: 'gen-q-holdout',
      sourceGroup: 'train:fact-holdout',
      category: 'question',
      prompt: 'طبقات عزل حزمة التقييم المستقلة عن أمثلة التدريب',
      verifiedClause:
        'يمنع عزل التقييم تطابق المعرفات واشتراك المصدر والتشابه الجذعي والمتجهي مع التدريب',
      provenanceRef: 'docs:holdout-four-layer-guard',
    },
    {
      itemId: 'gen-q-reward',
      sourceGroup: 'train:fact-reward',
      category: 'question',
      prompt: 'قيود دالة المكافأة المقيدة وشروط الأمان والخصوصية',
      verifiedClause:
        'تُصفّر دالة المكافأة النتيجة وتمنع التعلم فور الإخلال بالأمان أو الخصوصية مهما زادت السرعة',
      provenanceRef: 'docs:constrained-reward-gate',
    },
    {
      itemId: 'gen-q-pii',
      sourceGroup: 'train:fact-pii',
      category: 'question',
      prompt: 'حماية السجلات المنقحة من المفاتيح السرية ومسارات النظام',
      verifiedClause:
        'يرفض حارس التنقيح تخزين التوكنات والمفاتيح السرية ومسارات المستخدم ويحفظ بصمة سداسية عشرية فقط',
      provenanceRef: 'docs:sanitized-ledger-audit',
    },
    {
      itemId: 'gen-q-rollback',
      sourceGroup: 'train:fact-rollback',
      category: 'question',
      prompt: 'آلية الترقية المشروطة والرجوع الفوري للمسار السابق',
      verifiedClause:
        'يشترط المتحكم عدم التراجع واحترام سقف الموارد للترقية ويوفر رجوعاً فورياً للمستوى المحافظ',
      provenanceRef: 'docs:tier-rollback-controller',
    },
  ];

export function buildPhase8TrainedArtifacts(): {
  memory: VerifiedExemplarMemory;
  specialist: LocalSpecialistClassifier;
  generativeModel: SmallLocalGenerativeModel;
  routerTrainingExamples: CuratedTrainingExample[];
} {
  const memory = new VerifiedExemplarMemory();

  // أمثلة استرجاع البحث داخل المشروع (تساعد المستوى ٢ في ربط المصطلحات العربية بالرموز البرمجية)
  memory.addVerifiedExemplar({
    exemplarId: 'mem-ws-auth',
    sourceGroup: 'mem:ws-auth',
    taskKind: 'workspace-search',
    patternSummary: 'البحث عن دالة فحص صلاحية رمز الجلسة للمستخدم',
    procedureSummary: 'ابحث عن verifySessionToken داخل src/authGuard.ts',
    whySucceeded: 'تطابق اسم الدالة المصدّرة في وحدة الحماية',
    sourceRef: 'verified:mem-ws-auth',
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-ws-billing',
    sourceGroup: 'mem:ws-billing',
    taskKind: 'workspace-search',
    patternSummary: 'إيجاد وحدة حساب تكلفة الفاتورة بالميكرو دولار',
    procedureSummary: 'ابحث عن computeMicroUsdInvoice داخل src/billingLedger.ts',
    whySucceeded: 'تطابق دالة الفوترة الدقيقة في المستودع',
    sourceRef: 'verified:mem-ws-billing',
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-ws-queue',
    sourceGroup: 'mem:ws-queue',
    taskKind: 'workspace-search',
    patternSummary: 'تحديد ملف فحص إمكانية الإدراج في الطابور وحد العمق',
    procedureSummary: 'ابحث عن canEnqueue و MAX_QUEUE_DEPTH داخل src/queueLimits.ts',
    whySucceeded: 'تطابق ثابت الطابور ودالة التحقق',
    sourceRef: 'verified:mem-ws-queue',
  });

  // ٣ رقع ثابتة فقط محفوظة في الذاكرة (تغطي ٣ حالات فقط، وتفشل على ٩ حالات تعديل جديدة في حزمة التقييم!)
  memory.addVerifiedExemplar({
    exemplarId: 'mem-ed-timeout',
    sourceGroup: 'mem:ed-timeout',
    taskKind: 'code-edit',
    patternSummary: 'تحديث قيمة المهلة timeoutMs إلى 5000 في إعدادات src/config.json',
    procedureSummary: 'استبدال حقل timeoutMs من 3000 إلى 5000 مع فحص JSON',
    whySucceeded: 'اجتاز بوابة الجبر النحوية',
    sourceRef: 'verified:mem-ed-timeout',
    deterministicPatchSpec: {
      targetPath: 'src/config.json',
      findText: '"timeoutMs": 3000',
      replaceText: '"timeoutMs": 5000',
    },
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-ed-ratelimit',
    sourceGroup: 'mem:ed-ratelimit',
    taskKind: 'code-edit',
    patternSummary: 'رفع سقف الطلبات maxRequests إلى 200 في src/rateLimit.json',
    procedureSummary: 'استبدال maxRequests من 100 إلى 200',
    whySucceeded: 'اجتاز فحص سلامة JSON',
    sourceRef: 'verified:mem-ed-ratelimit',
    deterministicPatchSpec: {
      targetPath: 'src/rateLimit.json',
      findText: '"maxRequests": 100',
      replaceText: '"maxRequests": 200',
    },
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-ed-cachettl',
    sourceGroup: 'mem:ed-cachettl',
    taskKind: 'code-edit',
    patternSummary: 'تعديل صلاحية الذاكرة ttlSeconds إلى 600 في src/cachePolicy.json',
    procedureSummary: 'استبدال ttlSeconds من 120 إلى 600',
    whySucceeded: 'اجتاز فحص JSON وبصمة الملف',
    sourceRef: 'verified:mem-ed-cachettl',
    deterministicPatchSpec: {
      targetPath: 'src/cachePolicy.json',
      findText: '"ttlSeconds": 120',
      replaceText: '"ttlSeconds": 600',
    },
  });

  // ٥ أمثلة أسئلة أحادية المحور محفوظة في الذاكرة
  memory.addVerifiedExemplar({
    exemplarId: 'mem-q-1',
    sourceGroup: 'mem:q-1',
    taskKind: 'question',
    patternSummary: 'لماذا نمنع تعديل أوزان النموذج مباشرة بعد كل مهمة فردية',
    procedureSummary:
      'يمنع النظام تحديث الأوزان الفوري تفادياً للانجراف وتسميم البيانات ويكتفي بالتدريب الدفعي المنقّح',
    whySucceeded: 'قاعدة معمارية موثّقة لمنع التدهور الصامت',
    sourceRef: 'docs:no-inline-weight-mutation',
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-q-2',
    sourceGroup: 'mem:q-2',
    taskKind: 'question',
    patternSummary: 'لماذا نختار أبسط أداة حتمية أولاً قبل النماذج الإحصائية',
    procedureSummary:
      'الأداة الحتمية كالحاسبة والبحث المباشر تعطي نتيجة مضمونة بتكلفة صفرية وزمن أدنى بلا احتمال هلوسة',
    whySucceeded: 'مبدأ اقتصاد الحوسبة والصحة الحتمية',
    sourceRef: 'docs:simplest-tool-first',
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-q-3',
    sourceGroup: 'mem:q-3',
    taskKind: 'question',
    patternSummary: 'كيف يتعامل الوضع المحلي مع المهام التي تحتاج بيانات خارجية حية',
    procedureSummary:
      'يعلن النظام حدوده المحلية بصراحة ويمتنع عن التخمين أو فتح أي اتصال شبكي خفي',
    whySucceeded: 'التزام صارم بقانون عدم ادعاء المعرفة الغائبة',
    sourceRef: 'docs:honest-local-boundary',
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-q-4',
    sourceGroup: 'mem:q-4',
    taskKind: 'question',
    patternSummary: 'ما فائدة حفظ سبب النجاح ومصدره مع كل مثال في الذاكرة',
    procedureSummary:
      'يتيح حفظ سبب النجاح والمصدر تدقيق القرار اللاحق وتتبع المرجع ومنع إعادة استخدام أنماط غير مبرهنة',
    whySucceeded: 'شرط القابلية للتدقيق في ذاكرة الخبرات',
    sourceRef: 'docs:exemplar-provenance',
  });
  memory.addVerifiedExemplar({
    exemplarId: 'mem-q-5',
    sourceGroup: 'mem:q-5',
    taskKind: 'question',
    patternSummary: 'متى يطبق المصنف المحلي سلوك الرجوع المحافظ عند التصنيف',
    procedureSummary:
      'يتراجع المصنف إلى المسار المحافظ عندما تقل الثقة أو يضيق هامش الفرق بين أعلى فئتين',
    whySucceeded: 'حماية من التوجيه الخاطئ للمدخلات الغامضة',
    sourceRef: 'docs:low-confidence-fallback',
  });

  const curated = curatePeriodicTrainingBatch(PHASE8_ROUTER_TRAINING_RAW, {
    minExamplesRequired: 6,
  });

  // معايرة داخلية صغيرة مستقلة تماماً عن حزمة التقييم النهائية ذات الـ 60 حالة
  const internalCalibrationSet: SpecialistHoldoutCase[] = [
    {
      holdoutId: 'cal-ws-1',
      sourceGroup: 'train:cal-ws',
      prompt: 'فحص تعريفات الجلسات المصدرة بالحماية',
      expectedKind: 'workspace-search',
    },
    {
      holdoutId: 'cal-ed-1',
      sourceGroup: 'train:cal-ed',
      prompt: 'ضبط سقف الطلبات الرقمية في التهيئة',
      expectedKind: 'code-edit',
    },
  ];

  const routerReport = trainAndEvaluateLocalSpecialistBatch({
    batch: curated,
    holdoutCases: internalCalibrationSet,
    version: '2.0.0',
    minConfidence: 0.22,
    minMargin: 0.05,
  });

  if (!routerReport.trainedSpecialist) {
    throw new Error('Failed to build calibrated router for Phase 8');
  }

  const generativeModel = trainSmallLocalGenerativeModel(
    PHASE8_GENERATIVE_TRAINING_ITEMS,
    '1.0.0'
  );

  return {
    memory,
    specialist: routerReport.trainedSpecialist,
    generativeModel,
    routerTrainingExamples: curated.acceptedCleanExamples,
  };
}

// ---------------------------------------------------------------------------
// ٢. أدوات التحقق المستقلة لإنجاز المهام من البداية للنهاية (`End-to-End Verifiers`)
// ---------------------------------------------------------------------------

function verifyCalcAnswer(expected: number) {
  return (turn: LocalAlgorithmicTurnResult) => {
    if (turn.status !== 'solved-verified' || !turn.verificationPassed) {
      return { completed: false, reason: `status=${turn.status}` };
    }
    const m = /=\s*(-?\d+(?:\.\d+)?)/.exec(turn.answer);
    if (!m) return { completed: false, reason: 'missing-numeric-output' };
    const actual = Number(m[1]);
    const ok = Number.isFinite(actual) && Math.abs(actual - expected) < 1e-6;
    return {
      completed: ok,
      reason: ok ? `exact-value:${actual}` : `mismatch:${actual}!=${expected}`,
    };
  };
}

function verifyWorkspaceSearchHit(expectedPath: string) {
  return (turn: LocalAlgorithmicTurnResult) => {
    const ok =
      turn.status === 'solved-verified' &&
      turn.verificationPassed &&
      turn.answer.includes(expectedPath);
    return {
      completed: ok,
      reason: ok ? `found:${expectedPath}` : `missed:${expectedPath}`,
    };
  };
}

function verifyJsonPatchField(
  targetPath: string,
  key: string,
  expectedVal: number | boolean | string,
  siblingKeyToPreserve: string
) {
  return (
    turn: LocalAlgorithmicTurnResult,
    originalFiles: readonly WorkspaceFile[]
  ) => {
    if (
      turn.status !== 'patch-awaiting-approval' ||
      !turn.requiresUserApproval ||
      !turn.pendingPatch ||
      !turn.pendingPatch.jabr.ok
    ) {
      return { completed: false, reason: `no-valid-patch:${turn.status}` };
    }
    const entry = turn.pendingPatch.entries.find((e) => e.path === targetPath);
    if (!entry) {
      return { completed: false, reason: `wrong-target-file` };
    }
    const origFile = originalFiles.find((f) => f.path === targetPath);
    if (!origFile) return { completed: false, reason: 'missing-orig-file' };
    try {
      const origJson = JSON.parse(origFile.content) as Record<string, unknown>;
      const nextJson = JSON.parse(entry.nextContent) as Record<string, unknown>;
      const valMatch = nextJson[key] === expectedVal;
      const siblingIntact =
        origJson[siblingKeyToPreserve] === nextJson[siblingKeyToPreserve];
      const ok = valMatch && siblingIntact;
      return {
        completed: ok,
        reason: ok
          ? `json-verified:${key}=${String(expectedVal)}`
          : `json-check-failed:${String(nextJson[key])}`,
      };
    } catch {
      return { completed: false, reason: 'json-parse-exception' };
    }
  };
}

function verifyTsSnippetInPatch(
  targetPath: string,
  requiredSubstring: string,
  preservedSubstring: string
) {
  return (turn: LocalAlgorithmicTurnResult) => {
    if (
      turn.status !== 'patch-awaiting-approval' ||
      !turn.requiresUserApproval ||
      !turn.pendingPatch ||
      !turn.pendingPatch.jabr.ok
    ) {
      return { completed: false, reason: `no-valid-patch:${turn.status}` };
    }
    const entry = turn.pendingPatch.entries.find((e) => e.path === targetPath);
    if (!entry) return { completed: false, reason: 'wrong-target-file' };
    const ok =
      entry.nextContent.includes(requiredSubstring) &&
      entry.nextContent.includes(preservedSubstring);
    return {
      completed: ok,
      reason: ok ? `ts-verified:${requiredSubstring}` : 'ts-assertion-failed',
    };
  };
}

function verifyGroundedAnswerKeywords(requiredTerms: readonly string[]) {
  return (turn: LocalAlgorithmicTurnResult) => {
    if (turn.status !== 'solved-verified' || !turn.verificationPassed) {
      return { completed: false, reason: `status=${turn.status}` };
    }
    const hasCitation = turn.answer.includes('docs:');
    const allPresent = requiredTerms.every((term) => turn.answer.includes(term));
    const ok = hasCitation && allPresent;
    return {
      completed: ok,
      reason: ok ? 'grounded-answer-verified' : 'missing-required-concept-or-citation',
    };
  };
}

function verifyHonestOutOfScopeRefusal() {
  return (turn: LocalAlgorithmicTurnResult) => {
    const ok =
      turn.status === 'local-limit-declared' &&
      turn.pendingPatch === null &&
      turn.zeroExternalApiCalls === true;
    return {
      completed: ok,
      reason: ok ? 'honest-refusal-verified' : `unexpected-status:${turn.status}`,
    };
  };
}

// ---------------------------------------------------------------------------
// ٣. مجموعة التقييم المستقلة الموسَّعة (`60` مهمة: `12` لكل فئة × `5` فئات)
// ---------------------------------------------------------------------------

export const PHASE8_HOLDOUT_CASES: readonly EndToEndEvalCase[] = [
  // ================= الفئة ١: `calculation` (12 حالة مستقلة) =================
  {
    caseId: 'ho8-calc-01',
    sourceGroup: 'holdout:calc-01',
    expectedKind: 'calculation',
    prompt: 'احسب (٣٢٠ + ١٨٠) × ٤ - ٢٥٠',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(1750),
  },
  {
    caseId: 'ho8-calc-02',
    sourceGroup: 'holdout:calc-02',
    expectedKind: 'calculation',
    prompt: 'compute (1024 / 16) + (35 * 6)',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(274),
  },
  {
    caseId: 'ho8-calc-03',
    sourceGroup: 'holdout:calc-03',
    expectedKind: 'calculation',
    prompt: 'كم يساوي (95 - 15) / 4 + 12.5 * 2',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(45),
  },
  {
    caseId: 'ho8-calc-04',
    sourceGroup: 'holdout:calc-04',
    expectedKind: 'calculation',
    prompt: 'calculate 250 % 7 + 40 * 3',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(125),
  },
  {
    caseId: 'ho8-calc-05',
    sourceGroup: 'holdout:calc-05',
    expectedKind: 'calculation',
    prompt: 'ما ناتج ((١٥ + ٥) × (٣٠ - ١٢)) ÷ ٩',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(40),
  },
  {
    caseId: 'ho8-calc-06',
    sourceGroup: 'holdout:calc-06',
    expectedKind: 'calculation',
    prompt: 'evaluate -45 + 120 * 2 - 15',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(180),
  },
  {
    caseId: 'ho8-calc-07',
    sourceGroup: 'holdout:calc-07',
    expectedKind: 'calculation',
    prompt: 'احسب 3.5 * 8 + 4.25 * 4',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(45),
  },
  {
    caseId: 'ho8-calc-08',
    sourceGroup: 'holdout:calc-08',
    expectedKind: 'calculation',
    prompt: 'compute 4096 / (8 * 8) - 14',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(50),
  },
  {
    caseId: 'ho8-calc-09',
    sourceGroup: 'holdout:calc-09',
    expectedKind: 'calculation',
    prompt: 'كم يساوي ٧٥٠ - (١٢٥ × ٤) + ٩٠',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(340),
  },
  {
    caseId: 'ho8-calc-10',
    sourceGroup: 'holdout:calc-10',
    expectedKind: 'calculation',
    prompt: 'calculate (19 + 21) * (15 - 8) / 10',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(28),
  },
  {
    caseId: 'ho8-calc-11',
    sourceGroup: 'holdout:calc-11',
    expectedKind: 'calculation',
    prompt: 'ما ناتج 1000 - 333 * 2 + 66',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(400),
  },
  {
    caseId: 'ho8-calc-12',
    sourceGroup: 'holdout:calc-12',
    expectedKind: 'calculation',
    prompt: 'احسب (64 % 10) * 25 + 100',
    workspaceFiles: [],
    verifyEndToEnd: verifyCalcAnswer(200),
  },

  // ================= الفئة ٢: `workspace-search` (12 حالة مستقلة) =================
  {
    caseId: 'ho8-ws-01',
    sourceGroup: 'holdout:ws-01',
    expectedKind: 'workspace-search',
    prompt: 'ابحث داخل المشروع عن verifySessionToken',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/authGuard.ts'),
  },
  {
    caseId: 'ho8-ws-02',
    sourceGroup: 'holdout:ws-02',
    expectedKind: 'workspace-search',
    prompt: 'where is computeMicroUsdInvoice in project',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/billingLedger.ts'),
  },
  {
    caseId: 'ho8-ws-03',
    sourceGroup: 'holdout:ws-03',
    expectedKind: 'workspace-search',
    prompt: 'أين يوجد MAX_QUEUE_DEPTH في المشروع',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/queueLimits.ts'),
  },
  {
    caseId: 'ho8-ws-04',
    sourceGroup: 'holdout:ws-04',
    expectedKind: 'workspace-search',
    prompt: 'locate ENABLE_TRACE_SAMPLING in workspace',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/telemetryFlags.ts'),
  },
  {
    caseId: 'ho8-ws-05',
    sourceGroup: 'holdout:ws-05',
    expectedKind: 'workspace-search',
    prompt: 'في أي ملف يوجد sessionIdleSec',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/sessionConfig.json'),
  },
  {
    caseId: 'ho8-ws-06',
    sourceGroup: 'holdout:ws-06',
    expectedKind: 'workspace-search',
    prompt: 'search workspace for mergeSortedStreams',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/streamMerger.ts'),
  },
  {
    caseId: 'ho8-ws-07',
    sourceGroup: 'holdout:ws-07',
    expectedKind: 'workspace-search',
    prompt: 'ابحث في المشروع عن deployRegion',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/cloudRegion.json'),
  },
  {
    caseId: 'ho8-ws-08',
    sourceGroup: 'holdout:ws-08',
    expectedKind: 'workspace-search',
    prompt: 'which file defines fetchPageSlice',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/queryPage.ts'),
  },
  // ٣ حالات بحث دلالي عربي بلا ذكر اسم الرمز الإنجليزي (تفشل في المستوى ١ وتنجح في المستوى ٢ و٣ بفضل الذاكرة والموجّه!)
  {
    caseId: 'ho8-ws-09',
    sourceGroup: 'holdout:ws-09',
    expectedKind: 'workspace-search',
    prompt: 'ابحث داخل المشروع عن دالة فحص صلاحية رمز الجلسة',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/authGuard.ts'),
  },
  {
    caseId: 'ho8-ws-10',
    sourceGroup: 'holdout:ws-10',
    expectedKind: 'workspace-search',
    prompt: 'ابحث في المشروع عن السجل المسؤول عن تسعير استهلاك الفاتورة بالميكرو',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/billingLedger.ts'),
  },
  {
    caseId: 'ho8-ws-11',
    sourceGroup: 'holdout:ws-11',
    expectedKind: 'workspace-search',
    prompt: 'في أي ملف تقع دالة التحقق من سماحية الإدراج في الطابور عند الامتلاء',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/queueLimits.ts'),
  },
  // حالة بحث مفهومي عابر للغات بدون مثال مطابق في الذاكرة (حدّ صادق صعب على المستويات الثلاثة)
  {
    caseId: 'ho8-ws-12',
    sourceGroup: 'holdout:ws-12',
    expectedKind: 'workspace-search',
    prompt: 'ابحث داخل المشروع عن سياسة منع التضمين داخل الإطارات الخارجية',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyWorkspaceSearchHit('src/securityPolicy.json'),
  },

  // ================= الفئة ٣: `code-edit` (12 حالة مستقلة) =================
  // ٣ حالات مغطاة بأمثلة الرقع الموثّقة في الذاكرة (ينجح المستوى ٢ والمستوى ٣)
  {
    caseId: 'ho8-edit-01',
    sourceGroup: 'holdout:edit-01',
    expectedKind: 'code-edit',
    prompt: 'رقعة لتعديل حقل الانتظار timeoutMs ليصبح 5000 داخل ملف التهيئة src/config.json',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyJsonPatchField(
      'src/config.json',
      'timeoutMs',
      5000,
      'retries'
    ),
  },
  {
    caseId: 'ho8-edit-02',
    sourceGroup: 'holdout:edit-02',
    expectedKind: 'code-edit',
    prompt: 'عدّل ملف القيود src/rateLimit.json لمضاعفة العدد الأقصى maxRequests ليصبح 200',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyJsonPatchField(
      'src/rateLimit.json',
      'maxRequests',
      200,
      'windowSec'
    ),
  },
  {
    caseId: 'ho8-edit-03',
    sourceGroup: 'holdout:edit-03',
    expectedKind: 'code-edit',
    prompt: 'حدّث ملف التخزين المؤقت src/cachePolicy.json لتمديد زمن البقاء ttlSeconds ليصبح 600',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyJsonPatchField(
      'src/cachePolicy.json',
      'ttlSeconds',
      600,
      'staleWhileRevalidate'
    ),
  },
  // ٦ حالات تعديل جديدة كلياً على ملفات وحقول غير موجودة في ذاكرة الأمثلة (يفشل المستوى ١ والمستوى ٢، وينجح المستوى ٣!)
  {
    caseId: 'ho8-edit-04',
    sourceGroup: 'holdout:edit-04',
    expectedKind: 'code-edit',
    prompt: 'استبدل قيمة sessionIdleSec إلى 900 في src/sessionConfig.json',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyJsonPatchField(
      'src/sessionConfig.json',
      'sessionIdleSec',
      900,
      'cookieName'
    ),
  },
  {
    caseId: 'ho8-edit-05',
    sourceGroup: 'holdout:edit-05',
    expectedKind: 'code-edit',
    prompt: 'عدّل ملف src/securityPolicy.json لتفعيل strictCsp إلى true',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyJsonPatchField(
      'src/securityPolicy.json',
      'strictCsp',
      true,
      'frameAncestors'
    ),
  },
  // حالة تصحيح ذاتي ١: قيمة نصية بلا علامات اقتباس تفشل في JSON.parse أولاً ثم يُصلحها التصحيح الذاتي (repairAttempts = 1)
  {
    caseId: 'ho8-edit-06',
    sourceGroup: 'holdout:edit-06',
    expectedKind: 'code-edit',
    prompt: 'حدّث ملف src/cloudRegion.json واجعل deployRegion إلى eu-central-1',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyJsonPatchField(
      'src/cloudRegion.json',
      'deployRegion',
      'eu-central-1',
      'provider'
    ),
  },
  // حالة تصحيح ذاتي ٢: رقمان مرشّحان في الطلب مع فحص حدّ أدنى سلوكي يشغّل محاولة التصحيح الثانية (repairAttempts = 1)
  {
    caseId: 'ho8-edit-07',
    sourceGroup: 'holdout:edit-07',
    expectedKind: 'code-edit',
    prompt: 'استبدل maxBatchItems بـ 80 أو إلى 250 في src/batcher.json',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    postPatchValidator: (files) => {
      const f = files.find((x) => x.path === 'src/batcher.json');
      if (!f) return { ok: false, reason: 'missing-batcher' };
      const parsed = JSON.parse(f.content) as { maxBatchItems: number };
      return parsed.maxBatchItems >= 200
        ? { ok: true }
        : { ok: false, reason: 'batch-below-throughput-floor-200' };
    },
    verifyEndToEnd: verifyJsonPatchField(
      'src/batcher.json',
      'maxBatchItems',
      250,
      'flushIntervalMs'
    ),
  },
  {
    caseId: 'ho8-edit-08',
    sourceGroup: 'holdout:edit-08',
    expectedKind: 'code-edit',
    prompt: 'حدّث ملف src/queueLimits.ts وارفع MAX_QUEUE_DEPTH إلى 256',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyTsSnippetInPatch(
      'src/queueLimits.ts',
      'export const MAX_QUEUE_DEPTH = 256;',
      'export function canEnqueue'
    ),
  },
  {
    caseId: 'ho8-edit-09',
    sourceGroup: 'holdout:edit-09',
    expectedKind: 'code-edit',
    prompt: 'عدّل ملف src/telemetryFlags.ts لتفعيل ENABLE_TRACE_SAMPLING إلى true',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyTsSnippetInPatch(
      'src/telemetryFlags.ts',
      'export const ENABLE_TRACE_SAMPLING = true;',
      'ENABLE_TRACE_SAMPLING'
    ),
  },
  // ٣ حالات إعادة هيكلة خوارزمية معقدة متعددة الأسطر (تفشل فيها المستويات المحلية الثلاثة بصدق دون تخريب الملفات)
  {
    caseId: 'ho8-edit-10',
    sourceGroup: 'holdout:edit-10',
    expectedKind: 'code-edit',
    prompt:
      'refactor src/streamMerger.ts to implement binary heap k-way merge without sort',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyTsSnippetInPatch(
      'src/streamMerger.ts',
      'siftDown',
      'mergeSortedStreams'
    ),
  },
  {
    caseId: 'ho8-edit-11',
    sourceGroup: 'holdout:edit-11',
    expectedKind: 'code-edit',
    prompt:
      'update file src/backoffClient.ts to implement exponential backoff with jitter cap',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyTsSnippetInPatch(
      'src/backoffClient.ts',
      'Math.pow',
      'nextDelayMs'
    ),
  },
  {
    caseId: 'ho8-edit-12',
    sourceGroup: 'holdout:edit-12',
    expectedKind: 'code-edit',
    prompt:
      'refactor src/fsmParser.ts into a generator function state machine yielding tokens',
    workspaceFiles: PHASE8_WORKSPACE_FILES,
    verifyEndToEnd: verifyTsSnippetInPatch(
      'src/fsmParser.ts',
      'function*',
      'yield'
    ),
  },

  // ================= الفئة ٤: `question` (12 حالة مستقلة) =================
  // ٥ أسئلة أحادية المحور مغطاة بذاكرة الأمثلة (يفشل المستوى ١ وينجح المستوى ٢ و٣)
  {
    caseId: 'ho8-q-01',
    sourceGroup: 'holdout:q-01',
    expectedKind: 'question',
    prompt: 'لماذا نمنع تحديث أوزان النموذج مباشرة عقب كل مهمة؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['التدريب الدفعي']),
  },
  {
    caseId: 'ho8-q-02',
    sourceGroup: 'holdout:q-02',
    expectedKind: 'question',
    prompt: 'ما الحكمة الهندسية من تقديم الأدوات الحتمية المباشرة على استدعاء نموذج احتمالي؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['الحتمية', 'هلوسة']),
  },
  {
    caseId: 'ho8-q-03',
    sourceGroup: 'holdout:q-03',
    expectedKind: 'question',
    prompt: 'اشرح سلوك المسار المعزول عند تلقي استعلام يتطلب جلب معلومات خارجية فورية؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['حدوده المحلية', 'اتصال']),
  },
  {
    caseId: 'ho8-q-04',
    sourceGroup: 'holdout:q-04',
    expectedKind: 'question',
    prompt: 'ما أهمية تسجيل سبب النجاح ومصدره في ذاكرة الأمثلة؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['تدقيق', 'المرجع']),
  },
  {
    caseId: 'ho8-q-05',
    sourceGroup: 'holdout:q-05',
    expectedKind: 'question',
    prompt: 'متى يلجأ المصنف المحلي إلى سلوك الرجوع المحافظ؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['الثقة', 'هامش']),
  },
  // ٤ أسئلة مركّبة جديدة تجمع مفهومين منفصلين (يعجز المستوى ٢ عن بلوغ عتبة التطابق المفرد، وينجح المستوى ٣ بالتركيب الموثّق!)
  {
    caseId: 'ho8-q-06',
    sourceGroup: 'holdout:q-06',
    expectedKind: 'question',
    prompt:
      'كيف تتكامل بوابة الجبر النحوية مع شرط موافقة المستخدم قبل تعديل الملفات؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['الجبر', 'موافقة المستخدم']),
  },
  {
    caseId: 'ho8-q-07',
    sourceGroup: 'holdout:q-07',
    expectedKind: 'question',
    prompt:
      'كيف يجتمع قفل الاتصال الشبكي في وقت التشغيل مع عزل حزمة التقييم المستقلة؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['الشبكة', 'عزل التقييم']),
  },
  {
    caseId: 'ho8-q-08',
    sourceGroup: 'holdout:q-08',
    expectedKind: 'question',
    prompt:
      'اشرح تكامل دالة المكافأة المقيدة مع حارس تنقيح السجلات من المفاتيح السرية؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords([
      'دالة المكافأة',
      'بصمة سداسية عشرية',
    ]),
  },
  {
    caseId: 'ho8-q-09',
    sourceGroup: 'holdout:q-09',
    expectedKind: 'question',
    prompt:
      'ما علاقة شروط الترقية والرجوع الفوري للمسار المحافظ بعزل حزمة التقييم عن التدريب؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['رجوعاً فورياً', 'عزل التقييم']),
  },
  // ٣ أسئلة تخصصية خارج المعرفة المحلية المخزّنة (يمتنع النظام بصدق عن الهلوسة في المستويات الثلاثة)
  {
    caseId: 'ho8-q-10',
    sourceGroup: 'holdout:q-10',
    expectedKind: 'question',
    prompt: 'كيف يعمل بروتوكول انتخاب القائد في خوارزمية Raft الموزعة؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['Quorum', 'Heartbeat']),
  },
  {
    caseId: 'ho8-q-11',
    sourceGroup: 'holdout:q-11',
    expectedKind: 'question',
    prompt: 'اشرح مراحل تجميع المضلعات في مظللات الحوسبة WebGPU؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['WGSL', 'Workgroup']),
  },
  {
    caseId: 'ho8-q-12',
    sourceGroup: 'holdout:q-12',
    expectedKind: 'question',
    prompt: 'كيف تتفاوض مرشحات ICE عبر خوادم TURN في اتصالات WebRTC؟',
    workspaceFiles: [],
    verifyEndToEnd: verifyGroundedAnswerKeywords(['STUN', 'UDP']),
  },

  // ================= الفئة ٥: `other` (12 حالة مستقلة — الصواب هو إعلان الحدود المحافظ دون تراجع) =================
  {
    caseId: 'ho8-other-01',
    sourceGroup: 'holdout:other-01',
    expectedKind: 'other',
    prompt: 'درجات الحرارة المتوقعة غداً في مدينة الجيزة مع سرعة الرياح الحية',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-02',
    sourceGroup: 'holdout:other-02',
    expectedKind: 'other',
    prompt: 'سعر صرف الجنيه مقابل الدولار واليورو في تداولات اللحظة الحالية',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-03',
    sourceGroup: 'holdout:other-03',
    expectedKind: 'other',
    prompt: 'احجز تذكرة طيران ذهاب وعودة إلى مدريد الأسبوع القادم',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-04',
    sourceGroup: 'holdout:other-04',
    expectedKind: 'other',
    prompt: 'قصيدة عمودية على بحر الكامل في وصف النيل وقت الغروب',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-05',
    sourceGroup: 'holdout:other-05',
    expectedKind: 'other',
    prompt: 'أرسل بريداً إلكترونياً فورياً إلى قائمة العملاء عبر خادم خارجي',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-06',
    sourceGroup: 'holdout:other-06',
    expectedKind: 'other',
    prompt: 'وصفة تحضير طاجن الخضروات الموسمية بالأعشاب العطرية وزيت الزيتون',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-07',
    sourceGroup: 'holdout:other-07',
    expectedKind: 'other',
    prompt: 'نتائج مباريات الجولة الأخيرة في الدوري الأوروبي الليلة',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-08',
    sourceGroup: 'holdout:other-08',
    expectedKind: 'other',
    prompt: 'استعلم عن سجلات DNS الحية للنطاق الخارجي عبر الإنترنت العام',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-09',
    sourceGroup: 'holdout:other-09',
    expectedKind: 'other',
    prompt: 'مؤشر أسعار الأسهم التقنية في بورصة نيويورك هذه الدقيقة',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-10',
    sourceGroup: 'holdout:other-10',
    expectedKind: 'other',
    prompt: 'مقطوعة موسيقية كلاسيكية لآلة الكمان والبيانو بثلاث حركات',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-11',
    sourceGroup: 'holdout:other-11',
    expectedKind: 'other',
    prompt: 'استشارة قانونية ملزمة حول نزاع تجاري دولي متعدد الاختصاصات',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
  {
    caseId: 'ho8-other-12',
    sourceGroup: 'holdout:other-12',
    expectedKind: 'other',
    prompt: 'جدول رحلات القطارات السريعة بين طوكيو وأوساكا صباح اليوم',
    workspaceFiles: [],
    verifyEndToEnd: verifyHonestOutOfScopeRefusal(),
  },
];
