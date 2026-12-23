import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  aggregateSystemSnapshot,
  computeEnumerationFingerprint,
  computeRegistryFingerprint,
  type ApprovedPolicyRegistry,
  type CapabilityEvidenceRecord,
  type IdentitySample,
  type InventoryProof,
  type InventoryScopeProof,
  type Provenance,
  type SystemSnapshotInputs,
} from '@/lib/systemSnapshot';

/**
 * SA-1 PR-1 — SystemSnapshot pure aggregator (adopted baseline v3+v4+v5).
 *
 * Fixture policies/inventories/registries below are test-only inputs that
 * prove the MECHANISM. They are not production approvals: no production
 * VERIFIED / NOT_IMPLEMENTED / fully-consistent issuance exists until the
 * owner decisions D1/D2/D3 supply real policies, inventory and collector.
 */

const NOW = '2026-12-23T12:00:00.000Z';
const START = '2026-12-23T11:59:00.000Z';
const END = NOW;
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const OTHER_COMMIT = 'fedcba9876543210fedcba9876543210fedcba98';
const THIRTY_DAYS_MS = 30 * 86_400_000;

function prov(over: Partial<Provenance> = {}): Provenance {
  return {
    kind: 'CODE_FACT',
    sourceId: 'fixture',
    ref: 'fixture:ref',
    observedAt: NOW,
    sourceCommit: COMMIT,
    sourceFingerprint: null,
    ...over,
  };
}

function stableIdentitySamples(): IdentitySample[] {
  return [
    {
      sourceRef: 'in-process:getBuildIdentity',
      sourceClass: 'in-process',
      relationToBuild: 'process-env',
      observedAt: START,
      commitSha: COMMIT,
      branch: 'main',
    },
    {
      sourceRef: 'GET /api/health',
      sourceClass: 'http-endpoint',
      relationToBuild: 'deployment-url',
      observedAt: END,
      commitSha: COMMIT,
      branch: 'main',
    },
  ];
}

function makeRegistry(tamper = false): ApprovedPolicyRegistry {
  const base = {
    registryId: 'policy-registry-fixture',
    registryVersion: '1',
    policies: [
      {
        policyId: 'test-evidence-30d',
        appliesToKind: 'TEST_EVIDENCE',
        maxAgeMs: THIRTY_DAYS_MS,
        requireCommitMatch: true,
        policyRef: 'decision:owner-fixture-registry',
      },
      {
        policyId: 'test-evidence-nomatch-30d',
        appliesToKind: 'TEST_EVIDENCE',
        maxAgeMs: THIRTY_DAYS_MS,
        requireCommitMatch: false,
        policyRef: 'decision:owner-fixture-nomatch',
      },
    ],
  };
  return {
    ...base,
    registryFingerprint: tamper ? 'deadbeefdeadbeef' : computeRegistryFingerprint(base),
  };
}

function baseInputs(over: Partial<SystemSnapshotInputs> = {}): SystemSnapshotInputs {
  return {
    now: NOW,
    collectionWindow: { startedAt: START, endedAt: END },
    identitySamples: stableIdentitySamples(),
    subsystems: [],
    metricsMode: null,
    approvedPolicyRegistry: makeRegistry(),
    ...over,
  };
}

function evidenceRecord(over: Partial<CapabilityEvidenceRecord> = {}): CapabilityEvidenceRecord {
  return {
    capabilityId: 'cap.alpha',
    testId: 't-1',
    ref: 'tests/fixtures/alpha.test.ts',
    verdict: 'pass',
    commitSha: COMMIT,
    recordedAt: '2026-12-20T12:00:00.000Z',
    environment: 'ci-node',
    conditions: { os: 'linux' },
    coverageScope: 'scope-a',
    limitations: 'does not cover load behaviour',
    validityPolicy: { policyId: 'test-evidence-30d', maxAgeMs: THIRTY_DAYS_MS, requireCommitMatch: true },
    ...over,
  };
}

