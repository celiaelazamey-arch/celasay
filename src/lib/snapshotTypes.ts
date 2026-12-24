/**
 * SA-1/G1 — أنواع مدخلات ومخرجات `SystemSnapshot` المشتركة.
 * وحدة ورقية: لا تستورد من أي وحدة شقيقة.
 */

import type { SubsystemState } from './subsystemStatus';

// ---------------------------------------------------------------------------
// Knowledge kinds & provenance
// ---------------------------------------------------------------------------

export type KnowledgeKind =
  | 'CODE_FACT'
  | 'RUNTIME_OBSERVATION'
  | 'TEST_EVIDENCE'
  | 'HISTORICAL_EVIDENCE'
  | 'DERIVED_ASSESSMENT'
  | 'UNKNOWN';

export interface Provenance {
  kind: KnowledgeKind;
  sourceId: string;
  ref: string;
  observedAt: string | null;
  sourceCommit: string | null;
  sourceFingerprint: string | null;
}

// ---------------------------------------------------------------------------
// Identity attestation (v5: samples with source classes + proof limits)
// ---------------------------------------------------------------------------

export type IdentitySourceClass = 'in-process' | 'http-endpoint' | 'http-external' | 'store';

export interface IdentitySample {
  sourceRef: string;
  sourceClass: IdentitySourceClass;
  relationToBuild: string;
  observedAt: string | null;
  commitSha: string | null;
  branch: string | null;
}

export type IdentityStability = 'attested-stable' | 'changed-during-collection' | 'unverified';

// ---------------------------------------------------------------------------
// Inputs: subsystems, sources, inventory, evidence, policies, governance
// ---------------------------------------------------------------------------

export interface SubsystemHealthInput {
  id: string;
  state: SubsystemState;
  provenance: Provenance;
}

export type SourceFreshnessPolicy =
  | { type: 'ttl'; ttlMs: number; maxInternalCacheMs?: number }
  | { type: 'evidence-window'; maxAgeMs: number | null; requireCommitMatch: boolean }
  | { type: 'historical-days'; maxAgeDays: number }
  | { type: 'commit-bound' }
  | { type: 'none' };

export interface SourceInput {
  sourceId: string;
  kind: KnowledgeKind;
  observedAt: string | null;
  sourceCommit: string | null;
  sourceFingerprint: string | null;
  freshnessPolicy: SourceFreshnessPolicy;
  valueSummary?: string;
}

export interface InventoryScopeProof {
  scopeId: string;
  procedureRef: string;
  coveredCapabilityIds: string[];
  artifactRefs: string[];
}

export interface InventoryProof {
  inventoryId: string;
  ref: string;
  commitSha: string | null;
  enumerationFingerprint: string;
  enumeratedAt: string | null;
  procedureByScope: InventoryScopeProof[];
  knownGaps: string[];
  provenance?: Provenance;
}

export type EvidenceVerdict = 'pass' | 'fail' | 'partial';

export interface CapabilityValidityPolicyDecl {
  policyId: string;
  maxAgeMs: number | null;
  requireCommitMatch: boolean;
}

export interface CapabilityEvidenceRecord {
  capabilityId: string;
  testId: string;
  ref: string;
  verdict: EvidenceVerdict;
  commitSha: string | null;
  recordedAt: string | null;
  /** Tri-state: undefined = absent, null = declared null, string = declared value. */
  environment?: string | null;
  /** Tri-state: undefined = absent, null = declared null, object = declared value ({} allowed). */
  conditions?: Record<string, unknown> | null;
  /** Tri-state: undefined = absent, null = declared null, string = declared value. */
  coverageScope?: string | null;
  limitations: string | null;
  validityPolicy: CapabilityValidityPolicyDecl | null;
  provenance?: Provenance;
}

export interface ApprovedPolicy {
  policyId: string;
  appliesToKind: string;
  maxAgeMs: number | null;
  requireCommitMatch: boolean;
  policyRef: string;
}

export interface ApprovedPolicyRegistry {
  registryId: string;
  registryVersion: string;
  registryFingerprint: string;
  policies: ApprovedPolicy[];
  provenance?: Provenance;
}

export type EvidencePolicyStatus = 'approved' | 'declared-unapproved' | 'absent';

export type GovernanceBasis = 'code-constant' | 'env-flag-observed' | 'external-declared';

export interface GovernanceInput {
  constraintId: string;
  statement: string;
  basis: GovernanceBasis;
  ref: string | null;
  observedAt: string | null;
  scopeNote?: string;
}

