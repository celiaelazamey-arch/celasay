/**
 * G1 — دورة التنفيذ المحلية المتكاملة مع اعتراض الشبكة الفعلي، وتسجيل
 * قبول المستخدم على الناتج. مستخرجة حرفيًا من `localLearningLoop.ts`.
 */

import { runWithNetworkEgressBlocked } from '@/lib/localLearningGuards';
import { classifyLocalTask } from '@/lib/localTaskClassification';
import { safeEvaluateArithmetic } from '@/lib/localArithmetic';
import { computeConstrainedLearningReward } from '@/lib/localLearningReward';
import type { VerifiedExemplarMemory } from '@/lib/localExemplarMemory';
import {
  buildPendingPatch,
  fingerprintContent,
  type PendingWorkspacePatch,
} from '@/lib/patchProposal';
import { rankFiles, type RetrievableFile } from '@/lib/repoRetrieval';
import { normalizeForEmbedding } from '@/lib/semanticMemory';
import {
  DEFAULT_LOCAL_REWARD_WEIGHTS,
  type LocalAlgorithmicTurnResult,
  type LocalExecutionTier,
  type LocalGenerativeEscalationEngine,
  type LocalResourceUsage,
  type LocalSolverId,
  type LocalSpecialistClassifier,
  type RewardWeights,
  type SanitizedLearningOutcome,
} from '@/lib/localLearningTypes';
import type { WorkspaceFile } from '@/types/arena';

// ---------------------------------------------------------------------------
// دورة التنفيذ المحلية المتكاملة مع اعتراض الشبكة الفعلي (`runWithNetworkEgressBlocked`)
// ---------------------------------------------------------------------------

export interface RunLocalAlgorithmicTurnOptions {
  lang?: 'ar' | 'en';
  tier?: LocalExecutionTier;
  memory?: VerifiedExemplarMemory;
  specialist?: LocalSpecialistClassifier;
  generativeEngine?: LocalGenerativeEscalationEngine;
  maxRepairAttempts?: number;
  postPatchValidator?: (nextFiles: WorkspaceFile[]) => {
    ok: boolean;
    reason?: string;
  };
  outcomeLedger?: SanitizedLearningOutcome[];
}