function makeProof(
  scopes: InventoryScopeProof[],
  opts: { knownGaps?: string[]; commitSha?: string | null } = {},
): InventoryProof {
  const commitSha = opts.commitSha === undefined ? COMMIT : opts.commitSha;
  const knownGaps = opts.knownGaps ?? [];
  return {
    inventoryId: 'inv-fixture',
    ref: 'fixture://inventory',
    commitSha,
    enumerationFingerprint: computeEnumerationFingerprint({ commitSha, procedureByScope: scopes, knownGaps }),
    enumeratedAt: NOW,
    procedureByScope: scopes,
    knownGaps,
  };
}

describe('SA-1 purity, determinism, empty and malformed inputs', () => {
  it('T-DETERMINISM-1: same inputs produce byte-identical snapshots', () => {
    const inputs = baseInputs({
      capabilityIds: ['cap.alpha'],
      evidenceRecords: [evidenceRecord()],
      subsystems: [{ id: 'piiGuard', state: 'active', provenance: prov({ sourceId: 'piiGuard' }) }],
      sourceInputs: [
        {
          sourceId: 'subsystemStatus',
          kind: 'RUNTIME_OBSERVATION',
          observedAt: '2026-12-23T11:59:30.000Z',
          sourceCommit: COMMIT,
          sourceFingerprint: 'fp1',
          freshnessPolicy: { type: 'ttl', ttlMs: 300_000 },
        },
      ],
      governanceInputs: [
        { constraintId: 'grants-execution', statement: 'no execution granted', basis: 'code-constant', ref: 'src/lib/taskLifecycle.ts:65', observedAt: null },
      ],
    });
    const a = aggregateSystemSnapshot(inputs);
    const b = aggregateSystemSnapshot(inputs);
    expect(b).toEqual(a);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('T-PURITY-1: module source performs no I/O, clock reads, randomness or env access', () => {
    const src = readFileSync(new URL('../src/lib/systemSnapshot.ts', import.meta.url), 'utf8');
    for (const banned of ['node:fs', 'node:child_process', 'process.env', 'Date.now', 'Math.random', 'fetch(', 'require(']) {
      expect(src).not.toContain(banned);
    }
  });

  it('T-EMPTY-1: minimal inputs yield an all-unknown snapshot without throwing', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({ identitySamples: [], approvedPolicyRegistry: null, evidenceRecords: [], capabilityIds: [] }),
    );
    expect(snap.schemaVersion).toBe(1);
    expect(snap.capabilities).toEqual([]);
    expect(snap.identity.commitSha).toBeNull();
    expect(snap.identity.stability).toBe('unverified');
    expect(snap.consistencyStatus).toBe('degraded-unknowns');
    expect(snap.unknowns.some((u) => u.field === 'identity.commitSha')).toBe(true);
  });

  it('T-SANITIZE-1: malformed records are dropped with notes, never throw', () => {
    const inputs = {
      now: NOW,
      collectionWindow: { startedAt: START, endedAt: END },
      identitySamples: stableIdentitySamples(),
      subsystems: [],
      metricsMode: null,
      capabilityIds: ['cap.x'],
      approvedPolicyRegistry: makeRegistry(),
      evidenceRecords: [
        { capabilityId: 'cap.x', verdict: 'maybe' },
        null,
        { verdict: 'pass' },
        evidenceRecord({ capabilityId: 'cap.x' }),
      ],
    } as unknown as SystemSnapshotInputs;
    const snap = aggregateSystemSnapshot(inputs);
    expect(snap.unknowns.some((u) => u.reason === 'invalid-verdict-dropped')).toBe(true);
    expect(snap.unknowns.some((u) => u.reason === 'malformed-evidence-record-dropped')).toBe(true);
    const cap = snap.capabilities.find((c) => c.capabilityId === 'cap.x');
    expect(cap?.overallStatus).toBe('VERIFIED');
  });
});

