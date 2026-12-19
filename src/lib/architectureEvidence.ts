import type {
  ArchitectureEvidenceClass,
  ArchitectureEvidenceState,
} from '@/data/systemArchitecture';

export type EvidenceTestResult = 'passed' | 'failed' | null;

export interface EvidenceObservation {
  classification: ArchitectureEvidenceClass;
  currentFingerprint: string | null;
  verifiedFingerprint: string | null;
  testResult: EvidenceTestResult;
  verifiedAt: string | null;
  maxAgeMs: number;
  currentCommitSha?: string | null;
  verifiedCommitSha?: string | null;
  /** True only when the evidence contains an observation from the live target. */
  liveObservation?: boolean;
}

/**
 * Resolve a stored evidence record against the source currently being viewed.
 * No report, failed test, or absent live observation can become Verified.
 */
export function evaluateArchitectureEvidence(
  observation: EvidenceObservation,
  now = Date.now()
): ArchitectureEvidenceState {
  if (!observation.verifiedAt || !observation.testResult) return 'Unknown';

  const verifiedAt = Date.parse(observation.verifiedAt);
  if (!Number.isFinite(verifiedAt) || verifiedAt > now) return 'Unknown';
  if (!Number.isFinite(observation.maxAgeMs) || observation.maxAgeMs < 0) return 'Unknown';

  const currentCommit = observation.currentCommitSha?.toLowerCase() ?? null;
  const verifiedCommit = observation.verifiedCommitSha?.toLowerCase() ?? null;
  if (!observation.currentFingerprint || !observation.verifiedFingerprint || !currentCommit || !verifiedCommit) {
    return 'Unknown';
  }
  if (observation.currentFingerprint !== observation.verifiedFingerprint || currentCommit !== verifiedCommit) {
    return 'Stale';
  }
  if (now - verifiedAt > observation.maxAgeMs) return 'Stale';
  if (observation.testResult === 'failed') return 'Mismatch';
  if (observation.classification === 'unverified') return 'Unknown';
  if (observation.classification === 'live' && observation.liveObservation !== true) return 'Unknown';
  return 'Verified';
}
