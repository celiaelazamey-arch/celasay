/**
 * SA-1/G1 — اشتقاق هوية اللقطة من عينات معلنة.
 */

import { parseMs } from '@/lib/snapshotHelpers';
import type { IdentitySample, IdentityStability } from '@/lib/snapshotTypes';

const IDENTITY_BASE_LIMITS: readonly string[] = [
  'attestation covers declared identity samples only (deployment environment identity)',
  'does not prove that files read during collection belong to the declared commit',
  'fingerprints are comparison-only (cyrb53), not cryptographic proofs',
];

const HTTP_SAMPLE_LIMIT =
  'an http-endpoint sample proves only what that endpoint returned; it does not prove read files belong to the declared build';

// ---------------------------------------------------------------------------
// Identity derivation
// ---------------------------------------------------------------------------

export interface IdentityResult {
  commitSha: string | null;
  branch: string | null;
  stability: IdentityStability;
  attestationMethod: string;
  proofLimits: string[];
}

export function deriveIdentity(
  samples: IdentitySample[],
  startedMs: number | null,
  endedMs: number | null,
): IdentityResult {
  const commits = samples.map((s) => s.commitSha).filter((c): c is string => c !== null);
  const changed = new Set(commits).size > 1;
  const commitSha = commits[0] ?? null;
  const branch = samples.map((s) => s.branch).find((b) => b !== null) ?? null;

  const inWindow = (s: IdentitySample): boolean => {
    const t = parseMs(s.observedAt);
    return t !== null && startedMs !== null && endedMs !== null && t >= startedMs && t <= endedMs;
  };
  const eligible = samples.filter((s) => s.commitSha !== null && inWindow(s));
  const eligibleClasses = new Set(eligible.map((s) => s.sourceClass));
  const eligibleCommits = new Set(eligible.map((s) => s.commitSha));
  const attestedStable =
    !changed && eligible.length >= 2 && eligibleClasses.size >= 2 && eligibleCommits.size === 1 && commitSha !== null;

  const stability: IdentityStability = changed
    ? 'changed-during-collection'
    : attestedStable
      ? 'attested-stable'
      : 'unverified';

  const allClasses = new Set(samples.map((s) => s.sourceClass));
  const attestationMethod =
    samples.length === 0
      ? 'none'
      : allClasses.size >= 2
        ? 'cross-sample'
        : samples.length === 1
          ? 'single'
          : samples.every((s) => s.sourceClass === 'in-process')
            ? 'in-process-double-read'
            : 'repeated-same-class';

  const proofLimits: string[] = [...IDENTITY_BASE_LIMITS];
  if (samples.some((s) => s.sourceClass === 'http-endpoint' || s.sourceClass === 'http-external')) {
    proofLimits.push(HTTP_SAMPLE_LIMIT);
  }
  if (stability === 'unverified') {
    if (commitSha === null) proofLimits.push('no sample declared a commit: identity commit is unknown');
    else if (samples.length < 2) proofLimits.push('single identity sample: stability is unverified');
    else if (allClasses.size < 2) proofLimits.push('samples share one source class: stability is unverified');
    else proofLimits.push('samples fall outside the collection window: stability is unverified');
  }
  if (changed) {
    proofLimits.push('samples declare differing commits: identity changed during collection');
  }

  return { commitSha, branch, stability, attestationMethod, proofLimits };
}