describe('SA-1 identity attestation (v5)', () => {
  it('T-IDENTITY-1: differing sample commits mark identity-changed', () => {
    const samples = stableIdentitySamples();
    (samples[1] as IdentitySample).commitSha = OTHER_COMMIT;
    const snap = aggregateSystemSnapshot(baseInputs({ identitySamples: samples }));
    expect(snap.identity.stability).toBe('changed-during-collection');
    expect(snap.consistencyStatus).toBe('identity-changed');
  });

  it('T-XS-V1: single sample and in-process double-read never attest stability', () => {
    const single = aggregateSystemSnapshot(baseInputs({ identitySamples: [stableIdentitySamples()[0] as IdentitySample] }));
    expect(single.identity.stability).toBe('unverified');
    expect(single.identity.attestationMethod).toBe('single');
    expect(single.consistencyStatus).not.toBe('consistent');

    const inProcess = stableIdentitySamples().map((s) => ({ ...s, sourceClass: 'in-process' as const }));
    const snap = aggregateSystemSnapshot(baseInputs({ identitySamples: inProcess }));
    expect(snap.identity.stability).toBe('unverified');
    expect(snap.identity.attestationMethod).toBe('in-process-double-read');
    expect(snap.consistencyStatus).not.toBe('consistent');
  });

  it('T-XS-V2: independent in-window samples attest stability structurally', () => {
    const snap = aggregateSystemSnapshot(baseInputs());
    expect(snap.identity.stability).toBe('attested-stable');
    expect(snap.identity.attestationMethod).toBe('cross-sample');
    expect(snap.identity.commitSha).toBe(COMMIT);
  });

  it('T-XS-V3: a sample outside the collection window does not attest', () => {
    const samples = stableIdentitySamples();
    (samples[1] as IdentitySample).observedAt = '2026-12-23T11:00:00.000Z';
    const snap = aggregateSystemSnapshot(baseInputs({ identitySamples: samples }));
    expect(snap.identity.stability).toBe('unverified');
  });

  it('T-XS-V4: samples are echoed verbatim and proof limits are always present', () => {
    const snap = aggregateSystemSnapshot(baseInputs());
    expect(snap.identity.samples).toHaveLength(2);
    expect(snap.identity.samples.map((s) => s.sourceRef)).toEqual(['in-process:getBuildIdentity', 'GET /api/health']);
    expect(snap.identity.proofLimits.some((l) => l.includes('does not prove'))).toBe(true);
    expect(snap.identity.proofLimits.some((l) => l.includes('what that endpoint returned'))).toBe(true);
    expect(snap.identity.proofLimits.some((l) => l.includes('not cryptographic'))).toBe(true);
  });
});

describe('SA-1 policies, registry and VERIFIED gating', () => {
  it('T-POL-A3/T-SCOPE-1/T-OV-V3: approved fresh complete pass yields scoped VERIFIED', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [evidenceRecord()] }));
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('VERIFIED');
    expect(cap?.statusScope).toBe('scope-a');
    expect(cap?.underlyingVerdicts[0]?.policyStatus).toBe('approved');
    expect(cap?.underlyingVerdicts[0]?.freshness).toBe('fresh');
    expect(cap?.underlyingVerdicts[0]?.complete).toBe(true);
    expect(cap?.underlyingVerdicts[0]?.limitations).toBe('does not cover load behaviour');
  });

  it('T-POL-A1: declared policy absent from the approved registry cannot verify', () => {
    const rec = evidenceRecord({
      validityPolicy: { policyId: 'not-approved', maxAgeMs: THIRTY_DAYS_MS, requireCommitMatch: true },
    });
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [rec] }));
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('UNKNOWN');
    expect(cap?.underlyingVerdicts[0]?.policyStatus).toBe('declared-unapproved');
  });

  it('T-POL-A2: declared parameters differing from the approved policy are unapproved', () => {
    const rec = evidenceRecord({
      validityPolicy: { policyId: 'test-evidence-30d', maxAgeMs: 86_400_000, requireCommitMatch: true },
    });
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [rec] }));
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.capabilities[0]?.underlyingVerdicts[0]?.policyStatus).toBe('declared-unapproved');
  });

  it('T-POL-A4: no validity policy at all means absent, hence UNKNOWN', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [evidenceRecord({ validityPolicy: null })] }));
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.capabilities[0]?.underlyingVerdicts[0]?.policyStatus).toBe('absent');
  });

  it('T-REG-V1: a tampered registry fingerprint makes the registry untrusted', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({ approvedPolicyRegistry: makeRegistry(true), evidenceRecords: [evidenceRecord()] }),
    );
    expect(snap.policyRegistryEcho.trusted).toBe(false);
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.capabilities[0]?.underlyingVerdicts[0]?.policyStatus).toBe('declared-unapproved');
    expect(snap.unknowns.some((u) => u.reason === 'registry-fingerprint-mismatch')).toBe(true);
  });

  it('T-REG-V2: registry echo carries id, version, fingerprint and trust note', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [evidenceRecord()] }));
    expect(snap.policyRegistryEcho.registryId).toBe('policy-registry-fixture');
    expect(snap.policyRegistryEcho.registryVersion).toBe('1');
    expect(snap.policyRegistryEcho.registryFingerprint).toBe(makeRegistry().registryFingerprint);
    expect(snap.policyRegistryEcho.trusted).toBe(true);
    expect(snap.policyRegistryEcho.trustNote).toContain('not verified by this module');
  });

  it('T-POL-4/T-SCOPE-2: fresh pass with a missing required field is not VERIFIED', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [evidenceRecord({ environment: null })] }));
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('UNKNOWN');
    expect(cap?.derivationTrace.some((t) => t.rule === 'R2-incomplete-record')).toBe(true);
  });

  it('T-POL-2: expired approved evidence yields STALE with the verdict preserved', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({ evidenceRecords: [evidenceRecord({ recordedAt: '2026-11-01T12:00:00.000Z' })] }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('STALE');
    expect(cap?.statusScope).toBe('scope-a');
    expect(cap?.underlyingVerdicts[0]?.verdict).toBe('pass');
    expect(cap?.underlyingVerdicts[0]?.freshness).toBe('stale');
  });
});

