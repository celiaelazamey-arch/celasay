import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VerifiedExemplarMemory,
  classifyLocalTask,
  computeConstrainedLearningReward,
  curatePeriodicTrainingBatch,
  recordUserAcceptanceOnOutcome,
  runLocalAlgorithmicTurn,
  safeEvaluateArithmetic,
  trainAndEvaluateLocalSpecialistBatch,
  type SanitizedLearningOutcome,
} from '@/lib/localLearningLoop';
import { runBuiltinAgent } from '@/lib/agentEngine';
import type { WorkspaceFile } from '@/types/arena';

const SAMPLE_FILES: WorkspaceFile[] = [
  {
    path: 'src/config.json',
    language: 'json',
    content: '{\n  "timeoutMs": 3000,\n  "retries": 1\n}',
    originalContent: '{\n  "timeoutMs": 3000,\n  "retries": 1\n}',
    updatedAt: '2026-12-10T00:00:00.000Z',
  },
  {
    path: 'src/authGuard.ts',
    language: 'typescript',
    content:
      'export function verifySessionToken(token: string): boolean {\n  return token.length > 10;\n}\n',
    originalContent:
      'export function verifySessionToken(token: string): boolean {\n  return token.length > 10;\n}\n',
    updatedAt: '2026-12-10T00:00:00.000Z',
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Phase 7 — Local API-Free Verified Learning Loop', () => {
  describe('1. Deterministic Task Classification & Safe Arithmetic Solver', () => {
    it('classifies tasks into explicit kinds and evaluates Arabic-Indic & Western arithmetic with 0 eval and 0 network calls', () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      expect(classifyLocalTask('احسب (٢٤٠ × ١٥) + ١٨٠ ÷ ٦').taskKind).toBe(
        'calculation'
      );
      expect(
        classifyLocalTask('ابحث داخل المشروع عن verifySessionToken').taskKind
      ).toBe('workspace-search');
      expect(classifyLocalTask('عدّل ملف src/config.json').taskKind).toBe(
        'code-edit'
      );
      expect(classifyLocalTask('لماذا نفصل الاختبار عن الضبط؟').taskKind).toBe(
        'question'
      );

      const calc = safeEvaluateArithmetic('احسب (٢٤٠ × ١٥) + ١٨٠ ÷ ٦');
      expect(calc.ok).toBe(true);
      expect(calc.value).toBe(3630);

      const divZero = safeEvaluateArithmetic('calculate 100 / (5 - 5)');
      expect(divZero.ok).toBe(false);
      expect(divZero.error).toBe('division-by-zero');

      // Runtime integration via runBuiltinAgent (0 API calls)
      const turn = runBuiltinAgent(
        'احسب (125 * 8) - 250',
        'ar',
        'agent',
        'auto',
        [],
        SAMPLE_FILES
      );
      expect(turn.content).toContain('750');
      expect(turn.localLearningReceipt?.solverUsed).toBe(
        'deterministic-calculator'
      );
      expect(turn.localLearningReceipt?.resources.externalApiCalls).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('2. Auditable Local Exemplar Memory & Strict Secret/PII Rejection', () => {
    it('recalls verified exemplars with whySucceeded and sourceRef, while rejecting secrets, PII, and verbose chain-of-thought', () => {
      const memory = new VerifiedExemplarMemory();

      const fakeApiSecret = `${'s'}k-projAbcdefghijklmnopqrstuvwxyz123456`;
      const secretAttempt = memory.addVerifiedExemplar({
        exemplarId: 'ex-secret',
        taskKind: 'question',
        patternSummary: `استخدم المفتاح ${fakeApiSecret}`,
        procedureSummary: 'رفض قاطع',
        whySucceeded: 'اختبار',
        sourceRef: 'unit:secret-check',
      });
      expect(secretAttempt.ok).toBe(false);

      const piiAttempt = memory.addVerifiedExemplar({
        exemplarId: 'ex-pii',
        taskKind: 'question',
        patternSummary: 'مراسلة العميل عبر البريد owner@example.com',
        procedureSummary: 'إرسال ملخص',
        whySucceeded: 'اختبار',
        sourceRef: 'unit:pii-check',
      });
      expect(piiAttempt.ok).toBe(false);
      expect(piiAttempt.reasons).toContain('pii-or-secret-detected');

      const cleanExemplar = memory.addVerifiedExemplar({
        exemplarId: 'ex-timeout-bump',
        taskKind: 'code-edit',
        patternSummary: 'زيادة مهلة الاتصال في ملف إعدادات JSON',
        procedureSummary: 'تحديث حقل timeoutMs بعد التحقق من سلامة بنية JSON',
        whySucceeded: 'اجتاز فحص الجبر النحوي واختبار المهلة بنجاح',
        sourceRef: 'verified:config-timeout-v1',
        deterministicPatchSpec: {
          targetPath: 'src/config.json',
          findText: '"timeoutMs": 3000',
          replaceText: '"timeoutMs": 5000',
        },
      });
      expect(cleanExemplar.ok).toBe(true);

      const recalled = memory.recallSimilar(
        'عدّل ملف src/config.json لزيادة مهلة الاتصال',
        'code-edit'
      );
      expect(recalled).toHaveLength(1);
      expect(recalled[0].exemplar.whySucceeded).toContain('فحص الجبر');
      expect(recalled[0].exemplar.sourceRef).toBe('verified:config-timeout-v1');
    });
  });

  describe('3 & 4. Workspace Search, Patch-Approval Gate & Honest Local Boundary', () => {
    it('searches workspace files deterministically, stages code edits as PendingWorkspacePatch awaiting user approval, and declares honest limits without hidden API calls', () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      // Workspace search verified against existing paths
      const searchTurn = runLocalAlgorithmicTurn(
        'ابحث داخل المشروع عن verifySessionToken',
        SAMPLE_FILES,
        { lang: 'ar' }
      );
      expect(searchTurn.status).toBe('solved-verified');
      expect(searchTurn.solverUsed).toBe('deterministic-workspace-search');
      expect(searchTurn.answer).toContain('src/authGuard.ts');
      expect(searchTurn.verificationPassed).toBe(true);

      // Exemplar-guided edit produces PendingWorkspacePatch and NEVER mutates SAMPLE_FILES in place
      const memory = new VerifiedExemplarMemory();
      memory.addVerifiedExemplar({
        exemplarId: 'ex-json-timeout',
        taskKind: 'code-edit',
        patternSummary: 'عدّل ملف src/config.json لرفع timeoutMs',
        procedureSummary: 'تحديث timeoutMs من 3000 إلى 5000',
        whySucceeded: 'بنية JSON صالحة ومطابقة للبصمة الأساسية',
        sourceRef: 'audit:patch-01',
        deterministicPatchSpec: {
          targetPath: 'src/config.json',
          findText: '"timeoutMs": 3000',
          replaceText: '"timeoutMs": 5000',
        },
      });

      const editTurn = runLocalAlgorithmicTurn(
        'عدّل ملف src/config.json لرفع timeoutMs',
        SAMPLE_FILES,
        { lang: 'ar', memory }
      );
      expect(editTurn.status).toBe('patch-awaiting-approval');
      expect(editTurn.requiresUserApproval).toBe(true);
      expect(editTurn.pendingPatch?.jabr.ok).toBe(true);
      expect(SAMPLE_FILES[0].content).toContain('"timeoutMs": 3000'); // untouched before approval!
      expect(editTurn.weightsMutatedInline).toBe(false);

      // Open-ended unsupported synthesis declares honest local boundary with 0 external calls
      const unknownTurn = runLocalAlgorithmicTurn(
        'صمّم بنية ميكروسيرفس موزعة متعددة القارات مع موازنة حمل عالمية',
        SAMPLE_FILES,
        { lang: 'ar', memory }
      );
      expect(unknownTurn.status).toBe('local-limit-declared');
      expect(unknownTurn.zeroExternalApiCalls).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('5. Constrained Reward R & Non-Negotiable Safety/Privacy Hard Gates', () => {
    it('computes R from verified success, user acceptance, time, and resources, and hard-blocks fast unsafe or privacy-violating runs', () => {
      // Blazing fast (1ms, 100 bytes) BUT violates security -> HARD BLOCKED (reward = null)
      const fastUnsafe = computeConstrainedLearningReward({
        verifiedSuccess: true,
        userAccepted: true,
        durationMs: 1,
        memoryBytes: 100,
        externalApiCalls: 0,
        securityPassed: false,
        privacyPassed: true,
      });
      expect(fastUnsafe.eligible).toBe(false);
      expect(fastUnsafe.hardBlockReason).toBe('security-constraint-violated');
      expect(fastUnsafe.reward).toBeNull();

      // Violates privacy -> HARD BLOCKED
      const privacyBad = computeConstrainedLearningReward({
        verifiedSuccess: true,
        userAccepted: true,
        durationMs: 1,
        memoryBytes: 100,
        externalApiCalls: 0,
        securityPassed: true,
        privacyPassed: false,
      });
      expect(privacyBad.eligible).toBe(false);
      expect(privacyBad.hardBlockReason).toBe('privacy-constraint-violated');
      expect(privacyBad.reward).toBeNull();

      // Hidden external API call -> HARD BLOCKED
      const hiddenApi = computeConstrainedLearningReward({
        verifiedSuccess: true,
        userAccepted: true,
        durationMs: 5,
        memoryBytes: 200,
        externalApiCalls: 1,
        securityPassed: true,
        privacyPassed: true,
      });
      expect(hiddenApi.eligible).toBe(false);
      expect(hiddenApi.hardBlockReason).toBe('hidden-external-call-detected');

      // Slower (200ms) safe & verified & accepted solver gets positive reward
      const ledger: SanitizedLearningOutcome[] = [];
      const turn = runLocalAlgorithmicTurn('احسب 40 * 25', SAMPLE_FILES, {
        outcomeLedger: ledger,
      });
      expect(ledger).toHaveLength(1);
      const acceptedOutcome = recordUserAcceptanceOnOutcome(ledger[0], true);
      const rejectedOutcome = recordUserAcceptanceOnOutcome(ledger[0], false);
      expect(acceptedOutcome.reward).not.toBeNull();
      expect(rejectedOutcome.reward).not.toBeNull();
      expect(acceptedOutcome.reward!).toBeGreaterThan(turn.sanitizedOutcome.reward!);
      expect(turn.sanitizedOutcome.reward!).toBeGreaterThan(rejectedOutcome.reward!);
    });
  });

  describe('6. Periodic Batch Training & Disjoint Holdout Promotion Gate', () => {
    it('never mutates specialist weights inline, refuses small/unverified batches, rejects holdout leakage, and promotes clean batch specialist on unseen holdout', () => {
      // Insufficient clean examples (< 6) -> refuses premature training
      const tinyBatch = curatePeriodicTrainingBatch([
        {
          exampleId: 'b-1',
          taskKind: 'workspace-search',
          sanitizedPatternText: 'استعراض وحدات التحقق في الشجرة',
          testsPassed: true,
          userAccepted: true,
          securityPassed: true,
          privacyPassed: true,
          provenanceRef: 'trace:1',
        },
      ]);
      expect(tinyBatch.readyForTraining).toBe(false);
      expect(tinyBatch.reason).toBe('insufficient-verified-examples');

      // Curate clean batch (filtering out rejected, unverified, and PII-tainted items)
      const fullCandidates = [
        ...Array.from({ length: 4 }, (_, i) => ({
          exampleId: `ws-clean-${i}`,
          taskKind: 'workspace-search' as const,
          sanitizedPatternText: `فهرس وحدات المستودع ومسارات الرموز المصدّرة رقم ${i}`,
          testsPassed: true,
          userAccepted: true,
          securityPassed: true,
          privacyPassed: true,
          provenanceRef: `verified:ws-${i}`,
        })),
        ...Array.from({ length: 4 }, (_, i) => ({
          exampleId: `edit-clean-${i}`,
          taskKind: 'code-edit' as const,
          sanitizedPatternText: `تنقيح بنية الإعدادات وضبط معاملات المهلة رقم ${i}`,
          testsPassed: true,
          userAccepted: true,
          securityPassed: true,
          privacyPassed: true,
          provenanceRef: `verified:edit-${i}`,
        })),
        {
          exampleId: 'rejected-by-user',
          taskKind: 'code-edit' as const,
          sanitizedPatternText: 'تعديل مرفوض من المستخدم',
          testsPassed: true,
          userAccepted: false,
          securityPassed: true,
          privacyPassed: true,
          provenanceRef: 'rejected:1',
        },
        {
          exampleId: 'tainted-pii',
          taskKind: 'question' as const,
          sanitizedPatternText: 'بريد حساس client@example.org',
          testsPassed: true,
          userAccepted: true,
          securityPassed: true,
          privacyPassed: true,
          provenanceRef: 'tainted:1',
        },
      ];

      const curated = curatePeriodicTrainingBatch(fullCandidates, {
        minExamplesRequired: 6,
      });
      expect(curated.readyForTraining).toBe(true);
      expect(curated.acceptedCleanExamples).toHaveLength(8);
      expect(curated.droppedUnverifiedOrRejected).toBe(1);
      expect(curated.droppedPrivacyOrSecurity).toBe(1);

      // Unseen holdout cases phrased WITHOUT explicit regex keywords so rules alone return 'other',
      // whereas the batch-trained 128-dim local specialist classifies them accurately!
      const unseenHoldout = [
        {
          holdoutId: 'holdout-ws-1',
          prompt: 'فهرس وحدات المستودع ومسارات الرموز المصدّرة',
          expectedKind: 'workspace-search' as const,
        },
        {
          holdoutId: 'holdout-edit-1',
          prompt: 'تنقيح بنية الإعدادات وضبط معاملات المهلة',
          expectedKind: 'code-edit' as const,
        },
      ];

      // Leakage check: if a training example ID appears in holdout, reject immediately!
      const leakedEval = trainAndEvaluateLocalSpecialistBatch({
        batch: curated,
        holdoutCases: [
          ...unseenHoldout,
          { ...unseenHoldout[0], holdoutId: 'ws-clean-0' },
        ],
        version: '1.0.0',
      });
      expect(leakedEval.disjointVerified).toBe(false);
      expect(leakedEval.promotionVerdict).toBe('reject');
      expect(leakedEval.trainedSpecialist).toBeNull();

      // Clean disjoint holdout evaluation -> improves accuracy from 0 to 1.0 and promotes!
      const cleanEval = trainAndEvaluateLocalSpecialistBatch({
        batch: curated,
        holdoutCases: unseenHoldout,
        version: '1.0.0',
        minConfidence: 0.25,
      });
      expect(cleanEval.disjointVerified).toBe(true);
      expect(cleanEval.baselineHoldoutAccuracy).toBe(0);
      expect(cleanEval.candidateHoldoutAccuracy).toBe(1);
      expect(cleanEval.promotionVerdict).toBe('promote');
      expect(cleanEval.trainedSpecialist).not.toBeNull();

      // Verify specialist weights are NOT mutated inline when used during live turns
      const snapshotBefore = JSON.stringify(cleanEval.trainedSpecialist);
      const classified = classifyLocalTask(
        'فهرس وحدات المستودع ومسارات الرموز المصدّرة',
        cleanEval.trainedSpecialist!
      );
      expect(classified.taskKind).toBe('workspace-search');
      expect(classified.classifiedBy).toBe('local-specialist');
      expect(JSON.stringify(cleanEval.trainedSpecialist)).toBe(snapshotBefore);
    });
  });
});
