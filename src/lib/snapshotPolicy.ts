/**
 * SA-1/G1 — بصمات السجل والعدّ المحايد، وحلّ صدق سجل السياسات المعتمدة.
 */

import { cmpStr, comparisonFingerprint, derivedProvenance, nonEmpty } from '@/lib/snapshotHelpers';
import type { SanitizedInputs } from '@/lib/snapshotSanitize';
import type {
  ApprovedPolicy,
  CapabilityEvidenceRecord,
  EvidencePolicyStatus,
  InventoryScopeProof,
  SystemSnapshot,
} from '@/lib/snapshotTypes';

export function computeRegistryFingerprint(registry: {
  registryId: string;
  registryVersion: string;
  policies: ApprovedPolicy[];
}): string {
  const canonical = {
    registryId: registry.registryId,
    registryVersion: registry.registryVersion,
    policies: [...registry.policies]
      .sort((a, b) => cmpStr(a.policyId, b.policyId))
      .map((p) => ({
        policyId: p.policyId,
        appliesToKind: p.appliesToKind,
        maxAgeMs: p.maxAgeMs,
        requireCommitMatch: p.requireCommitMatch,
        policyRef: p.policyRef,
      })),
  };
  return comparisonFingerprint(canonical);
}

/**
 * Fingerprint over the submitted enumeration (comparison fingerprint only).
 * Compared against a trusted reference fingerprint, it helps detect content
 * differences in the submitted list; by itself it proves neither
 * non-tampering nor discovery completeness — completeness rests on the
 * declared procedure.
 */
export function computeEnumerationFingerprint(proof: {
  commitSha: string | null;
  procedureByScope: InventoryScopeProof[];
  knownGaps: string[];
}): string {
  const canonical = {
    commitSha: proof.commitSha,
    knownGaps: [...proof.knownGaps].sort(cmpStr),
    scopes: [...proof.procedureByScope]
      .sort((a, b) => cmpStr(a.scopeId, b.scopeId))
      .map((s) => ({
        scopeId: s.scopeId,
        procedureRef: s.procedureRef,
        coveredCapabilityIds: [...s.coveredCapabilityIds].sort(cmpStr),
        artifactRefs: [...s.artifactRefs].sort(cmpStr),
      })),
  };
  return comparisonFingerprint(canonical);
}

export function resolvePolicyRegistry(
  safe: SanitizedInputs,
  unknowns: SystemSnapshot['unknowns'],
  nowStr: string,
  identityCommit: string | null,
): {
  registryTrusted: boolean;
  policyRegistryEcho: SystemSnapshot['policyRegistryEcho'];
  policyStatusFor: (record: CapabilityEvidenceRecord) => EvidencePolicyStatus;
} {
  // --- approved policy registry ---
  let registryTrusted = false;
  let policyRegistryEcho: SystemSnapshot['policyRegistryEcho'];
  if (safe.registry === null) {
    policyRegistryEcho = {
      registryId: null,
      registryVersion: null,
      registryFingerprint: null,
      trusted: false,
      provenance: null,
      trustNote: 'no approved-policy registry supplied: no policy can be approved',
    };
  } else {
    const recomputed = computeRegistryFingerprint(safe.registry);
    registryTrusted = recomputed === safe.registry.registryFingerprint && safe.registry.registryFingerprint !== '';
    policyRegistryEcho = {
      registryId: safe.registry.registryId,
      registryVersion: safe.registry.registryVersion,
      registryFingerprint: safe.registry.registryFingerprint,
      trusted: registryTrusted,
      provenance: safe.registry.provenance ?? null,
      trustNote: registryTrusted
        ? 'registry fingerprint matches supplied content (comparison fingerprint only; registry authenticity is not verified by this module)'
        : 'registry fingerprint mismatch: registry untrusted, no policy approved',
    };
    if (!registryTrusted) {
      unknowns.push({
        field: 'approvedPolicyRegistry',
        reason: 'registry-fingerprint-mismatch',
        provenance: derivedProvenance('approvedPolicyRegistry', nowStr, identityCommit),
      });
    }
  }

  const policyStatusFor = (record: CapabilityEvidenceRecord): EvidencePolicyStatus => {
    if (record.validityPolicy === null) return 'absent';
    if (safe.registry === null || !registryTrusted) return 'declared-unapproved';
    const decl = record.validityPolicy;
    const approved = safe.registry.policies.find((p) => p.policyId === decl.policyId);
    if (!approved) return 'declared-unapproved';
    if (approved.appliesToKind !== 'TEST_EVIDENCE') return 'declared-unapproved';
    if (!nonEmpty(approved.policyRef)) return 'declared-unapproved';
    if (approved.maxAgeMs !== decl.maxAgeMs) return 'declared-unapproved';
    if (approved.requireCommitMatch !== decl.requireCommitMatch) return 'declared-unapproved';
    return 'approved';
  };
  return { registryTrusted, policyRegistryEcho, policyStatusFor };
}