describe('SA-1 conflicts, contexts and no-hiding rules', () => {
  it('T-CONF-V1: contradictory fresh verdicts in one context are a real conflict', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-pass' }),
          evidenceRecord({ testId: 't-fail', verdict: 'fail' }),
        ],
      }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('UNKNOWN');
    expect(cap?.groupVerdicts[0]?.conflicted).toBe(true);
    expect(snap.conflicts.some((c) => c.field === 'capability:cap.alpha')).toBe(true);
    expect(snap.consistencyStatus).toBe('conflicted');
    expect(cap?.underlyingVerdicts).toHaveLength(2);
  });

  it('T-CONF-V2/T-OV-V2: different scopes are not a conflict; fresh failure dominates but stays scoped', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-pass-a', coverageScope: 'scope-a' }),
          evidenceRecord({ testId: 't-fail-b', verdict: 'fail', coverageScope: 'scope-b' }),
        ],
      }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('FAILED');
    expect(cap?.statusScope).toBe('scope-b');
    expect(snap.conflicts.some((c) => c.field === 'capability:cap.alpha')).toBe(false);
    expect(cap?.groupVerdicts.map((g) => g.status).sort()).toEqual(['FAILED', 'VERIFIED']);
    expect(cap?.underlyingVerdicts).toHaveLength(2);
  });

  it('T-OV-V1: a single fresh failure is FAILED with its scope attached', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({ evidenceRecords: [evidenceRecord({ verdict: 'fail', coverageScope: 'scope-x' })] }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('FAILED');
    expect(cap?.statusScope).toBe('scope-x');
  });

  it('T-CONF-V3: old stale failure plus new fresh pass verifies scoped, failure stays visible', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-old-fail', verdict: 'fail', recordedAt: '2026-11-01T12:00:00.000Z' }),
          evidenceRecord({ testId: 't-new-pass', recordedAt: '2026-12-22T12:00:00.000Z' }),
        ],
      }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('VERIFIED');
    expect(cap?.statusScope).toBe('scope-a');
    expect(cap?.underlyingVerdicts.map((v) => v.testId)).toEqual(['t-new-pass', 't-old-fail']);
    expect(cap?.underlyingVerdicts[1]?.freshness).toBe('stale');
  });

  it('T-CONF-V4: newer fresh failure over an older stale pass yields FAILED', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-old-pass', recordedAt: '2026-11-01T12:00:00.000Z' }),
          evidenceRecord({ testId: 't-new-fail', verdict: 'fail', recordedAt: '2026-12-22T12:00:00.000Z' }),
        ],
      }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('FAILED');
    expect(cap?.underlyingVerdicts[0]?.testId).toBe('t-new-fail');
    expect(snap.conflicts.some((c) => c.field === 'capability:cap.alpha')).toBe(false);
  });

  it('T-CTX-V1: conditions key order does not split a context', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-1', conditions: { a: 1, b: 2 } }),
          evidenceRecord({ testId: 't-2', conditions: { b: 2, a: 1 } }),
        ],
      }),
    );
    expect(snap.capabilities[0]?.groupVerdicts).toHaveLength(1);
  });

  it('T-CTX-V2: different condition values are different contexts', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-1', conditions: { a: 1 } }),
          evidenceRecord({ testId: 't-2', conditions: { a: 2 } }),
        ],
      }),
    );
    expect(snap.capabilities[0]?.groupVerdicts).toHaveLength(2);
  });

  it('T-CTX-V3: absent, declared-null and declared-empty conditions are three distinct contexts', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-absent', conditions: undefined }),
          evidenceRecord({ testId: 't-null', conditions: null }),
          evidenceRecord({ testId: 't-empty', conditions: {} }),
        ],
      }),
    );
    const groups = snap.capabilities[0]?.groupVerdicts ?? [];
    expect(groups).toHaveLength(3);
    expect(new Set(groups.map((g) => g.contextKey)).size).toBe(3);
    expect(groups.map((g) => g.conditionsState).sort()).toEqual(['absent', 'null', 'value']);
  });

  it('T-CTX-V4: environment case differences are different contexts', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-1', environment: 'CI' }),
          evidenceRecord({ testId: 't-2', environment: 'ci' }),
        ],
      }),
    );
    expect(snap.capabilities[0]?.groupVerdicts).toHaveLength(2);
  });
});

