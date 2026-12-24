/**
 * SA-1 — SystemSnapshot: pure aggregator over declared inputs (adopted baseline v3+v4+v5).
 *
 * This module is a reader/aggregator, NOT a source of truth: it performs no
 * I/O, no writes, no storage, no network calls, no environment reads, no
 * clock reads (time is injected), and keeps no state between calls. The same
 * inputs always produce the same snapshot.
 *
 * Trust bounds fixed by the contract:
 * - Fingerprints here (cyrb53 over stable JSON) are deterministic comparison
 *   fingerprints for content-consistency checks. They are NOT cryptographic
 *   proofs of authenticity or integrity.
 * - `attested-stable` is a structural judgement over declared identity
 *   samples (distinct source classes, inside the collection window, equal
 *   commit). It is NOT proof of trust-chain independence.
 * - Production issuance of VERIFIED requires an approved validity policy
 *   (owner decision D1). NOT_IMPLEMENTED is structurally unissuable in this
 *   phase (D2 pending): inventory proofs are validated and reported, but
 *   absence still yields UNKNOWN. A fully `consistent` snapshot is likewise
 *   unissuable here (D3 pending): structurally satisfied inputs still cap
 *   at `degraded-unknowns`. That is correct behaviour, not a defect.
 *
 * Scope note: `stableJsonValue`/`cyrb53` below mirror the canonicalization
 * algorithms in `src/lib/planVerifier.ts` (lines 69-88 there). They are not
 * exported from that module, and this change is scoped to new files only, so
 * the algorithms are mirrored here with this attribution. Extracting a
 * shared helper is a later, separately approved change.
 */

/**
 * G1 (تفكيك God Files) — صار هذا الملف واجهةَ تصدير: نُقلت العناقيد
 * إلى `snapshotTypes`، `snapshotHelpers`، `snapshotIdentity`،
 * `snapshotPolicy`، `snapshotSanitize`، `snapshotCapabilities`،
 * `snapshotSources`، `snapshotAggregate` — مع بقاء كل التصديرات
 * العامة السابقة حرفيًا هنا فلا ينكسر أي مستورِد.
 */

export {
  aggregateSystemSnapshot,
} from '@/lib/snapshotAggregate';

export {
  computeEnumerationFingerprint,
  computeRegistryFingerprint,
} from '@/lib/snapshotPolicy';

export type {
  ApprovedPolicy,
  ApprovedPolicyRegistry,
  CapabilityAssessment,
  CapabilityEvidenceRecord,
  CapabilityOverallStatus,
  CapabilityValidityPolicyDecl,
  ConsistencyStatus,
  EvidencePolicyStatus,
  EvidenceVerdict,
  Freshness,
  GovernanceAssessment,
  GovernanceBasis,
  GovernanceInput,
  GroupVerdict,
  IdentitySample,
  IdentitySourceClass,
  IdentityStability,
  InventoryProof,
  InventoryScopeProof,
  KnowledgeKind,
  Provenance,
  SnapshotConflict,
  SourceFreshnessPolicy,
  SourceFreshnessReport,
  SourceInput,
  SubsystemHealthInput,
  SystemSnapshot,
  SystemSnapshotInputs,
  UnderlyingVerdict,
} from '@/lib/snapshotTypes';
