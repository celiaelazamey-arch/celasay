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
import type { SubsystemState } from './subsystemStatus';

// ---------------------------------------------------------------------------
// Deterministic helpers (mirrored algorithms — see header note)
// ---------------------------------------------------------------------------

function stableJsonValue(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableJsonValue).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJsonValue(rec[k])}`)
    .join(',')}}`;
}

function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Deterministic comparison fingerprint (NOT a cryptographic proof). */
function comparisonFingerprint(value: unknown): string {
  return cyrb53(stableJsonValue(value)).toString(16).padStart(14, '0');
}

function parseMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function nonEmpty(v: string | null): boolean {
  return typeof v === 'string' && v.trim() !== '';
}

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

function derivedProvenance(sourceId: string, observedAt: string | null, commit: string | null): Provenance {
  return {
    kind: 'DERIVED_ASSESSMENT',
    sourceId,
    ref: 'systemSnapshot/aggregateSystemSnapshot',
    observedAt,
    sourceCommit: commit,
    sourceFingerprint: null,
  };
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

const IDENTITY_BASE_LIMITS: readonly string[] = [
  'attestation covers declared identity samples only (deployment environment identity)',
  'does not prove that files read during collection belong to the declared commit',
  'fingerprints are comparison-only (cyrb53), not cryptographic proofs',
];

const HTTP_SAMPLE_LIMIT =
  'an http-endpoint sample proves only what that endpoint returned; it does not prove read files belong to the declared build';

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

// ---------------------------------------------------------------------------
// Sanitization (defensive: malformed inputs degrade to UNKNOWN, never throw)
// ---------------------------------------------------------------------------

const SUBSYSTEM_STATES: ReadonlySet<string> = new Set([
  'active',
  'pending-migration',
  'unconfigured',
  'error',
  'unknown',
]);

const SOURCE_CLASSES: ReadonlySet<string> = new Set(['in-process', 'http-endpoint', 'http-external', 'store']);

function sanitizeProvenance(v: unknown): Provenance | null {
  if (!isRecord(v)) return null;
  const kind = strOrNull(v.kind);
  const kinds: KnowledgeKind[] = [
    'CODE_FACT',
    'RUNTIME_OBSERVATION',
    'TEST_EVIDENCE',
    'HISTORICAL_EVIDENCE',
    'DERIVED_ASSESSMENT',
    'UNKNOWN',
  ];
  return {
    kind: kinds.includes(kind as KnowledgeKind) ? (kind as KnowledgeKind) : 'UNKNOWN',
    sourceId: strOrNull(v.sourceId) ?? '',
    ref: strOrNull(v.ref) ?? '',
    observedAt: strOrNull(v.observedAt),
    sourceCommit: strOrNull(v.sourceCommit),
    sourceFingerprint: strOrNull(v.sourceFingerprint),
  };
}

interface SanitizedInputs {
  identitySamples: IdentitySample[];
  subsystems: SubsystemHealthInput[];
  metricsMode: 'redis' | 'memory' | null;
  capabilityIds: string[];
  records: CapabilityEvidenceRecord[];
  existence: Record<string, Provenance>;
  blocked: Record<string, { blocked: boolean; provenance: Provenance }>;
  subsystemByCapability: Record<string, string>;
  inventoryProof: InventoryProof | null;
  registry: ApprovedPolicyRegistry | null;
  governance: GovernanceInput[];
  sources: SourceInput[];
  notes: { field: string; reason: string }[];
}

function sanitizeInputs(inputs: SystemSnapshotInputs): SanitizedInputs {
  const notes: { field: string; reason: string }[] = [];
  const raw = inputs as unknown as Record<string, unknown>;

  const identitySamples: IdentitySample[] = [];
  if (Array.isArray(raw.identitySamples)) {
    for (const s of raw.identitySamples) {
      if (!isRecord(s) || typeof s.sourceClass !== 'string' || !SOURCE_CLASSES.has(s.sourceClass)) {
        notes.push({ field: 'identitySamples', reason: 'malformed-identity-sample-dropped' });
        continue;
      }
      identitySamples.push({
        sourceRef: strOrNull(s.sourceRef) ?? '',
        sourceClass: s.sourceClass as IdentitySourceClass,
        relationToBuild: strOrNull(s.relationToBuild) ?? '',
        observedAt: strOrNull(s.observedAt),
        commitSha: strOrNull(s.commitSha),
        branch: strOrNull(s.branch),
      });
    }
  }

  const subsystems: SubsystemHealthInput[] = [];
  if (Array.isArray(raw.subsystems)) {
    for (const s of raw.subsystems) {
      if (!isRecord(s) || typeof s.id !== 'string' || typeof s.state !== 'string' || !SUBSYSTEM_STATES.has(s.state)) {
        notes.push({ field: 'subsystems', reason: 'malformed-subsystem-input-dropped' });
        continue;
      }
      const prov = sanitizeProvenance(s.provenance);
      subsystems.push({
        id: s.id,
        state: s.state as SubsystemState,
        provenance: prov ?? { kind: 'UNKNOWN', sourceId: s.id, ref: '', observedAt: null, sourceCommit: null, sourceFingerprint: null },
      });
    }
  }

  const metricsMode =
    raw.metricsMode === 'redis' || raw.metricsMode === 'memory' ? (raw.metricsMode as 'redis' | 'memory') : null;

  const capabilityIds: string[] = [];
  if (Array.isArray(raw.capabilityIds)) {
    for (const c of raw.capabilityIds) if (typeof c === 'string' && c !== '') capabilityIds.push(c);
  }

  const records: CapabilityEvidenceRecord[] = [];
  if (Array.isArray(raw.evidenceRecords)) {
    for (const r of raw.evidenceRecords) {
      if (!isRecord(r) || typeof r.capabilityId !== 'string' || r.capabilityId === '') {
        notes.push({ field: 'evidenceRecords', reason: 'malformed-evidence-record-dropped' });
        continue;
      }
      const verdict = r.verdict === 'pass' || r.verdict === 'fail' || r.verdict === 'partial' ? r.verdict : null;
      if (verdict === null) {
        notes.push({ field: `evidence:${r.capabilityId}`, reason: 'invalid-verdict-dropped' });
        continue;
      }
      let validityPolicy: CapabilityValidityPolicyDecl | null = null;
      if (isRecord(r.validityPolicy)) {
        validityPolicy = {
          policyId: strOrNull(r.validityPolicy.policyId) ?? '',
          maxAgeMs:
            typeof r.validityPolicy.maxAgeMs === 'number' && Number.isFinite(r.validityPolicy.maxAgeMs)
              ? r.validityPolicy.maxAgeMs
              : null,
          requireCommitMatch: r.validityPolicy.requireCommitMatch === true,
        };
      }
      records.push({
        capabilityId: r.capabilityId,
        testId: strOrNull(r.testId) ?? '',
        ref: strOrNull(r.ref) ?? '',
        verdict,
        commitSha: strOrNull(r.commitSha),
        recordedAt: strOrNull(r.recordedAt),
        environment: r.environment === undefined ? undefined : strOrNull(r.environment),
        conditions:
          r.conditions === undefined ? undefined : isRecord(r.conditions) ? (r.conditions as Record<string, unknown>) : null,
        coverageScope: r.coverageScope === undefined ? undefined : strOrNull(r.coverageScope),
        limitations: strOrNull(r.limitations),
        validityPolicy,
        provenance: sanitizeProvenance(r.provenance) ?? undefined,
      });
    }
  }

  const existence: Record<string, Provenance> = {};
  if (isRecord(raw.existenceByCapability)) {
    for (const [cid, p] of Object.entries(raw.existenceByCapability)) {
      const prov = sanitizeProvenance(p);
      if (prov) existence[cid] = prov;
    }
  }

  const blocked: SanitizedInputs['blocked'] = {};
  if (isRecord(raw.blockedByCapability)) {
    for (const [cid, v] of Object.entries(raw.blockedByCapability)) {
      if (!isRecord(v)) continue;
      const prov = sanitizeProvenance(v.provenance);
      blocked[cid] = {
        blocked: v.blocked === true,
        provenance: prov ?? { kind: 'UNKNOWN', sourceId: cid, ref: '', observedAt: null, sourceCommit: null, sourceFingerprint: null },
      };
    }
  }

  const subsystemByCapability: Record<string, string> = {};
  if (isRecord(raw.subsystemByCapability)) {
    for (const [cid, sid] of Object.entries(raw.subsystemByCapability)) {
      if (typeof sid === 'string') subsystemByCapability[cid] = sid;
    }
  }

  let inventoryProof: InventoryProof | null = null;
  if (isRecord(raw.inventoryProof)) {
    const p = raw.inventoryProof;
    const scopes: InventoryScopeProof[] = [];
    if (Array.isArray(p.procedureByScope)) {
      for (const s of p.procedureByScope) {
        if (!isRecord(s) || typeof s.scopeId !== 'string') continue;
        scopes.push({
          scopeId: s.scopeId,
          procedureRef: strOrNull(s.procedureRef) ?? '',
          coveredCapabilityIds: Array.isArray(s.coveredCapabilityIds)
            ? s.coveredCapabilityIds.filter((x): x is string => typeof x === 'string')
            : [],
          artifactRefs: Array.isArray(s.artifactRefs) ? s.artifactRefs.filter((x): x is string => typeof x === 'string') : [],
        });
      }
    }
    inventoryProof = {
      inventoryId: strOrNull(p.inventoryId) ?? '',
      ref: strOrNull(p.ref) ?? '',
      commitSha: strOrNull(p.commitSha),
      enumerationFingerprint: strOrNull(p.enumerationFingerprint) ?? '',
      enumeratedAt: strOrNull(p.enumeratedAt),
      procedureByScope: scopes,
      knownGaps: Array.isArray(p.knownGaps) ? p.knownGaps.filter((x): x is string => typeof x === 'string') : [],
      provenance: sanitizeProvenance(p.provenance) ?? undefined,
    };
  }

  let registry: ApprovedPolicyRegistry | null = null;
  if (isRecord(raw.approvedPolicyRegistry)) {
    const g = raw.approvedPolicyRegistry;
    const policies: ApprovedPolicy[] = [];
    if (Array.isArray(g.policies)) {
      for (const pol of g.policies) {
        if (!isRecord(pol) || typeof pol.policyId !== 'string') continue;
        policies.push({
          policyId: pol.policyId,
          appliesToKind: strOrNull(pol.appliesToKind) ?? '',
          maxAgeMs:
            typeof pol.maxAgeMs === 'number' && Number.isFinite(pol.maxAgeMs) ? pol.maxAgeMs : null,
          requireCommitMatch: pol.requireCommitMatch === true,
          policyRef: strOrNull(pol.policyRef) ?? '',
        });
      }
    }
    registry = {
      registryId: strOrNull(g.registryId) ?? '',
      registryVersion: strOrNull(g.registryVersion) ?? '',
      registryFingerprint: strOrNull(g.registryFingerprint) ?? '',
      policies,
      provenance: sanitizeProvenance(g.provenance) ?? undefined,
    };
  }

  const governance: GovernanceInput[] = [];
  if (Array.isArray(raw.governanceInputs)) {
    for (const g of raw.governanceInputs) {
      if (!isRecord(g) || typeof g.constraintId !== 'string') {
        notes.push({ field: 'governanceInputs', reason: 'malformed-governance-input-dropped' });
        continue;
      }
      const basis =
        g.basis === 'code-constant' || g.basis === 'env-flag-observed' || g.basis === 'external-declared'
          ? g.basis
          : 'external-declared';
      governance.push({
        constraintId: g.constraintId,
        statement: strOrNull(g.statement) ?? '',
        basis,
        ref: strOrNull(g.ref),
        observedAt: strOrNull(g.observedAt),
        scopeNote: strOrNull(g.scopeNote) ?? undefined,
      });
    }
  }

  const sources: SourceInput[] = [];
  if (Array.isArray(raw.sourceInputs)) {
    for (const s of raw.sourceInputs) {
      if (!isRecord(s) || typeof s.sourceId !== 'string' || s.sourceId === '') {
        notes.push({ field: 'sourceInputs', reason: 'malformed-source-input-dropped' });
        continue;
      }
      sources.push({
        sourceId: s.sourceId,
        kind: (sanitizeProvenance({ kind: s.kind })?.kind ?? 'UNKNOWN') as KnowledgeKind,
        observedAt: strOrNull(s.observedAt),
        sourceCommit: strOrNull(s.sourceCommit),
        sourceFingerprint: strOrNull(s.sourceFingerprint),
        freshnessPolicy: sanitizePolicy(s.freshnessPolicy),
        valueSummary: strOrNull(s.valueSummary) ?? undefined,
      });
    }
  }

  return {
    identitySamples,
    subsystems,
    metricsMode,
    capabilityIds,
    records,
    existence,
    blocked,
    subsystemByCapability,
    inventoryProof,
    registry,
    governance,
    sources,
    notes,
  };
}

function sanitizePolicy(v: unknown): SourceFreshnessPolicy {
  if (!isRecord(v) || typeof v.type !== 'string') return { type: 'none' };
  switch (v.type) {
    case 'ttl':
      return {
        type: 'ttl',
        ttlMs: typeof v.ttlMs === 'number' && Number.isFinite(v.ttlMs) ? v.ttlMs : -1,
        maxInternalCacheMs:
          typeof v.maxInternalCacheMs === 'number' && Number.isFinite(v.maxInternalCacheMs) ? v.maxInternalCacheMs : undefined,
      };
    case 'evidence-window':
      return {
        type: 'evidence-window',
        maxAgeMs: typeof v.maxAgeMs === 'number' && Number.isFinite(v.maxAgeMs) ? v.maxAgeMs : null,
        requireCommitMatch: v.requireCommitMatch === true,
      };
    case 'historical-days':
      return { type: 'historical-days', maxAgeDays: typeof v.maxAgeDays === 'number' && Number.isFinite(v.maxAgeDays) ? v.maxAgeDays : -1 };
    case 'commit-bound':
      return { type: 'commit-bound' };
    default:
      return { type: 'none' };
  }
}

// ---------------------------------------------------------------------------
// Identity derivation
// ---------------------------------------------------------------------------

interface IdentityResult {
  commitSha: string | null;
  branch: string | null;
  stability: IdentityStability;
  attestationMethod: string;
  proofLimits: string[];
}

function deriveIdentity(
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

// ---------------------------------------------------------------------------
// Evidence evaluation
// ---------------------------------------------------------------------------

interface EvaluatedRecord {
  record: CapabilityEvidenceRecord;
  recordedMs: number | null;
  freshness: Freshness;
  freshnessReason: string;
  policyStatus: EvidencePolicyStatus;
  judgeable: boolean;
  completeForVerified: boolean;
  contextKey: string;
  scopeTrimmed: string | null;
  envTrimmed: string | null;
}

type TriStateComponent =
  | { state: 'absent' }
  | { state: 'null' }
  | { state: 'value'; value: string | Record<string, unknown> };

function contextComponent(v: string | null | undefined): TriStateComponent {
  if (v === undefined) return { state: 'absent' };
  if (v === null) return { state: 'null' };
  return { state: 'value', value: v.trim() };
}

function conditionsComponent(v: Record<string, unknown> | null | undefined): TriStateComponent {
  if (v === undefined) return { state: 'absent' };
  if (v === null) return { state: 'null' };
  return { state: 'value', value: v };
}

function triStateOf(v: string | Record<string, unknown> | null | undefined): 'absent' | 'null' | 'value' {
  return v === undefined ? 'absent' : v === null ? 'null' : 'value';
}

function contextKeyFor(record: CapabilityEvidenceRecord): string {
  const canonical = stableJsonValue([
    record.capabilityId,
    contextComponent(record.coverageScope),
    contextComponent(record.environment),
    conditionsComponent(record.conditions),
  ]);
  return cyrb53(canonical).toString(16).padStart(14, '0');
}

function evaluateRecord(
  record: CapabilityEvidenceRecord,
  ctx: {
    nowMs: number | null;
    identityCommit: string | null;
    policyStatus: EvidencePolicyStatus;
  },
): EvaluatedRecord {
  const recordedMs = parseMs(record.recordedAt);
  const scopeTrimmed =
    typeof record.coverageScope === 'string' && record.coverageScope.trim() !== '' ? record.coverageScope.trim() : null;
  const envTrimmed =
    typeof record.environment === 'string' && record.environment.trim() !== '' ? record.environment.trim() : null;
  const judgeable = recordedMs !== null && nonEmpty(record.coverageScope ?? null);
  const completeForVerified =
    judgeable &&
    nonEmpty(record.testId) &&
    nonEmpty(record.ref) &&
    record.commitSha !== null &&
    nonEmpty(record.environment ?? null) &&
    record.conditions !== undefined &&
    record.conditions !== null &&
    typeof record.limitations === 'string';

  let freshness: Freshness = 'unknown';
  let freshnessReason: string;
  const policy = record.validityPolicy;
  if (ctx.policyStatus !== 'approved' || policy === null) {
    freshnessReason =
      ctx.policyStatus === 'absent' ? 'policy-absent' : ctx.policyStatus === 'declared-unapproved' ? 'policy-unapproved' : 'policy-status-unknown';
  } else if (recordedMs === null) {
    freshnessReason = 'timestamp-missing';
  } else if (ctx.nowMs === null) {
    freshnessReason = 'clock-unparseable';
  } else if (recordedMs > ctx.nowMs) {
    freshnessReason = 'timestamp-in-future';
  } else if (policy.maxAgeMs === null) {
    freshnessReason = 'no-approved-window';
  } else if (ctx.nowMs - recordedMs > policy.maxAgeMs) {
    freshness = 'stale';
    freshnessReason = 'validity-window-expired';
  } else if (policy.requireCommitMatch) {
    if (ctx.identityCommit === null) {
      freshnessReason = 'identity-commit-unknown';
    } else if (record.commitSha !== ctx.identityCommit) {
      freshness = 'stale';
      freshnessReason = 'commit-mismatch';
    } else {
      freshness = 'fresh';
      freshnessReason = 'within-validity-window';
    }
  } else {
    freshness = 'fresh';
    freshnessReason = 'within-validity-window';
  }

  return {
    record,
    recordedMs,
    freshness,
    freshnessReason,
    policyStatus: ctx.policyStatus,
    judgeable,
    completeForVerified,
    contextKey: contextKeyFor(record),
    scopeTrimmed,
    envTrimmed,
  };
}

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

// ---------------------------------------------------------------------------
// Main aggregator
// ---------------------------------------------------------------------------

const EXPIRY_REASONS: ReadonlySet<string> = new Set(['ttl-expired', 'validity-window-expired', 'historical-window-expired']);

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

  // --- evaluate evidence records ---
  const evaluated: EvaluatedRecord[] = safe.records.map((record) =>
    evaluateRecord(record, { nowMs, identityCommit, policyStatus: policyStatusFor(record) }),
  );

  const capabilityIdSet = new Set<string>(safe.capabilityIds);
  for (const r of evaluated) capabilityIdSet.add(r.record.capabilityId);
  for (const cid of Object.keys(safe.existence)) capabilityIdSet.add(cid);
  for (const cid of Object.keys(safe.blocked)) capabilityIdSet.add(cid);
  const capabilityIds = [...capabilityIdSet].sort(cmpStr);

  const subsystemById = new Map(safe.subsystems.map((s) => [s.id, s]));

  const capabilities: CapabilityAssessment[] = [];

  for (const cid of capabilityIds) {
    const trace: { rule: string; detail: string }[] = [];
    const cidRecords = evaluated.filter((e) => e.record.capabilityId === cid);
    const existenceEvidence = safe.existence[cid] ?? null;
    const blockedNow = safe.blocked[cid]?.blocked === true;

    // operational context — independent axis, never merged into the verdict
    const subsystemId = safe.subsystemByCapability[cid] ?? null;
    let operationalContext: CapabilityAssessment['operationalContext'];
    if (subsystemId === null) {
      operationalContext = { subsystemId: null, subsystemState: 'not-applicable', provenance: null };
    } else if (subsystemById.has(subsystemId)) {
      const sub = subsystemById.get(subsystemId) as SubsystemHealthInput;
      operationalContext = { subsystemId, subsystemState: sub.state, provenance: sub.provenance };
    } else {
      operationalContext = { subsystemId, subsystemState: 'unknown', provenance: null };
      trace.push({ rule: 'operational-context', detail: `declared subsystem '${subsystemId}' not present in health input` });
    }
    if (blockedNow) trace.push({ rule: 'blockedNow', detail: 'gate evidence declares this capability currently blocked' });

    // group verdicts by context
    const groups = new Map<string, EvaluatedRecord[]>();
    for (const e of cidRecords) {
      const arr = groups.get(e.contextKey) ?? [];
      arr.push(e);
      groups.set(e.contextKey, arr);
    }

    const groupVerdicts: GroupVerdict[] = [];
    let anyConflict = false;
    let newestFailed: { scope: string | null; recordedMs: number } | null = null;
    let newestDegraded: { scope: string | null; recordedMs: number } | null = null;
    let newestVerified: { scope: string | null; recordedMs: number } | null = null;
    let newestStale: { scope: string | null; recordedMs: number } | null = null;

    const newestOf = (arr: EvaluatedRecord[]): EvaluatedRecord | null => {
      let best: EvaluatedRecord | null = null;
      for (const e of arr) {
        if (best === null) {
          best = e;
          continue;
        }
        const a = e.recordedMs ?? -1;
        const b = best.recordedMs ?? -1;
        if (a > b || (a === b && cmpStr(e.record.testId, best.record.testId) > 0)) best = e;
      }
      return best;
    };

    for (const [contextKey, groupRecords] of [...groups.entries()].sort((x, y) => cmpStr(x[0], y[0]))) {
      const deciding = groupRecords.filter((e) => e.judgeable && e.freshness === 'fresh');
      // A real conflict requires contradictory verdicts at the SAME commit:
      // verdicts from different commits are not comparable and never merge.
      const passCommits = new Set(deciding.filter((e) => e.record.verdict === 'pass').map((e) => e.record.commitSha));
      const conflicted = deciding.some((e) => e.record.verdict === 'fail' && passCommits.has(e.record.commitSha));
      const representative = groupRecords[0] as EvaluatedRecord;
      const scope = representative.scopeTrimmed;
      const env = representative.envTrimmed;
      const newestDeciding = newestOf(deciding);
      const newestOverall = newestOf(groupRecords);

      let status: CapabilityOverallStatus;
      if (conflicted) {
        status = 'UNKNOWN';
        anyConflict = true;
        conflicts.push({
          field: `capability:${cid}`,
          entries: deciding
            .filter((e) => e.record.verdict === 'pass' || e.record.verdict === 'fail')
            .map((e) => ({
              sourceId: e.record.testId,
              valueSummary: `${e.record.verdict} scope=${e.scopeTrimmed ?? 'absent'}`,
              observedAt: e.record.recordedAt,
              sourceFingerprint: null,
            })),
          resolution: 'unresolved',
        });
        trace.push({
          rule: 'R1-conflict',
          detail: `context ${contextKey} has contradictory fresh verdicts under one scope/commit/conditions`,
        });
      } else if (newestDeciding !== null) {
        const v = newestDeciding.record.verdict;
        const ms = newestDeciding.recordedMs ?? -1;
        if (v === 'fail') {
          status = 'FAILED';
          if (newestFailed === null || ms > newestFailed.recordedMs) newestFailed = { scope, recordedMs: ms };
        } else if (v === 'partial') {
          status = 'DEGRADED';
          if (newestDegraded === null || ms > newestDegraded.recordedMs) newestDegraded = { scope, recordedMs: ms };
        } else if (
          newestDeciding.completeForVerified &&
          identityCommit !== null &&
          newestDeciding.record.commitSha === identityCommit
        ) {
          status = 'VERIFIED';
          if (newestVerified === null || ms > newestVerified.recordedMs) newestVerified = { scope, recordedMs: ms };
        } else if (newestDeciding.completeForVerified) {
          // Absolute contract rule: VERIFIED requires commit match even if an
          // approved policy declares requireCommitMatch=false.
          status = 'UNKNOWN';
          trace.push({
            rule: 'R2-commit-match-required',
            detail: `fresh pass in context ${contextKey} does not match the snapshot commit; VERIFIED requires commit match absolutely`,
          });
        } else {
          status = 'UNKNOWN';
          trace.push({
            rule: 'R2-incomplete-record',
            detail: `newest fresh pass in context ${contextKey} lacks required fields for VERIFIED`,
          });
        }
      } else {
        const staleJudgeable = groupRecords.filter((e) => e.judgeable && e.freshness === 'stale');
        if (staleJudgeable.length > 0) {
          status = 'STALE';
          const newestStaleRec = newestOf(staleJudgeable) as EvaluatedRecord;
          const ms = newestStaleRec.recordedMs ?? -1;
          if (newestStale === null || ms > newestStale.recordedMs) newestStale = { scope, recordedMs: ms };
          trace.push({
            rule: 'R3-stale',
            detail: `context ${contextKey} has only stale evidence; underlying verdicts preserved`,
          });
        } else {
          status = 'UNKNOWN';
          trace.push({
            rule: 'R2-unverifiable',
            detail: `context ${contextKey} has no fresh approved judgeable evidence`,
          });
        }
      }

      groupVerdicts.push({
        contextKey,
        coverageScope: scope,
        environment: env,
        environmentState: triStateOf(representative.record.environment),
        conditionsState: triStateOf(representative.record.conditions),
        conditionsPresent: representative.record.conditions !== undefined && representative.record.conditions !== null,
        status,
        conflicted,
        newestRecordedAt: newestOverall?.record.recordedAt ?? null,
        recordCount: groupRecords.length,
      });
    }

    let overallStatus: CapabilityOverallStatus;
    let statusScope: string | null = null;
    const inventoryBasis: CapabilityAssessment['inventoryBasis'] = null;

    if (cidRecords.length === 0) {
      // R4 — no functioning evidence
      if (existenceEvidence !== null && blockedNow) {
        overallStatus = 'BLOCKED';
        trace.push({ rule: 'R4-blocked', detail: 'existence proven and gate blocks exercise; no functioning evidence' });
      } else if (existenceEvidence !== null) {
        overallStatus = 'IMPLEMENTED';
        trace.push({ rule: 'R4-implemented', detail: 'existence proven; no functioning evidence supplied' });
      } else if (proofValid && proof !== null) {
        if (proof.knownGaps.includes(cid)) {
          overallStatus = 'UNKNOWN';
          trace.push({ rule: 'R4-unknown', detail: 'capability inside a declared inventory known gap' });
        } else {
          const covering = proof.procedureByScope.find((s) => s.coveredCapabilityIds.includes(cid));
          if (covering && !covering.artifactRefs.includes(cid)) {
            // D2 gate: a structurally valid enumeration is NOT an approved
            // independent inventory mechanism, so absence stays UNKNOWN.
            overallStatus = 'UNKNOWN';
            trace.push({
              rule: 'R4-inventory-gated-d2',
              detail: `absent from a structurally valid enumeration of scope '${covering.scopeId}', but NOT_IMPLEMENTED is unissuable until an auditable inventory mechanism is approved (D2)`,
            });
          } else if (covering) {
            overallStatus = 'UNKNOWN';
            trace.push({
              rule: 'R4-unknown',
              detail: 'listed in inventory enumeration but no existence evidence supplied',
            });
          } else {
            overallStatus = 'UNKNOWN';
            trace.push({ rule: 'R4-unknown', detail: 'outside every declared inventory scope' });
          }
        }
      } else {
        overallStatus = 'UNKNOWN';
        trace.push({ rule: 'R4-unknown', detail: 'no existence evidence, no functioning evidence, no valid inventory proof' });
      }
    } else if (anyConflict) {
      overallStatus = 'UNKNOWN';
      trace.push({ rule: 'R1', detail: 'contradictory fresh evidence in at least one context; nothing hidden' });
    } else if (newestFailed !== null) {
      overallStatus = 'FAILED';
      statusScope = newestFailed.scope;
      trace.push({ rule: 'R2-fail-dominates', detail: 'a fresh failing context exists; passing contexts remain in groupVerdicts' });
    } else if (newestDegraded !== null) {
      overallStatus = 'DEGRADED';
      statusScope = newestDegraded.scope;
      trace.push({ rule: 'R2', detail: 'newest fresh evidence in a context reports partial functioning' });
    } else if (newestVerified !== null) {
      overallStatus = 'VERIFIED';
      statusScope = newestVerified.scope;
      trace.push({ rule: 'R2-verified-scoped', detail: 'fresh approved complete evidence; verdict limited to its coverage scope' });
    } else if (newestStale !== null) {
      overallStatus = 'STALE';
      statusScope = newestStale.scope;
      trace.push({ rule: 'R3', detail: 'only stale evidence available; verdicts preserved in underlyingVerdicts' });
    } else {
      overallStatus = 'UNKNOWN';
      trace.push({ rule: 'R2-unknown', detail: 'evidence exists but none is fresh, approved and judgeable' });
    }

    if (overallStatus === 'UNKNOWN') {
      const firstReason = trace.find((t) => t.rule !== 'blockedNow')?.detail ?? 'insufficient evidence';
      unknowns.push({
        field: `capability:${cid}`,
        reason: firstReason,
        provenance: derivedProvenance(`capability:${cid}`, nowStr, identityCommit),
      });
      if (cidRecords.length === 0 && existenceEvidence === null) {
        blindSpots.push({
          area: `capability:${cid}`,
          reason: 'no-evidence',
          provenance: derivedProvenance(`capability:${cid}`, nowStr, identityCommit),
        });
      }
    }

    const underlyingVerdicts: UnderlyingVerdict[] = [...cidRecords]
      .sort((a, b) => {
        const am = a.recordedMs ?? -1;
        const bm = b.recordedMs ?? -1;
        if (am !== bm) return bm - am;
        return cmpStr(a.record.testId, b.record.testId);
      })
      .map((e) => ({
        testId: e.record.testId,
        verdict: e.record.verdict,
        commitSha: e.record.commitSha,
        recordedAt: e.record.recordedAt,
        coverageScope: e.record.coverageScope ?? null,
        limitations: e.record.limitations,
        freshness: e.freshness,
        policyStatus: e.policyStatus,
        complete: e.completeForVerified,
      }));

    capabilities.push({
      capabilityId: cid,
      overallStatus,
      statusScope,
      underlyingVerdicts,
      groupVerdicts,
      existenceEvidence,
      inventoryBasis,
      operationalContext,
      blockedNow,
      derivationTrace: trace,
      provenance: derivedProvenance(`capability:${cid}`, nowStr, identityCommit),
    });
  }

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