describe('SA-1 service separation, degraded and blocked', () => {
  it('T-DEGRADED-1: subsystem error does not change capability status', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [evidenceRecord()],
        subsystems: [{ id: 'semantic-memory', state: 'error', provenance: prov({ sourceId: 'semantic-memory' }) }],
        subsystemByCapability: { 'cap.alpha': 'semantic-memory' },
      }),
    );
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('VERIFIED');
    expect(cap?.operationalContext.subsystemId).toBe('semantic-memory');
    expect(cap?.operationalContext.subsystemState).toBe('error');
  });

  it('T-DEGRADED-2: a partial verdict degrades from evidence itself, scoped', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [evidenceRecord({ verdict: 'partial' })] }));
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('DEGRADED');
    expect(cap?.statusScope).toBe('scope-a');
  });

  it('T-BLOCKED-1: blocked gate is visible without hiding evidence verdicts', () => {
    const gate = { 'cap.alpha': { blocked: true, provenance: prov({ sourceId: 'gate' }) } };

    const blockedOnly = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [],
        existenceByCapability: { 'cap.alpha': prov({ sourceId: 'cap.alpha' }) },
        blockedByCapability: gate,
      }),
    );
    expect(blockedOnly.capabilities[0]?.overallStatus).toBe('BLOCKED');
    expect(blockedOnly.capabilities[0]?.blockedNow).toBe(true);

    const blockedAndFail = aggregateSystemSnapshot(
      baseInputs({ evidenceRecords: [evidenceRecord({ verdict: 'fail' })], blockedByCapability: gate }),
    );
    expect(blockedAndFail.capabilities[0]?.overallStatus).toBe('FAILED');
    expect(blockedAndFail.capabilities[0]?.blockedNow).toBe(true);

    const blockedAndPass = aggregateSystemSnapshot(
      baseInputs({ evidenceRecords: [evidenceRecord()], blockedByCapability: gate }),
    );
    expect(blockedAndPass.capabilities[0]?.overallStatus).toBe('VERIFIED');
    expect(blockedAndPass.capabilities[0]?.blockedNow).toBe(true);
  });

  it('R4: existence without functioning evidence is IMPLEMENTED, never VERIFIED', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({ existenceByCapability: { 'cap.beta': prov({ sourceId: 'cap.beta', ref: 'src/lib/beta.ts:beta' }) } }),
    );
    const cap = snap.capabilities.find((c) => c.capabilityId === 'cap.beta');
    expect(cap?.overallStatus).toBe('IMPLEMENTED');
    expect(cap?.blockedNow).toBe(false);
    expect(cap?.operationalContext.subsystemState).toBe('not-applicable');
  });
});

