/**
 * SA-1/G1 — نضارة المصادر، التحقق من إثبات الجرد، وتعارضات المصادر.
 */

import { derivedProvenance, nonEmpty, parseMs } from '@/lib/snapshotHelpers';
import { computeEnumerationFingerprint } from '@/lib/snapshotPolicy';
import type { SanitizedInputs } from '@/lib/snapshotSanitize';
import type {
  Freshness,
  InventoryProof,
  SnapshotConflict,
  SourceFreshnessReport,
  SourceInput,
  SystemSnapshot,
} from '@/lib/snapshotTypes';

// ---------------------------------------------------------------------------
// Source freshness
// ---------------------------------------------------------------------------

function evaluateSourceFreshness(
  source: SourceInput,
  nowMs: number | null,
  identityCommit: string | null,
): { freshness: Freshness; reason: string; observedMs: number | null } {
  const policy = source.freshnessPolicy;
  const observedMs = parseMs(source.observedAt);
  if (policy.type === 'none') return { freshness: 'unknown', reason: 'no-policy-declared', observedMs };
  if (policy.type === 'commit-bound') {
    if (identityCommit === null || source.sourceCommit === null) return { freshness: 'unknown', reason: 'commit-unknown', observedMs };
    return source.sourceCommit === identityCommit
      ? { freshness: 'fresh', reason: 'commit-bound-match', observedMs }
      : { freshness: 'stale', reason: 'commit-mismatch', observedMs };
  }
  if (observedMs === null) return { freshness: 'unknown', reason: 'timestamp-missing', observedMs };
  if (nowMs === null) return { freshness: 'unknown', reason: 'clock-unparseable', observedMs };
  if (observedMs > nowMs) return { freshness: 'unknown', reason: 'timestamp-in-future', observedMs };
  const ageMs = nowMs - observedMs;
  if (policy.type === 'ttl') {
    const effective = ageMs + (policy.maxInternalCacheMs ?? 0);
    return effective <= policy.ttlMs
      ? { freshness: 'fresh', reason: 'within-ttl', observedMs }
      : { freshness: 'stale', reason: 'ttl-expired', observedMs };
  }
  if (policy.type === 'evidence-window') {
    if (policy.maxAgeMs === null) return { freshness: 'unknown', reason: 'no-approved-window', observedMs };
    if (ageMs > policy.maxAgeMs) return { freshness: 'stale', reason: 'validity-window-expired', observedMs };
    if (policy.requireCommitMatch) {
      if (identityCommit === null) return { freshness: 'unknown', reason: 'commit-unknown', observedMs };
      if (source.sourceCommit !== identityCommit) return { freshness: 'stale', reason: 'commit-mismatch', observedMs };
    }
    return { freshness: 'fresh', reason: 'within-validity-window', observedMs };
  }
  // historical-days
  const ageDays = ageMs / 86_400_000;
  return ageDays <= policy.maxAgeDays
    ? { freshness: 'fresh', reason: 'within-historical-window', observedMs }
    : { freshness: 'stale', reason: 'historical-window-expired', observedMs };
}

const EXPIRY_REASONS: ReadonlySet<string> = new Set(['ttl-expired', 'validity-window-expired', 'historical-window-expired']);

