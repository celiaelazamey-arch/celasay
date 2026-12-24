/**
 * SA-1/G1 — المجمّع الرئيسي: يركّب اللقطة من الوحدات الشقيقة بالترتيب
 * نفسه في الأصل. المنطق الكامل في الوحدات المستخرجة؛ هنا التنسيق فقط.
 */

import { assessCapabilities } from '@/lib/snapshotCapabilities';
import { deriveIdentity } from '@/lib/snapshotIdentity';
import { cmpStr, derivedProvenance, nonEmpty, parseMs } from '@/lib/snapshotHelpers';
import { resolvePolicyRegistry } from '@/lib/snapshotPolicy';
import { assessSources, validateInventoryProof } from '@/lib/snapshotSources';
import { sanitizeInputs } from '@/lib/snapshotSanitize';
import type {
  ConsistencyStatus,
  GovernanceAssessment,
  KnowledgeKind,
  SnapshotConflict,
  SystemSnapshot,
  SystemSnapshotInputs,
} from '@/lib/snapshotTypes';

// ---------------------------------------------------------------------------
// Main aggregator
// ---------------------------------------------------------------------------


export function aggregateSystemSnapshot(inputs: SystemSnapshotInputs): SystemSnapshot {
  const safe = sanitizeInputs(inputs);
  const nowStr = typeof inputs?.now === 'string' ? inputs.now : '';
  const nowMs = parseMs(nowStr);
  const startedAt = typeof inputs?.collectionWindow?.startedAt === 'string' ? inputs.collectionWindow.startedAt : '';
  const endedAt = typeof inputs?.collectionWindow?.endedAt === 'string' ? inputs.collectionWindow.endedAt : '';
  const startedMs = parseMs(startedAt);
  const endedMs = parseMs(endedAt);
  const spreadMs = startedMs !== null && endedMs !== null ? endedMs - startedMs : null;

  const unknowns: SystemSnapshot['unknowns'] = safe.notes.map((n) => ({
    field: n.field,
    reason: n.reason,
    provenance: derivedProvenance(n.field, nowStr, null),
  }));
  const blindSpots: SystemSnapshot['blindSpots'] = [];
  const conflicts: SnapshotConflict[] = [];

  // --- identity ---
  const identity = deriveIdentity(safe.identitySamples, startedMs, endedMs);
  const identityCommit = identity.commitSha;
  if (identityCommit === null) {
    unknowns.push({
      field: 'identity.commitSha',
      reason: 'identity-commit-absent',
      provenance: derivedProvenance('identity', nowStr, null),
    });
  }

  const { policyRegistryEcho, policyStatusFor } = resolvePolicyRegistry(safe, unknowns, nowStr, identityCommit);
  const { proofValid, proof } = validateInventoryProof(safe, identityCommit, nowStr, unknowns, blindSpots);
  const { perSource, counts, mixedTiming } = assessSources(safe, nowMs, identityCommit, startedMs, blindSpots, conflicts);
  const capabilities = assessCapabilities({
    safe, nowMs, nowStr, identityCommit, policyStatusFor,
    proofValid, proof, unknowns, blindSpots, conflicts,
  });
  // --- governance ---
  const governance: GovernanceAssessment[] = safe.governance.map((g) => {
    let status: GovernanceAssessment['status'];
    let kind: KnowledgeKind;
    if (g.basis === 'code-constant') {
      status = nonEmpty(g.ref) ? 'verified-in-code' : 'unknown';
      kind = 'CODE_FACT';
    } else if (g.basis === 'env-flag-observed') {
      status = g.observedAt !== null && parseMs(g.observedAt) !== null ? 'observed-runtime' : 'unknown';
      kind = status === 'observed-runtime' ? 'RUNTIME_OBSERVATION' : 'UNKNOWN';
    } else {
      status = 'unknown';
      kind = 'UNKNOWN';
    }
    return {
      constraintId: g.constraintId,
      statement: g.statement,
      status,
      scopeNote: g.scopeNote ?? g.basis,
      provenance: {
        kind,
        sourceId: g.constraintId,
        ref: g.ref ?? '',
        observedAt: g.observedAt,
        sourceCommit: null,
        sourceFingerprint: null,
      },
    };
  });

  // --- consistency (strict precedence) ---
  let consistencyStatus: ConsistencyStatus;
  if (identity.stability === 'changed-during-collection') consistencyStatus = 'identity-changed';
  else if (conflicts.length > 0) consistencyStatus = 'conflicted';
  else if (mixedTiming) consistencyStatus = 'mixed-timing';
  else if (identity.stability !== 'attested-stable' || perSource.length === 0 || perSource.some((s) => s.freshness !== 'fresh'))
    consistencyStatus = 'degraded-unknowns';
  else {
    // D3 gate: structurally satisfied inputs are not a fully consistent
    // snapshot until an approved collector (D3) attests independent samples.
    consistencyStatus = 'degraded-unknowns';
    unknowns.push({
      field: 'consistencyStatus',
      reason: 'consistent-requires-approved-collector-d3',
      provenance: derivedProvenance('consistency', nowStr, identityCommit),
    });
  }

  conflicts.sort((a, b) => cmpStr(a.field, b.field));
  unknowns.sort((a, b) => cmpStr(a.field, b.field) || cmpStr(a.reason, b.reason));
  blindSpots.sort((a, b) => cmpStr(a.area, b.area) || cmpStr(a.reason, b.reason));

  return {
    schemaVersion: 1,
    generatedAt: nowStr,
    collection: { startedAt, endedAt, spreadMs },
    consistencyStatus,
    identity: {
      commitSha: identity.commitSha,
      commitSource: identity.commitSha !== null ? 'deployment' : 'unknown',
      branch: identity.branch,
      stability: identity.stability,
      attestationMethod: identity.attestationMethod,
      samples: safe.identitySamples,
      proofLimits: identity.proofLimits,
      provenance: {
        kind: 'RUNTIME_OBSERVATION',
        sourceId: 'identity',
        ref: 'buildIdentity',
        observedAt: safe.identitySamples[safe.identitySamples.length - 1]?.observedAt ?? nowStr,
        sourceCommit: identity.commitSha,
        sourceFingerprint: null,
      },
    },
    serviceHealth: {
      perSubsystem: safe.subsystems.map((s) => ({ id: s.id, state: s.state, provenance: s.provenance })),
      metricsMode: safe.metricsMode,
    },
    capabilities,
    governance,
    policyRegistryEcho,
    evidenceFreshness: { perSource, counts },
    blindSpots,
    conflicts,
    unknowns,
  };
}