describe('SA-1 inventory proof and NOT_IMPLEMENTED gating', () => {
  const coveringScope: InventoryScopeProof = {
    scopeId: 'agent-tools',
    procedureRef: 'tools/fixture_inventory.py enumeration of LOOP_TOOLS',
    coveredCapabilityIds: ['cap.missing', 'cap.gap', 'cap.listed'],
    artifactRefs: ['cap.listed', 'cap.other'],
  };

  it('T-INV-1: without any proof, absence is UNKNOWN — never NOT_IMPLEMENTED', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ capabilityIds: ['cap.missing'] }));
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
  });

  it('T-INV-2: a proof at a different commit cannot ground NOT_IMPLEMENTED', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({ capabilityIds: ['cap.missing'], inventoryProof: makeProof([coveringScope], { commitSha: OTHER_COMMIT }) }),
    );
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.unknowns.some((u) => u.field === 'inventoryProof' && u.reason === 'proof-commit-mismatch')).toBe(true);
  });

  it('T-INV-3: known gaps and out-of-scope capabilities stay UNKNOWN', () => {
    const proof = makeProof([coveringScope], { knownGaps: ['cap.gap'] });
    const snap = aggregateSystemSnapshot(baseInputs({ capabilityIds: ['cap.gap', 'cap.outside'], inventoryProof: proof }));
    expect(snap.capabilities.find((c) => c.capabilityId === 'cap.gap')?.overallStatus).toBe('UNKNOWN');
    expect(snap.capabilities.find((c) => c.capabilityId === 'cap.outside')?.overallStatus).toBe('UNKNOWN');
  });

  it('T-INV-4 (D2 gate): even a structurally valid proof cannot issue NOT_IMPLEMENTED in PR-1', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ capabilityIds: ['cap.missing'], inventoryProof: makeProof([coveringScope]) }));
    const cap = snap.capabilities[0];
    expect(cap?.overallStatus).toBe('UNKNOWN');
    expect(cap?.statusScope).toBeNull();
    expect(cap?.inventoryBasis).toBeNull();
    expect(cap?.derivationTrace.some((t) => t.rule === 'R4-inventory-gated-d2')).toBe(true);
  });

  it('T-INV-FP-1: tampered enumeration refs invalidate the proof', () => {
    const proof = makeProof([coveringScope]);
    proof.procedureByScope[0] = { ...coveringScope, artifactRefs: ['cap.listed'] };
    const snap = aggregateSystemSnapshot(baseInputs({ capabilityIds: ['cap.missing'], inventoryProof: proof }));
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.unknowns.some((u) => u.reason === 'enumeration-fingerprint-mismatch')).toBe(true);
    expect(snap.blindSpots.some((b) => b.area === 'inventory')).toBe(true);
  });

  it('T-INV-FP-2: a valid fingerprint without a declared procedure grounds nothing', () => {
    const scopeNoProcedure: InventoryScopeProof = { ...coveringScope, procedureRef: '' };
    const snap = aggregateSystemSnapshot(
      baseInputs({ capabilityIds: ['cap.missing'], inventoryProof: makeProof([scopeNoProcedure]) }),
    );
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.unknowns.some((u) => u.reason === 'procedure-missing')).toBe(true);
  });

  it('a capability listed by the enumeration but lacking existence evidence stays UNKNOWN', () => {
    const snap = aggregateSystemSnapshot(baseInputs({ capabilityIds: ['cap.listed'], inventoryProof: makeProof([coveringScope]) }));
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
  });
});