export function validateInventoryProof(
  safe: SanitizedInputs,
  identityCommit: string | null,
  nowStr: string,
  unknowns: SystemSnapshot['unknowns'],
  blindSpots: SystemSnapshot['blindSpots'],
): { proofValid: boolean; proof: InventoryProof | null } {
  // --- inventory proof validation ---
  let proofValid = false;
  let proofInvalidReason: string | null = null;
  const proof = safe.inventoryProof;
  if (proof !== null) {
    if (proof.commitSha === null) proofInvalidReason = 'proof-commit-missing';
    else if (identityCommit === null) proofInvalidReason = 'identity-commit-unknown';
    else if (proof.commitSha !== identityCommit) proofInvalidReason = 'proof-commit-mismatch';
    else if (computeEnumerationFingerprint(proof) !== proof.enumerationFingerprint || proof.enumerationFingerprint === '')
      proofInvalidReason = 'enumeration-fingerprint-mismatch';
    else if (proof.procedureByScope.length === 0 || proof.procedureByScope.some((s) => !nonEmpty(s.procedureRef)))
      proofInvalidReason = 'procedure-missing';
    else proofValid = true;
    if (!proofValid) {
      unknowns.push({
        field: 'inventoryProof',
        reason: proofInvalidReason ?? 'proof-invalid',
        provenance: proof.provenance ?? derivedProvenance('inventoryProof', nowStr, identityCommit),
      });
      blindSpots.push({
        area: 'inventory',
        reason: 'uninspected',
        provenance: proof.provenance ?? derivedProvenance('inventory', nowStr, identityCommit),
      });
    }
  }
  return { proofValid, proof };
}

export function assessSources(
  safe: SanitizedInputs,
  nowMs: number | null,
  identityCommit: string | null,
  startedMs: number | null,
  blindSpots: SystemSnapshot['blindSpots'],
  conflicts: SnapshotConflict[],
): {
  perSource: SourceFreshnessReport[];
  counts: { fresh: number; stale: number; unknown: number };
  mixedTiming: boolean;
} {
  // --- source freshness + source conflicts + mixed-timing ---
  const perSource: SourceFreshnessReport[] = [];
  let mixedTiming = false;
  for (const source of safe.sources) {
    const { freshness, reason, observedMs } = evaluateSourceFreshness(source, nowMs, identityCommit);
    perSource.push({
      sourceId: source.sourceId,
      knowledgeKind: source.kind,
      observedAt: source.observedAt,
      freshness,
      freshnessPolicy: source.freshnessPolicy,
      sourceFingerprint: source.sourceFingerprint,
      commitSha: source.sourceCommit,
      reason,
    });
    if (
      freshness === 'stale' &&
      EXPIRY_REASONS.has(reason) &&
      observedMs !== null &&
      startedMs !== null &&
      observedMs >= startedMs
    ) {
      mixedTiming = true;
    }
    if (freshness === 'stale') {
      blindSpots.push({
        area: `source:${source.sourceId}`,
        reason: 'stale',
        provenance: {
          kind: source.kind,
          sourceId: source.sourceId,
          ref: '',
          observedAt: source.observedAt,
          sourceCommit: source.sourceCommit,
          sourceFingerprint: source.sourceFingerprint,
        },
      });
    } else if (freshness === 'unknown') {
      blindSpots.push({
        area: `source:${source.sourceId}`,
        reason: reason.startsWith('timestamp') || reason === 'clock-unparseable' ? 'unverifiable-timing' : 'no-evidence',
        provenance: {
          kind: source.kind,
          sourceId: source.sourceId,
          ref: '',
          observedAt: source.observedAt,
          sourceCommit: source.sourceCommit,
          sourceFingerprint: source.sourceFingerprint,
        },
      });
    }
  }
  const counts = { fresh: 0, stale: 0, unknown: 0 };
  for (const s of perSource) counts[s.freshness] += 1;

  const sourcesById = new Map<string, SourceInput[]>();
  for (const s of safe.sources) {
    const arr = sourcesById.get(s.sourceId) ?? [];
    arr.push(s);
    sourcesById.set(s.sourceId, arr);
  }
  for (const [sourceId, group] of sourcesById) {
    if (group.length < 2) continue;
    const signatures = new Set(group.map((s) => s.sourceFingerprint ?? s.valueSummary ?? ''));
    if (signatures.size > 1) {
      conflicts.push({
        field: `source:${sourceId}`,
        entries: group.map((s) => ({
          sourceId: s.sourceId,
          valueSummary: s.valueSummary ?? s.sourceFingerprint ?? '',
          observedAt: s.observedAt,
          sourceFingerprint: s.sourceFingerprint,
        })),
        resolution: 'unresolved',
      });
    }
  }
  return { perSource, counts, mixedTiming };
}
