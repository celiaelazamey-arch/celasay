/**
 * SA-1/G1 — تعقيم دفاعي للمدخلات: المدخل المشوه يتدهور إلى UNKNOWN ولا يرمي أبدًا.
 */

import { isRecord, strOrNull } from '@/lib/snapshotHelpers';
import type {
  ApprovedPolicy,
  ApprovedPolicyRegistry,
  CapabilityEvidenceRecord,
  CapabilityValidityPolicyDecl,
  GovernanceInput,
  IdentitySample,
  IdentitySourceClass,
  InventoryProof,
  InventoryScopeProof,
  KnowledgeKind,
  Provenance,
  SourceFreshnessPolicy,
  SourceInput,
  SubsystemHealthInput,
  SystemSnapshotInputs,
} from '@/lib/snapshotTypes';
import type { SubsystemState } from './subsystemStatus';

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

export interface SanitizedInputs {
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

export function sanitizeInputs(inputs: SystemSnapshotInputs): SanitizedInputs {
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