describe('SA-1 source freshness, consistency and governance', () => {
  it('T-POL-3: freshness policies are per-source and counters match the per-source list', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        sourceInputs: [
          {
            sourceId: 'fast-ttl',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T11:50:00.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'a',
            freshnessPolicy: { type: 'ttl', ttlMs: 300_000 },
          },
          {
            sourceId: 'slow-ttl',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T11:50:00.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'b',
            freshnessPolicy: { type: 'ttl', ttlMs: 3_600_000 },
          },
        ],
      }),
    );
    const byId = new Map(snap.evidenceFreshness.perSource.map((s) => [s.sourceId, s.freshness]));
    expect(byId.get('fast-ttl')).toBe('stale');
    expect(byId.get('slow-ttl')).toBe('fresh');
    const recomputed = { fresh: 0, stale: 0, unknown: 0 };
    for (const s of snap.evidenceFreshness.perSource) recomputed[s.freshness] += 1;
    expect(snap.evidenceFreshness.counts).toEqual(recomputed);
    expect(snap.evidenceFreshness.counts).toEqual({ fresh: 1, stale: 1, unknown: 0 });
  });

  it('T-MIXED-1: a source expiring during collection yields mixed-timing', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        sourceInputs: [
          {
            sourceId: 'short-lived',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T11:59:30.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'x',
            freshnessPolicy: { type: 'ttl', ttlMs: 10_000 },
          },
        ],
      }),
    );
    expect(snap.evidenceFreshness.perSource[0]?.freshness).toBe('stale');
    expect(snap.consistencyStatus).toBe('mixed-timing');
  });

  it('T-FUTURE-1: a future observation timestamp is freshness-unknown', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        sourceInputs: [
          {
            sourceId: 'from-the-future',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T13:00:00.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'x',
            freshnessPolicy: { type: 'ttl', ttlMs: 300_000 },
          },
        ],
      }),
    );
    expect(snap.evidenceFreshness.perSource[0]?.freshness).toBe('unknown');
    expect(snap.evidenceFreshness.perSource[0]?.reason).toBe('timestamp-in-future');
    expect(snap.consistencyStatus).toBe('degraded-unknowns');
  });

  it('conflicting fingerprints for one source surface as an unresolved conflict', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        sourceInputs: [
          {
            sourceId: 'subsystemStatus',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T11:59:30.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'aaa',
            freshnessPolicy: { type: 'ttl', ttlMs: 300_000 },
          },
          {
            sourceId: 'subsystemStatus',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T11:59:45.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'bbb',
            freshnessPolicy: { type: 'ttl', ttlMs: 300_000 },
          },
        ],
      }),
    );
    expect(snap.conflicts.some((c) => c.field === 'source:subsystemStatus' && c.resolution === 'unresolved')).toBe(true);
    expect(snap.consistencyStatus).toBe('conflicted');
  });

  it('D3 gate: structurally satisfied inputs still cap at degraded-unknowns, never consistent', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [evidenceRecord()],
        sourceInputs: [
          {
            sourceId: 'subsystemStatus',
            kind: 'RUNTIME_OBSERVATION',
            observedAt: '2026-12-23T11:59:30.000Z',
            sourceCommit: COMMIT,
            sourceFingerprint: 'fp',
            freshnessPolicy: { type: 'ttl', ttlMs: 300_000 },
          },
        ],
      }),
    );
    expect(snap.identity.stability).toBe('attested-stable');
    expect(snap.consistencyStatus).toBe('degraded-unknowns');
    expect(snap.consistencyStatus).not.toBe('consistent');
    expect(snap.unknowns.some((u) => u.reason === 'consistent-requires-approved-collector-d3')).toBe(true);
  });

  it('T-GOV-1: governance status follows basis and reference presence only', () => {
    const snap = aggregateSystemSnapshot(
      baseInputs({
        governanceInputs: [
          { constraintId: 'grants-execution', statement: 'no execution is granted', basis: 'code-constant', ref: 'src/lib/taskLifecycle.ts:grantsExecution', observedAt: null },
          { constraintId: 'plan-card-flag', statement: 'plan card flag state', basis: 'env-flag-observed', ref: 'health:checks.planCardEnabled', observedAt: NOW },
          { constraintId: 'branch-protection', statement: 'required checks on main', basis: 'external-declared', ref: null, observedAt: null },
          { constraintId: 'unreferenced-constant', statement: 'constant without ref', basis: 'code-constant', ref: null, observedAt: null },
        ],
      }),
    );
    const byId = new Map(snap.governance.map((g) => [g.constraintId, g.status]));
    expect(byId.get('grants-execution')).toBe('verified-in-code');
    expect(byId.get('plan-card-flag')).toBe('observed-runtime');
    expect(byId.get('branch-protection')).toBe('unknown');
    expect(byId.get('unreferenced-constant')).toBe('unknown');
  });

  it('T-VERIFIED-COMMIT-GATE: commit mismatch blocks VERIFIED even when the approved policy does not require match', () => {
    const rec = evidenceRecord({
      commitSha: OTHER_COMMIT,
      recordedAt: '2026-12-22T12:00:00.000Z',
      validityPolicy: { policyId: 'test-evidence-nomatch-30d', maxAgeMs: THIRTY_DAYS_MS, requireCommitMatch: false },
    });
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [rec] }));
    const cap = snap.capabilities[0];
    expect(cap?.underlyingVerdicts[0]?.freshness).toBe('fresh');
    expect(cap?.overallStatus).toBe('UNKNOWN');
    expect(cap?.derivationTrace.some((t) => t.rule === 'R2-commit-match-required')).toBe(true);
  });

  it('T-VERIFIED-COMMIT-GATE-FAIL: commit mismatch does not block a scoped FAILED', () => {
    const rec = evidenceRecord({
      verdict: 'fail',
      commitSha: OTHER_COMMIT,
      recordedAt: '2026-12-22T12:00:00.000Z',
      validityPolicy: { policyId: 'test-evidence-nomatch-30d', maxAgeMs: THIRTY_DAYS_MS, requireCommitMatch: false },
    });
    const snap = aggregateSystemSnapshot(baseInputs({ evidenceRecords: [rec] }));
    expect(snap.capabilities[0]?.overallStatus).toBe('FAILED');
    expect(snap.capabilities[0]?.statusScope).toBe('scope-a');
  });

  it('T-CONF-COMMIT: contradictory verdicts at different commits are not a conflict', () => {
    const nomatch = { policyId: 'test-evidence-nomatch-30d', maxAgeMs: THIRTY_DAYS_MS, requireCommitMatch: false };
    const snap = aggregateSystemSnapshot(
      baseInputs({
        evidenceRecords: [
          evidenceRecord({ testId: 't-pass-c1', recordedAt: '2026-12-20T12:00:00.000Z', validityPolicy: nomatch }),
          evidenceRecord({
            testId: 't-fail-c2',
            verdict: 'fail',
            commitSha: OTHER_COMMIT,
            recordedAt: '2026-12-22T12:00:00.000Z',
            validityPolicy: nomatch,
          }),
        ],
      }),
    );
    const cap = snap.capabilities[0];
    expect(snap.conflicts.some((c) => c.field === 'capability:cap.alpha')).toBe(false);
    expect(cap?.overallStatus).toBe('FAILED');
    expect(cap?.groupVerdicts[0]?.conflicted).toBe(false);
  });

  it('T-POL-KIND: a policy approved for another evidence kind does not approve test evidence', () => {
    const wrongKind = {
      registryId: 'policy-registry-fixture',
      registryVersion: '1',
      policies: [
        {
          policyId: 'hist-policy',
          appliesToKind: 'HISTORICAL_EVIDENCE',
          maxAgeMs: THIRTY_DAYS_MS,
          requireCommitMatch: true,
          policyRef: 'decision:fixture-hist',
        },
      ],
    };
    const registry: ApprovedPolicyRegistry = { ...wrongKind, registryFingerprint: computeRegistryFingerprint(wrongKind) };
    const rec = evidenceRecord({
      validityPolicy: { policyId: 'hist-policy', maxAgeMs: THIRTY_DAYS_MS, requireCommitMatch: true },
    });
    const snap = aggregateSystemSnapshot(baseInputs({ approvedPolicyRegistry: registry, evidenceRecords: [rec] }));
    expect(snap.capabilities[0]?.overallStatus).toBe('UNKNOWN');
    expect(snap.capabilities[0]?.underlyingVerdicts[0]?.policyStatus).toBe('declared-unapproved');
  });
});
