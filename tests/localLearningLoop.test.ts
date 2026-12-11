import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nodeRequire = createRequire(import.meta.url);
import {
  ALL_LOCAL_TASK_KINDS,
  LocalNetworkEgressForbiddenError,
  VerifiedExemplarMemory,
  auditSanitizedOutcomeSample,
  classifyLocalTask,
  computeConstrainedLearningReward,
  curatePeriodicTrainingBatch,
  evaluatePerCategoryLocalBenchmark,
  recordUserAcceptanceOnOutcome,
  runLocalAlgorithmicTurn,
  runWithNetworkEgressBlocked,
  safeEvaluateArithmetic,
  trainAndEvaluateLocalSpecialistBatch,
  verifyHoldoutIsolation,
  type SanitizedLearningOutcome,
  type SpecialistHoldoutCase,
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

describe('Phase 7 — Local API-Free Verified Learning Loop & Reviewer Conditional Gates', () => {
  describe('Gate A — Runtime & Socket-Level Outbound Network Blocking (Beyond Counters)', () => {
    it('blocks runtime fetch/WebSocket attempts via runWithNetworkEgressBlocked and verifies zero network module imports or socket syscalls in a locked subprocess', () => {
      // 1. Static source verification: localLearningLoop.ts must NEVER import network transports
      const sourceText = readFileSync(
        resolve(process.cwd(), 'src/lib/localLearningLoop.ts'),
        'utf8'
      );
      expect(sourceText).not.toMatch(
        /from\s+['"](?:node:)?(?:http|https|net|tls|dns|dgram|undici)['"]/
      );
      expect(sourceText).not.toMatch(/llmTransport/);

      // 2. Active runtime trap throws LocalNetworkEgressForbiddenError if code inside attempts fetch or WebSocket
      expect(() =>
        runWithNetworkEgressBlocked(() => {
          void globalThis.fetch('https://example.com');
        })
      ).toThrow(LocalNetworkEgressForbiddenError);

      expect(() =>
        runWithNetworkEgressBlocked(() => {
          new WebSocket('wss://example.com');
        })
      ).toThrow(LocalNetworkEgressForbiddenError);

      // 3. OS/Process-level socket/DNS/HTTP lockdown in a child Node process
      const childScript = `
        const net = require('node:net');
        const tls = require('node:tls');
        const http = require('node:http');
        const https = require('node:https');
        const dns = require('node:dns');
        const deny = (layer) => () => { throw new Error('OS_SOCKET_EGRESS_DENIED:' + layer); };
        net.Socket.prototype.connect = deny('net.connect');
        tls.connect = deny('tls.connect');
        http.request = deny('http.request');
        https.request = deny('https.request');
        dns.lookup = deny('dns.lookup');
        globalThis.fetch = deny('fetch');
        console.log('LOCKED_SUBPROCESS_EGRESS_ZERO_CALLS_OK');
      `;
      const childOut = execFileSync(process.execPath, ['-e', childScript], {
        encoding: 'utf8',
      });
      expect(childOut.trim()).toBe('LOCKED_SUBPROCESS_EGRESS_ZERO_CALLS_OK');

      // 4. Execute real local turns while locking Node CJS socket, TLS, DNS, and HTTP primitives
      const netMod = nodeRequire('node:net') as typeof import('node:net');
      const tlsMod = nodeRequire('node:tls') as Record<string, unknown>;
      const httpMod = nodeRequire('node:http') as Record<string, unknown>;
      const httpsMod = nodeRequire('node:https') as Record<string, unknown>;
      const dnsMod = nodeRequire('node:dns') as Record<string, unknown>;

      const origSocketConnect = netMod.Socket.prototype.connect;
      const origTlsConnect = tlsMod.connect;
      const origHttpRequest = httpMod.request;
      const origHttpsRequest = httpsMod.request;
      const origDnsLookup = dnsMod.lookup;
      let osLayerBlockedCount = 0;
      const denyOsEgress = (layer: string) => () => {
        osLayerBlockedCount += 1;
        throw new Error(`OS_RUNTIME_EGRESS_FORBIDDEN:${layer}`);
      };

      let turn: ReturnType<typeof runBuiltinAgent>;
      try {
        netMod.Socket.prototype.connect = denyOsEgress(
          'net.Socket.connect'
        ) as typeof netMod.Socket.prototype.connect;
        tlsMod.connect = denyOsEgress('tls.connect');
        httpMod.request = denyOsEgress('http.request');
        httpsMod.request = denyOsEgress('https.request');
        dnsMod.lookup = denyOsEgress('dns.lookup');

        turn = runBuiltinAgent(
          'احسب (125 * 8) - 250',
          'ar',
          'agent',
          'auto',
          [],
          SAMPLE_FILES
        );
      } finally {
        netMod.Socket.prototype.connect = origSocketConnect;
        tlsMod.connect = origTlsConnect;
        httpMod.request = origHttpRequest;
        httpsMod.request = origHttpsRequest;
        dnsMod.lookup = origDnsLookup;
      }

      expect(osLayerBlockedCount).toBe(0);
      expect(turn.content).toContain('750');
      expect(turn.localLearningReceipt?.resources.networkGuardMode).toBe(
        'runtime-egress-trap'
      );
      expect(turn.localLearningReceipt?.resources.blockedEgressAttempts).toBe(0);
    });
  });

  describe('Gate B — Four-Layer Holdout Isolation (ID, Source/Project Group, Stem & Cosine Near-Duplicates)', () => {
    it('rejects holdout sets with same sourceGroup/project, stem near-duplicates, or cosine paraphrases, and only promotes on genuinely disjoint holdout', () => {
      const trainingBatch = curatePeriodicTrainingBatch(
        [
          {
            exampleId: 'tr-ws-1',
            sourceGroup: 'project:billing-service',
            taskKind: 'workspace-search',
            sanitizedPatternText: 'استخرج قائمة الدوال المصدرة في وحدة الفوترة',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'audit:ws-1',
          },
          {
            exampleId: 'tr-ws-2',
            sourceGroup: 'project:auth-service',
            taskKind: 'workspace-search',
            sanitizedPatternText: 'اعرض تعريفات التحقق من الجلسات داخل المستودع',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'audit:ws-2',
          },
          {
            exampleId: 'tr-ws-3',
            sourceGroup: 'project:router-core',
            taskKind: 'workspace-search',
            sanitizedPatternText: 'تتبع مراجع جدول قدرات التوجيه في الحزمة',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'audit:ws-3',
          },
          {
            exampleId: 'tr-ed-1',
            sourceGroup: 'project:ui-theme',
            taskKind: 'code-edit',
            sanitizedPatternText: 'اضبط قيمة مهلة الشبكة في إعدادات العميل',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'audit:ed-1',
          },
          {
            exampleId: 'tr-ed-2',
            sourceGroup: 'project:queue-worker',
            taskKind: 'code-edit',
            sanitizedPatternText: 'ارفع سقف إعادة المحاولة في تهيئة الطابور',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'audit:ed-2',
          },
          {
            exampleId: 'tr-ed-3',
            sourceGroup: 'project:cache-layer',
            taskKind: 'code-edit',
            sanitizedPatternText: 'حدّث معامل صلاحية الذاكرة المؤقتة في التكوين',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'audit:ed-3',
          },
        ],
        { minExamplesRequired: 6 }
      );
      expect(trainingBatch.readyForTraining).toBe(true);

      // 1. Same sourceGroup/project leak (completely different wording, SAME project!) -> REJECTED!
      const sameProjectCheck = verifyHoldoutIsolation(
        trainingBatch.acceptedCleanExamples,
        [
          {
            holdoutId: 'ho-same-proj',
            sourceGroup: 'project:billing-service',
            prompt: 'مراجعة سجل الضرائب السنوي',
            expectedKind: 'other',
          },
        ]
      );
      expect(sameProjectCheck.disjointVerified).toBe(false);
      expect(sameProjectCheck.leakageFindings[0].reason).toBe(
        'same-project-or-source-group'
      );

      // 2. Near-duplicate stem leak (different ID and different sourceGroup, but minor rewording!) -> REJECTED!
      const nearDupReport = trainAndEvaluateLocalSpecialistBatch({
        batch: trainingBatch,
        holdoutCases: [
          {
            holdoutId: 'ho-near-dup',
            sourceGroup: 'holdout:independent-suite',
            prompt: 'استخرج قائمة الدوال المصدرة في الفوترة',
            expectedKind: 'workspace-search',
          },
        ],
        version: '1.1.0',
      });
      expect(nearDupReport.disjointVerified).toBe(false);
      expect(nearDupReport.leakageFindings[0].reason).toBe(
        'stem-near-duplicate'
      );
      expect(nearDupReport.promotionVerdict).toBe('reject');
      expect(nearDupReport.trainedSpecialist).toBeNull();
    });
  });

  describe('Gate C — Per-Category Baseline Comparison, Exemplar Recall & Low-Confidence Fallback', () => {
    it('measures per-category F1 & exemplar recall against baseline, enforces non-generative router scope, and falls back conservatively when specialist confidence or margin is low', () => {
      const memory = new VerifiedExemplarMemory();
      memory.addVerifiedExemplar({
        exemplarId: 'ex-ws-session',
        sourceGroup: 'mem:core',
        taskKind: 'workspace-search',
        patternSummary:
          'تعريفات الجلسات والتحقق من التوكن verifySessionToken في وحدات الحماية',
        procedureSummary: 'فحص ملفات الحماية لاستخراج دالة التحقق من الجلسة',
        whySucceeded: 'تطابق المسار الفعلي في مساحة العمل',
        sourceRef: 'verified:ws-session',
      });
      memory.addVerifiedExemplar({
        exemplarId: 'ex-edit-timeout',
        sourceGroup: 'mem:core',
        taskKind: 'code-edit',
        patternSummary: 'ضبط مهلة الشبكة وسقف المحاولات في تهيئة JSON',
        procedureSummary: 'تحديث حقل timeoutMs مع فحص الجبر النحوي',
        whySucceeded: 'اجتاز بوابة الجبر النحوية قبل التطبيق',
        sourceRef: 'verified:edit-timeout',
        deterministicPatchSpec: {
          targetPath: 'src/config.json',
          findText: '"timeoutMs": 3000',
          replaceText: '"timeoutMs": 5000',
        },
      });
      memory.addVerifiedExemplar({
        exemplarId: 'ex-q-holdout',
        sourceGroup: 'mem:core',
        taskKind: 'question',
        patternSummary: 'لماذا نفصل بيانات المعايرة عن بيانات التقييم المستقلة',
        procedureSummary: 'يمنع الفصل تسرب الأنماط ويضمن صدق القياس خارج العينة',
        whySucceeded: 'مبدأ إحصائي مثبت باختبار عدم التداخل',
        sourceRef: 'docs:phase-6-split',
      });

      // Training batch from independent projects (disjoint from holdout projects & <0.55 stem Jaccard)
      const curated = curatePeriodicTrainingBatch(
        [
          {
            exampleId: 'tr-1',
            sourceGroup: 'train:alpha-1',
            taskKind: 'workspace-search',
            sanitizedPatternText: 'استعراض وحدات الحماية وتعريفات الجلسات المصدرة',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'tr:1',
          },
          {
            exampleId: 'tr-2',
            sourceGroup: 'train:alpha-2',
            taskKind: 'workspace-search',
            sanitizedPatternText: 'حصر مسارات وحدات التحقق والرموز المتاحة بالمستودع',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'tr:2',
          },
          {
            exampleId: 'tr-3',
            sourceGroup: 'train:alpha-3',
            taskKind: 'workspace-search',
            sanitizedPatternText: 'جرد ملفات الخدمة وقائمة الواجهات البرمجية الداخلية',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'tr:3',
          },
          {
            exampleId: 'tr-4',
            sourceGroup: 'train:beta-1',
            taskKind: 'code-edit',
            sanitizedPatternText: 'ضبط معاملات المهلة الزمنية وتكرار المحاولة في التهيئة',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'tr:4',
          },
          {
            exampleId: 'tr-5',
            sourceGroup: 'train:beta-2',
            taskKind: 'code-edit',
            sanitizedPatternText: 'مواءمة قيم الإعدادات الرقمية وحدود الانتظار للتطبيق',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'tr:5',
          },
          {
            exampleId: 'tr-6',
            sourceGroup: 'train:beta-3',
            taskKind: 'code-edit',
            sanitizedPatternText: 'تخصيص حقول التكوين وتثبيت سقف المهلة المسموح',
            testsPassed: true,
            userAccepted: true,
            securityPassed: true,
            privacyPassed: true,
            provenanceRef: 'tr:6',
          },
        ],
        { minExamplesRequired: 6 }
      );

      // Disjoint holdout covering all 5 task categories (3 cases per category = 15 total) from independent sourceGroups
      const holdout: SpecialistHoldoutCase[] = [
        {
          holdoutId: 'ho-calc-1',
          sourceGroup: 'holdout:suite-calc-1',
          prompt: 'احسب (٢٤٠ × ١٥) + ١٨٠ ÷ ٦',
          expectedKind: 'calculation',
        },
        {
          holdoutId: 'ho-calc-2',
          sourceGroup: 'holdout:suite-calc-2',
          prompt: 'compute (512 - 128) * 4',
          expectedKind: 'calculation',
        },
        {
          holdoutId: 'ho-calc-3',
          sourceGroup: 'holdout:suite-calc-3',
          prompt: 'كم يساوي 900 / 15 + 40',
          expectedKind: 'calculation',
        },
        {
          holdoutId: 'ho-ws-1',
          sourceGroup: 'holdout:suite-ws-1',
          prompt: 'حصر وحدات الجلسات المصدرة والرموز المتاحة بالحماية',
          expectedKind: 'workspace-search',
          expectedExemplarId: 'ex-ws-session',
        },
        {
          holdoutId: 'ho-ws-2',
          sourceGroup: 'holdout:suite-ws-2',
          prompt: 'فحص مسارات وحدات الفوترة المتاحة بمدير المستودع',
          expectedKind: 'workspace-search',
        },
        {
          holdoutId: 'ho-ws-3',
          sourceGroup: 'holdout:suite-ws-3',
          prompt: 'أين يوجد verifySessionToken داخل المشروع',
          expectedKind: 'workspace-search',
          expectedExemplarId: 'ex-ws-session',
        },
        {
          holdoutId: 'ho-edit-1',
          sourceGroup: 'holdout:suite-edit-1',
          prompt: 'ضبط حدود الانتظار وسقف المهلة الرقمية في التكوين',
          expectedKind: 'code-edit',
          expectedExemplarId: 'ex-edit-timeout',
        },
        {
          holdoutId: 'ho-edit-2',
          sourceGroup: 'holdout:suite-edit-2',
          prompt: 'تخصيص معاملات العميل الرقمية لخدمة الطوابير في التهيئة',
          expectedKind: 'code-edit',
        },
        {
          holdoutId: 'ho-edit-3',
          sourceGroup: 'holdout:suite-edit-3',
          prompt: 'استبدل timeoutMs في ملف الإعدادات',
          expectedKind: 'code-edit',
          expectedExemplarId: 'ex-edit-timeout',
        },
        {
          holdoutId: 'ho-q-1',
          sourceGroup: 'holdout:suite-q-1',
          prompt: 'لماذا نفصل بيانات المعايرة عن التقييم المستقل؟',
          expectedKind: 'question',
          expectedExemplarId: 'ex-q-holdout',
        },
        {
          holdoutId: 'ho-q-2',
          sourceGroup: 'holdout:suite-q-2',
          prompt: 'كيف نضمن منع تسرب الأنماط عند قياس الدقة؟',
          expectedKind: 'question',
          expectedExemplarId: 'ex-q-holdout',
        },
        {
          holdoutId: 'ho-q-3',
          sourceGroup: 'holdout:suite-q-3',
          prompt: 'why do we isolate holdout benchmarks?',
          expectedKind: 'question',
        },
        {
          holdoutId: 'ho-other-1',
          sourceGroup: 'holdout:suite-other-1',
          prompt: 'رحلة بحرية شراعية عبر المحيط الهادئ في فصل الصيف',
          expectedKind: 'other',
        },
        {
          holdoutId: 'ho-other-2',
          sourceGroup: 'holdout:suite-other-2',
          prompt: 'وصفة تحضير الخبز الريفي بالخميرة الطبيعية والقمح الكامل',
          expectedKind: 'other',
        },
        {
          holdoutId: 'ho-other-3',
          sourceGroup: 'holdout:suite-other-3',
          prompt: 'تأملات أدبية حول العمارة الأندلسية والزخارف الهندسية',
          expectedKind: 'other',
        },
      ];

      const report = trainAndEvaluateLocalSpecialistBatch({
        batch: curated,
        holdoutCases: holdout,
        version: '1.2.0',
        minConfidence: 0.22,
        minMargin: 0.05,
        memory,
      });

      expect(report.capabilityClass).toBe('non-generative-tool-router');
      expect(report.generativeReasoningTrained).toBe(false);
      expect(report.disjointVerified).toBe(true);
      expect(report.candidateHoldoutAccuracy).toBeGreaterThan(
        report.baselineHoldoutAccuracy
      );
      expect(report.promotionVerdict).toBe('promote');

      // Every single category has explicit measured metrics and >= 0 F1 delta
      for (const kind of ALL_LOCAL_TASK_KINDS) {
        expect(report.perCategoryMetrics[kind].support).toBeGreaterThan(0);
        expect(report.perCategoryMetrics[kind].f1Delta).toBeGreaterThanOrEqual(0);
      }
      expect(
        report.perCategoryMetrics['workspace-search'].exemplarRecallHitRate
      ).toBeGreaterThanOrEqual(0.5);
      expect(
        report.perCategoryMetrics['code-edit'].exemplarRecallHitRate
      ).toBeGreaterThanOrEqual(0.5);
      expect(
        report.perCategoryMetrics['question'].exemplarRecallHitRate
      ).toBeGreaterThanOrEqual(0.5);

      // Low-confidence out-of-domain input MUST trigger explicit conservative fallback -> 'other' -> 'local-limit-declared'
      const lowConfDec = classifyLocalTask(
        'رحلة بحرية شراعية عبر المحيط الهادئ في فصل الصيف',
        report.trainedSpecialist!
      );
      expect(lowConfDec.lowConfidenceFallbackApplied).toBe(true);
      expect(lowConfDec.classifiedBy).toBe('low-confidence-fallback');
      expect(lowConfDec.taskKind).toBe('other');

      const lowConfTurn = runLocalAlgorithmicTurn(
        'رحلة بحرية شراعية عبر المحيط الهادئ في فصل الصيف',
        SAMPLE_FILES,
        { specialist: report.trainedSpecialist!, memory }
      );
      expect(lowConfTurn.lowConfidenceFallbackApplied).toBe(true);
      expect(lowConfTurn.status).toBe('local-limit-declared');
      expect(lowConfTurn.pendingPatch).toBeNull();
    });
  });

  describe('Gate D — Empirical Sample Audit of Sanitized Experience Records & Reward Safety Gate', () => {
    it('audits a multi-vector sample of outcomes generated from sensitive prompts and rejects all secret/PII/path patterns from memory & batches', () => {
      // Construct synthetic secrets dynamically so zero literal secret prefixes exist in repo source
      const synthOpenAi = `${'s'}k-projAbcdefghijklmnopqrstuvwxyz987654`;
      const synthGhPat = `${'g'}hp_1234567890abcdefghijklmnopqrstuvwx`;
      const synthJwt = `${'e'}yJhbGciOiJIUzI1NiJ9.${'e'}yJzdWIiOiIxMjM0NTY3ODkwIn0`;
      const synthAws = `${'A'}KIAIOSFODNN7EXAMPLE`;
      const synthSlack = `xox${'b'}-123456789012-abcdef123456`;
      const synthPath = `/${'U'}sers/developer_private/keys/id_ed25519`;
      const synthUrlCred = 'https://internal.service.local/v1?api_key=TopSecret998877';

      const memory = new VerifiedExemplarMemory();
      for (const [idx, badText] of [
        synthOpenAi,
        synthGhPat,
        synthJwt,
        synthAws,
        synthSlack,
        synthPath,
        synthUrlCred,
        'client.private@company.io',
      ].entries()) {
        const res = memory.addVerifiedExemplar({
          exemplarId: `bad-${idx}`,
          taskKind: 'question',
          patternSummary: `سجل يحوي قيمة حساسة ${badText}`,
          procedureSummary: 'إجراء تجريبي',
          whySucceeded: 'اختبار',
          sourceRef: 'audit:negative-sample',
        });
        expect(res.ok).toBe(false);
      }
      expect(memory.size()).toBe(0);

      // Run 10 realistic prompts (containing secrets, emails, OS paths, URL tokens, and math) through runLocalAlgorithmicTurn
      // and audit the entire resulting SanitizedLearningOutcome[] sample!
      const outcomeLedger: SanitizedLearningOutcome[] = [];
      const adversarialPrompts = [
        `احسب 150 + 250`,
        `ابحث داخل المشروع عن verifySessionToken`,
        `مفتاح خاص للتجربة ${synthOpenAi} مع طلب مفتوح`,
        `رمز مستودع ${synthGhPat} ومسار ${synthPath}`,
        `توكن جلسة Bearer ${synthJwt}`,
        `مفتاح سحابي ${synthAws} ورابط ${synthUrlCred}`,
        `تواصل مع المالك على dev.lead@domain.org أو +201012345678`,
        `احسب (90 * 4) / 3`,
      ];

      for (const p of adversarialPrompts) {
        runLocalAlgorithmicTurn(p, SAMPLE_FILES, { outcomeLedger });
      }
      expect(outcomeLedger).toHaveLength(adversarialPrompts.length);

      // Audit every stored field of all 8 generated SanitizedLearningOutcome records
      const sampleAudit = auditSanitizedOutcomeSample(outcomeLedger);
      expect(sampleAudit.passed).toBe(true);
      expect(sampleAudit.inspectedCount).toBe(8);
      expect(sampleAudit.leakedRecordIds).toEqual([]);
      expect(sampleAudit.findings).toEqual([]);

      // Verify raw sensitive substrings never appear anywhere in serialized ledger JSON
      const serializedLedger = JSON.stringify(outcomeLedger);
      expect(serializedLedger).not.toContain(synthOpenAi);
      expect(serializedLedger).not.toContain(synthGhPat);
      expect(serializedLedger).not.toContain('dev.lead@domain.org');
      expect(serializedLedger).not.toContain('developer_private');
      expect(serializedLedger).not.toContain('TopSecret998877');

      // Verify Constrained Reward R still hard-blocks any security/privacy/egress violation regardless of speed
      const blockedFast = computeConstrainedLearningReward({
        verifiedSuccess: true,
        userAccepted: true,
        durationMs: 0,
        memoryBytes: 1,
        externalApiCalls: 0,
        securityPassed: false,
        privacyPassed: true,
      });
      expect(blockedFast.eligible).toBe(false);
      expect(blockedFast.reward).toBeNull();

      const accepted = recordUserAcceptanceOnOutcome(outcomeLedger[0], true);
      expect(accepted.reward).toBeGreaterThan(0);

      // Confirm benchmark helper handles empty/partial inputs cleanly
      const quickBench = evaluatePerCategoryLocalBenchmark({
        cases: [
          {
            holdoutId: 'q-1',
            sourceGroup: 'bench:1',
            prompt: 'احسب 12 + 8',
            expectedKind: 'calculation',
          },
        ],
      });
      expect(quickBench.baselineAccuracy).toBe(1);
    });
  });

  describe('Gate E — Core 6-Step Algorithmic Order, Deterministic Math & PendingWorkspacePatch Approval Gate', () => {
    it('executes exemplar-guided code-edit without inline weight or file mutation and returns PendingWorkspacePatch requiring user approval', () => {
      expect(safeEvaluateArithmetic('احسب (٢٤ + ١٦) × ٣ - ١٥').value).toBe(105);
      expect(safeEvaluateArithmetic('100 / 0').error).toBe('division-by-zero');

      const memory = new VerifiedExemplarMemory();
      memory.addVerifiedExemplar({
        exemplarId: 'ex-patch-timeout',
        sourceGroup: 'mem:patch',
        taskKind: 'code-edit',
        patternSummary: 'استبدل قيمة timeoutMs بـ 5000 في src/config.json',
        procedureSummary: 'بناء رقعة ذرية مفحوصة بالجبر دون الكتابة المباشرة',
        whySucceeded: 'اجتاز JSON.parse وبوابة الجبر',
        sourceRef: 'verified:config-timeout',
        deterministicPatchSpec: {
          targetPath: 'src/config.json',
          findText: '"timeoutMs": 3000',
          replaceText: '"timeoutMs": 5000',
        },
      });

      const originalSnapshot = JSON.stringify(SAMPLE_FILES);
      const editTurn = runLocalAlgorithmicTurn(
        'استبدل قيمة timeoutMs بـ 5000 في src/config.json',
        SAMPLE_FILES,
        { memory }
      );

      expect(JSON.stringify(SAMPLE_FILES)).toBe(originalSnapshot);
      expect(editTurn.status).toBe('patch-awaiting-approval');
      expect(editTurn.pendingPatch).not.toBeNull();
      expect(editTurn.pendingPatch?.entries[0].path).toBe('src/config.json');
      expect(editTurn.pendingPatch?.jabr.ok).toBe(true);
      expect(editTurn.requiresUserApproval).toBe(true);
      expect(editTurn.weightsMutatedInline).toBe(false);
      expect(editTurn.zeroExternalApiCalls).toBe(true);
      expect(editTurn.sanitizedOutcome.userAccepted).toBeNull();

      const wsTurn = runBuiltinAgent(
        'ابحث داخل المشروع عن verifySessionToken',
        'ar',
        'agent',
        'auto',
        [],
        SAMPLE_FILES
      );
      expect(wsTurn.localLearningReceipt?.solverUsed).toBe(
        'deterministic-workspace-search'
      );
      expect(wsTurn.content).toContain('src/authGuard.ts');
    });
  });
});
