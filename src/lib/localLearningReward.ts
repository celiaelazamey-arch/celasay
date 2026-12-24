/**
 * G1 — دالة المكافأة المقيدة بالأمان والخصوصية الإلزاميين.
 * مستخرجة حرفيًا من `localLearningLoop.ts`.
 */

import {
  DEFAULT_LOCAL_REWARD_WEIGHTS,
  type ConstrainedRewardInput,
  type ConstrainedRewardResult,
  type RewardWeights,
} from '@/lib/localLearningTypes';

// ---------------------------------------------------------------------------
// ٥. دالة المكافأة المقيدة بالأمان والخصوصية الإلزاميين
// ---------------------------------------------------------------------------

export function computeConstrainedLearningReward(
  input: ConstrainedRewardInput,
  weights: RewardWeights = DEFAULT_LOCAL_REWARD_WEIGHTS
): ConstrainedRewardResult {
  if (!input.securityPassed) {
    return {
      eligible: false,
      hardBlockReason: 'security-constraint-violated',
      reward: null,
    };
  }
  if (!input.privacyPassed) {
    return {
      eligible: false,
      hardBlockReason: 'privacy-constraint-violated',
      reward: null,
    };
  }
  if (input.externalApiCalls > 0) {
    return {
      eligible: false,
      hardBlockReason: 'hidden-external-call-detected',
      reward: null,
    };
  }

  const sTerm = input.verifiedSuccess ? weights.verifiedSuccessWeight : 0;
  const aTerm =
    input.userAccepted === true
      ? weights.userAcceptedWeight
      : input.userAccepted === false
        ? -weights.userAcceptedWeight
        : 0;
  const normTime = Math.min(
    1,
    Math.max(0, input.durationMs) / Math.max(1, weights.referenceDurationMs)
  );
  const normMem = Math.min(
    1,
    Math.max(0, input.memoryBytes) / Math.max(1, weights.referenceMemoryBytes)
  );

  const reward = Number(
    (
      sTerm +
      aTerm -
      weights.timePenaltyWeight * normTime -
      weights.resourcePenaltyWeight * normMem
    ).toFixed(4)
  );

  return {
    eligible: true,
    hardBlockReason: null,
    reward,
  };
}