export interface SystemSnapshotInputs {
  /** Injected clock (ISO). The module never reads a clock itself. */
  now: string;
  collectionWindow: { startedAt: string; endedAt: string };
  identitySamples: IdentitySample[];
  subsystems: SubsystemHealthInput[];
  metricsMode: 'redis' | 'memory' | null;
  capabilityIds?: string[];
  evidenceRecords?: CapabilityEvidenceRecord[];
  existenceByCapability?: Readonly<Record<string, Provenance>>;
  blockedByCapability?: Readonly<Record<string, { blocked: boolean; provenance: Provenance }>>;
  subsystemByCapability?: Readonly<Record<string, string>>;
  inventoryProof?: InventoryProof | null;
  approvedPolicyRegistry?: ApprovedPolicyRegistry | null;
  governanceInputs?: GovernanceInput[];
  sourceInputs?: SourceInput[];
}

/** Fingerprint over canonical registry content (comparison fingerprint only). */

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

export type Freshness = 'fresh' | 'stale' | 'unknown';

export type ConsistencyStatus =
  | 'consistent'
  | 'mixed-timing'
  | 'identity-changed'
  | 'conflicted'
  | 'degraded-unknowns';

export type CapabilityOverallStatus =
  | 'NOT_IMPLEMENTED'
  | 'IMPLEMENTED'
  | 'VERIFIED'
  | 'DEGRADED'
  | 'FAILED'
  | 'BLOCKED'
  | 'UNKNOWN'
  | 'STALE';

export interface UnderlyingVerdict {
  testId: string;
  verdict: EvidenceVerdict;
  commitSha: string | null;
  recordedAt: string | null;
  coverageScope: string | null;
  limitations: string | null;
  freshness: Freshness;
  policyStatus: EvidencePolicyStatus;
  complete: boolean;
}

export interface GroupVerdict {
  contextKey: string;
  coverageScope: string | null;
  environment: string | null;
  environmentState: 'absent' | 'null' | 'value';
  conditionsState: 'absent' | 'null' | 'value';
  conditionsPresent: boolean;
  status: CapabilityOverallStatus;
  conflicted: boolean;
  newestRecordedAt: string | null;
  recordCount: number;
}

export interface CapabilityAssessment {
  capabilityId: string;
  overallStatus: CapabilityOverallStatus;
  statusScope: string | null;
  underlyingVerdicts: UnderlyingVerdict[];
  groupVerdicts: GroupVerdict[];
  existenceEvidence: Provenance | null;
  inventoryBasis: {
    inventoryId: string;
    commitSha: string | null;
    scopeId: string;
    procedureRef: string;
    enumerationFingerprint: string;
  } | null;
  operationalContext: {
    subsystemId: string | null;
    subsystemState: SubsystemState | 'not-applicable';
    provenance: Provenance | null;
  };
  blockedNow: boolean;
  derivationTrace: { rule: string; detail: string }[];
  provenance: Provenance;
}

export interface GovernanceAssessment {
  constraintId: string;
  statement: string;
  status: 'verified-in-code' | 'observed-runtime' | 'unknown';
  scopeNote: string;
  provenance: Provenance;
}

export interface SourceFreshnessReport {
  sourceId: string;
  knowledgeKind: KnowledgeKind;
  observedAt: string | null;
  freshness: Freshness;
  freshnessPolicy: SourceFreshnessPolicy;
  sourceFingerprint: string | null;
  commitSha: string | null;
  reason: string;
}

export interface SnapshotConflict {
  field: string;
  entries: { sourceId: string; valueSummary: string; observedAt: string | null; sourceFingerprint: string | null }[];
  resolution: 'unresolved';
}

export interface SystemSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  collection: { startedAt: string; endedAt: string; spreadMs: number | null };
  consistencyStatus: ConsistencyStatus;
  identity: {
    commitSha: string | null;
    commitSource: 'deployment' | 'unknown';
    branch: string | null;
    stability: IdentityStability;
    attestationMethod: string;
    samples: IdentitySample[];
    proofLimits: string[];
    provenance: Provenance;
  };
  serviceHealth: {
    perSubsystem: { id: string; state: SubsystemState; provenance: Provenance }[];
    metricsMode: 'redis' | 'memory' | null;
  };
  capabilities: CapabilityAssessment[];
  governance: GovernanceAssessment[];
  policyRegistryEcho: {
    registryId: string | null;
    registryVersion: string | null;
    registryFingerprint: string | null;
    trusted: boolean;
    provenance: Provenance | null;
    trustNote: string;
  };
  evidenceFreshness: {
    perSource: SourceFreshnessReport[];
    counts: { fresh: number; stale: number; unknown: number };
  };
  blindSpots: { area: string; reason: 'uninspected' | 'stale' | 'no-evidence' | 'unverifiable-timing'; provenance: Provenance }[];
  conflicts: SnapshotConflict[];
  unknowns: { field: string; reason: string; provenance: Provenance }[];
}