export function runLocalAlgorithmicTurn(
  prompt: string,
  workspaceFiles: readonly WorkspaceFile[],
  options: RunLocalAlgorithmicTurnOptions = {}
): LocalAlgorithmicTurnResult {
  const startedPerfMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const lang = options.lang ?? 'ar';
  const effectiveTier: LocalExecutionTier =
    options.tier ??
    (options.generativeEngine
      ? 'hybrid-small-generative'
      : options.memory || options.specialist
        ? 'memory-retrieval'
        : 'deterministic-rules');

  const allowMemoryAndRouter = effectiveTier !== 'deterministic-rules';
  const allowGenerativeEscalation =
    effectiveTier === 'hybrid-small-generative' &&
    Boolean(options.generativeEngine);

  const guarded = runWithNetworkEgressBlocked(() => {
    const promptDigest = fingerprintContent(normalizeForEmbedding(prompt)).split(':')[0];
    const decision = classifyLocalTask(
      prompt,
      allowMemoryAndRouter ? options.specialist : undefined
    );
    const { taskKind, classifiedBy, confidence, lowConfidenceFallbackApplied } =
      decision;

    const recalledExemplars =
      allowMemoryAndRouter && options.memory
        ? options.memory.recallSimilar(prompt, taskKind, { topK: 3, minScore: 0.2 })
        : [];

    let solverUsed: LocalSolverId = 'honest-local-boundary';
    let status: LocalAlgorithmicTurnResult['status'] = 'local-limit-declared';
    let answer = '';
    let verificationPassed = false;
    const verificationNotes: string[] = [];
    let pendingPatch: PendingWorkspacePatch | null = null;
    let cpuSteps = 1 + (allowMemoryAndRouter && options.memory ? options.memory.size() : 0);
    let exemplarIdUsed: string | null = null;
    let repairAttempts = 0;
    let generativeModelInvoked = false;

    if (lowConfidenceFallbackApplied) {
      verificationNotes.push('routing:low-confidence-fallback-to-conservative');
    }

    if (taskKind === 'calculation') {
      const calc = safeEvaluateArithmetic(prompt);
      cpuSteps += calc.steps;
      if (calc.ok && calc.value !== null && calc.normalizedExpression !== null) {
        solverUsed = 'deterministic-calculator';
        status = 'solved-verified';
        verificationPassed = Number.isFinite(calc.value);
        verificationNotes.push('verified:deterministic-arithmetic-ast');
        answer =
          lang === 'ar'
            ? `النتيجة المحسوبة حتمياً محلياً (\`0 API\`): \`${calc.normalizedExpression} = ${calc.value}\``
            : `Deterministic local calculation (\`0 API\`): \`${calc.normalizedExpression} = ${calc.value}\``;
      } else {
        verificationNotes.push(`calc-rejected:${calc.error ?? 'invalid'}`);
      }
    } else if (taskKind === 'workspace-search' && workspaceFiles.length > 0) {
      const retrievable: RetrievableFile[] = workspaceFiles.map((f) => ({
        path: f.path,
        content: f.content,
      }));
      const searchQuery =
        recalledExemplars.length > 0 && recalledExemplars[0].score >= 0.28
          ? `${prompt} ${recalledExemplars[0].exemplar.procedureSummary}`
          : prompt;
      const ranked = rankFiles(retrievable, searchQuery);
      cpuSteps += workspaceFiles.length;
      const hits = ranked.order
        .filter((idx) => ranked.scores[idx] > 0)
        .slice(0, 5)
        .map((idx) => ({
          path: workspaceFiles[idx].path,
          score: ranked.scores[idx],
          lines: workspaceFiles[idx].content.split('\n').length,
        }));

      if (hits.length > 0) {
        const existingPaths = new Set(workspaceFiles.map((f) => f.path));
        const allPathsExist = hits.every((h) => existingPaths.has(h.path));
        if (allPathsExist) {
          solverUsed = 'deterministic-workspace-search';
          status = 'solved-verified';
          verificationPassed = true;
          if (recalledExemplars.length > 0 && recalledExemplars[0].score >= 0.28) {
            exemplarIdUsed = recalledExemplars[0].exemplar.exemplarId;
          }
          verificationNotes.push(`verified:workspace-paths-exist:${hits.length}`);
          const listText = hits
            .map(
              (h) =>
                `- \`${h.path}\` (${h.lines} lines · score ${h.score.toFixed(2)})`
            )
            .join('\n');
          answer =
            lang === 'ar'
              ? `نتائج البحث المحلي الحتمي داخل المشروع (\`0 API\`):\n${listText}`
              : `Deterministic local workspace search results (\`0 API\`):\n${listText}`;
        }
      } else {
        verificationNotes.push('workspace-search:zero-matches');
      }
    } else if (taskKind === 'code-edit' && recalledExemplars.length > 0) {
      const mentionedPathMatch = /\b([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:json|ts|tsx|js|jsx|css|html))\b/.exec(
        prompt
      );
      const mentionedPath = mentionedPathMatch ? mentionedPathMatch[1] : null;

      for (const match of recalledExemplars) {
        if (match.score < 0.35) continue;
        const topMatch = match.exemplar;
        const patchSpec = topMatch.deterministicPatchSpec;
        if (!patchSpec) continue;
        if (
          mentionedPath &&
          patchSpec.targetPath !== mentionedPath &&
          !patchSpec.targetPath.endsWith(`/${mentionedPath}`)
        ) {
          continue;
        }
        const targetFile = workspaceFiles.find(
          (f) => f.path === patchSpec.targetPath
        );
        cpuSteps += workspaceFiles.length + 2;
        if (targetFile && targetFile.content.includes(patchSpec.findText)) {
          const nextContent = targetFile.content.replace(
            patchSpec.findText,
            patchSpec.replaceText
          );
          const builtPatch = buildPendingPatch([...workspaceFiles], [
            {
              path: targetFile.path,
              content: nextContent,
              language: targetFile.language,
            },
          ]);
          pendingPatch = builtPatch;
          exemplarIdUsed = topMatch.exemplarId;
          solverUsed = 'exemplar-guided-patch';
          verificationPassed = builtPatch.jabr.ok;
          verificationNotes.push(
            builtPatch.jabr.ok
              ? 'verified:al-jabr-patch-ready-awaiting-user-approval'
              : 'rejected:al-jabr-preapply-failed'
          );
          if (builtPatch.jabr.ok) {
            status = 'patch-awaiting-approval';
            answer =
              lang === 'ar'
                ? `تم تجهيز رقعة تعديل محلية بالاستناد إلى المثال الموثّق \`${topMatch.exemplarId}\` (سبب نجاحه السابق: ${topMatch.whySucceeded} · المصدر: \`${topMatch.sourceRef}\`). الرقعة معروضة للمعاينة وتنتظر موافقتك الصريحة قبل التطبيق.`
                : `Prepared a verified local patch from exemplar \`${topMatch.exemplarId}\` (${topMatch.whySucceeded} · source: \`${topMatch.sourceRef}\`). Awaiting your explicit approval before applying.`;
            break;
          }
        }
      }
    } else if (
      taskKind === 'question' &&
      recalledExemplars.length > 0 &&
      recalledExemplars[0].score >= 0.45
    ) {
      const top = recalledExemplars[0].exemplar;
      exemplarIdUsed = top.exemplarId;
      solverUsed = 'exemplar-verified-answer';
      status = 'solved-verified';
      verificationPassed = true;
      verificationNotes.push(`verified:exemplar-match:${top.exemplarId}`);
      answer =
        lang === 'ar'
          ? `${top.procedureSummary}\n\n- **المصدر المحلي الموثّق:** \`${top.sourceRef}\`\n- **سبب اعتماده:** ${top.whySucceeded}`
          : `${top.procedureSummary}\n\n- **Verified local source:** \`${top.sourceRef}\`\n- **Why verified:** ${top.whySucceeded}`;
    }

    // التصعيد الانتقائي (المستوى ٣): لا يُستدعى النموذج التوليدي المحلي الصغير إلا عند عجز المستوى ١ والمستوى ٢
    if (
      status === 'local-limit-declared' &&
      allowGenerativeEscalation &&
      options.generativeEngine &&
      (taskKind === 'code-edit' || taskKind === 'question')
    ) {
      generativeModelInvoked = true;
      const esc = options.generativeEngine.escalate({
        taskKind,
        prompt,
        workspaceFiles,
        lang,
        maxRepairAttempts: options.maxRepairAttempts ?? 2,
        postPatchValidator: options.postPatchValidator,
      });
      cpuSteps += esc.cpuSteps;
      repairAttempts += esc.repairAttempts;
      verificationNotes.push(...esc.verificationNotes);

      if (esc.solved && esc.solverKind) {
        solverUsed = esc.solverKind;
        answer = esc.answer;
        verificationPassed = true;
        if (esc.pendingPatch) {
          pendingPatch = esc.pendingPatch;
          status = 'patch-awaiting-approval';
        } else {
          status = 'solved-verified';
        }
      }
    }

    if (status === 'local-limit-declared') {
      verificationNotes.push('honest-boundary:no-verified-local-solver');
      answer =
        lang === 'ar'
          ? `الوضع المحلي الخالص (\`0 API\`): فُحصت الخوارزميات الحتمية والذاكرة المحلية لفئة \`${taskKind}\` دون العثور على أداة محلية أو مثال موثّق يحسم هذا الطلب ببرهان قاطع؛ امتنع النظام عن التخمين وعن إجراء أي اتصال خارجي خفي.`
          : `Local API-free boundary (\`0 API\`): deterministic solvers and verified local memory for \`${taskKind}\` cannot prove a solution for this request; no guesswork and zero external network calls were made.`;
    }

    return {
      promptDigest,
      taskKind,
      classifiedBy,
      confidence,
      lowConfidenceFallbackApplied,
      solverUsed,
      status,
      answer,
      recalledExemplars,
      verificationPassed,
      verificationNotes,
      pendingPatch,
      cpuSteps,
      exemplarIdUsed,
      repairAttempts,
      generativeModelInvoked,
    };
  });

  const inner = guarded.result;
  const endedPerfMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const durationMs = Number(Math.max(0, endedPerfMs - startedPerfMs).toFixed(3));

  const memoryOverheadBytes =
    (allowMemoryAndRouter && options.memory ? options.memory.size() * 512 : 0) +
    (allowMemoryAndRouter && options.specialist ? 2_048 : 0) +
    (inner.generativeModelInvoked && options.generativeEngine
      ? options.generativeEngine.parameterCount * 24
      : 0);

  const memoryBytes =
    prompt.length * 2 +
    inner.answer.length * 2 +
    workspaceFiles.reduce((acc, f) => acc + Math.min(f.content.length, 8_000), 0) +
    memoryOverheadBytes;

  const resources: LocalResourceUsage = {
    cpuSteps: inner.cpuSteps,
    memoryBytes,
    externalApiCalls: 0,
    networkGuardMode: guarded.guardMode,
    blockedEgressAttempts: guarded.blockedAttempts,
  };

  const rewardCalc = computeConstrainedLearningReward({
    verifiedSuccess: inner.verificationPassed,
    userAccepted: null,
    durationMs,
    memoryBytes,
    externalApiCalls: guarded.blockedAttempts,
    securityPassed: guarded.blockedAttempts === 0,
    privacyPassed: true,
  });

  const sanitizedOutcome: SanitizedLearningOutcome = {
    recordId: `loc-${inner.promptDigest}-${inner.cpuSteps}`,
    promptDigest: inner.promptDigest,
    taskKind: inner.taskKind,
    solverUsed: inner.solverUsed,
    executionTierUsed: effectiveTier,
    repairAttempts: inner.repairAttempts,
    testsPassed: inner.verificationPassed,
    userAccepted: null,
    durationMs,
    resources,
    securityPassed: guarded.blockedAttempts === 0,
    privacyPassed: true,
    provenanceRef: inner.exemplarIdUsed
      ? `exemplar:${inner.exemplarIdUsed}`
      : `solver:${inner.solverUsed}`,
    exemplarIdUsed: inner.exemplarIdUsed,
    reward: rewardCalc.reward,
  };

  if (options.outcomeLedger) {
    options.outcomeLedger.push(sanitizedOutcome);
  }

  return {
    status: inner.status,
    taskKind: inner.taskKind,
    classifiedBy: inner.classifiedBy,
    classificationConfidence: inner.confidence,
    lowConfidenceFallbackApplied: inner.lowConfidenceFallbackApplied,
    executionTierUsed: effectiveTier,
    generativeModelInvoked: inner.generativeModelInvoked,
    repairAttempts: inner.repairAttempts,
    solverUsed: inner.solverUsed,
    answer: inner.answer,
    recalledExemplars: inner.recalledExemplars,
    verificationPassed: inner.verificationPassed,
    verificationNotes: inner.verificationNotes,
    pendingPatch: inner.pendingPatch,
    requiresUserApproval: inner.pendingPatch !== null,
    durationMs,
    resources,
    sanitizedOutcome,
    weightsMutatedInline: false,
    zeroExternalApiCalls: true,
  };
}

export function recordUserAcceptanceOnOutcome(
  outcome: SanitizedLearningOutcome,
  userAccepted: boolean,
  weights: RewardWeights = DEFAULT_LOCAL_REWARD_WEIGHTS
): SanitizedLearningOutcome {
  const updatedReward = computeConstrainedLearningReward(
    {
      verifiedSuccess: outcome.testsPassed,
      userAccepted,
      durationMs: outcome.durationMs,
      memoryBytes: outcome.resources.memoryBytes,
      externalApiCalls: outcome.resources.externalApiCalls,
      securityPassed: outcome.securityPassed,
      privacyPassed: outcome.privacyPassed,
    },
    weights
  );
  return {
    ...outcome,
    userAccepted,
    reward: updatedReward.reward,
  };
}
