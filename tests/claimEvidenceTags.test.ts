import { beforeAll, describe, expect, it } from 'vitest';
import {
  CLAIM_EVIDENCE_TAG_LABELS,
  evaluateEvidenceDecision,
  hashEvidenceReviewerId,
  sealEvidenceInput,
  signEvidenceProvenance,
  tagClaimsFromEvidenceDecision,
  type ClaimDecision,
  type ClaimEvidenceTag,
  type EvidenceDecisionReport,
  type EvidenceInput,
  type TrustedEvidenceProvenanceKey,
} from '@/lib/evidenceDecision';
import {
  createIntentContract,
  type IntentContract,
  type IntentContractDraft,
} from '@/lib/intentContract';

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);
const KEY_ID = 'claim-tags-test-authority-v1';
let keyPair: CryptoKeyPair;
let trustedKeys: ReadonlyMap<string, TrustedEvidenceProvenanceKey>;

beforeAll(async () => {
  keyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  trustedKeys = new Map([
    [
      KEY_ID,
      {
        publicKey: keyPair.publicKey,
        allowedSourceTypes: ['test-result'],
        allowedSourceFingerprints: [await hashEvidenceReviewerId('report-structure-test')],
      },
    ],
  ]);
});

const DRAFT: IntentContractDraft = {
  goal: 'Verify the generated report against deterministic acceptance checks',
  scope: {
    inScope: [{ id: 'scope-report', statement: 'Generated report and its checks' }],
    outOfScope: [{ id: 'scope-deploy', statement: 'Production deployment' }],
  },
  acceptanceCriteria: [
    {
      id: 'criterion-report',
      statement: 'The generated report passes its deterministic structure check',
      verify: 'Run the deterministic report structure validator',
    },
  ],
  constraints: ['Use recorded deterministic evidence only'],
  forbidden: ['Treat a model statement as proof'],
  expectedOutputs: [{ id: 'output-report', statement: 'Verified report decision' }],
  createdBy: 'owner-test',
};

const built = createIntentContract(DRAFT);
if (!built.normalized) throw new Error(built.issues.join(','));
const CONTRACT: IntentContract = built.normalized;

function unsignedEvidence(over: Partial<EvidenceInput> = {}): Promise<EvidenceInput> {
  return sealEvidenceInput({
    evidenceId: 'evidence-report-check',
    claimRefs: [CONTRACT.acceptanceCriteria[0].id],
    content: '{"passed":true,"checks":12}',
    capturedAtMs: NOW,
    provenance: { sourceType: 'test-result', sourceId: 'report-structure-test' },
    verification: { method: 'deterministic-check', status: 'passed' },
    relation: 'supports',
    ...over,
  });
}

async function signedStrongEvidence(): Promise<EvidenceInput> {
  const sealed = await unsignedEvidence();
  const attestation = await signEvidenceProvenance(sealed, {
    keyId: KEY_ID,
    privateKey: keyPair.privateKey,
  });
  return { ...sealed, provenance: { ...sealed.provenance, attestation } };
}

function claim(over: Partial<ClaimDecision> = {}): ClaimDecision {
  return {
    claimId: 'criterion-report',
    claimFingerprint: 'a'.repeat(64),
    verificationFingerprint: 'b'.repeat(64),
    evidenceIds: ['evidence-report-check'],
    verdict: 'UNPROVEN',
    reasonCodes: ['CLAIM_UNSUPPORTED'],
    ...over,
  };
}

function reportWith(claims: ClaimDecision[]): EvidenceDecisionReport {
  return {
    schemaVersion: 1,
    shadow: true,
    advisory: true,
    wouldBlock: false,
    verdict: 'UNPROVEN',
    contractHash: '',
    claims,
    evidence: [],
    issues: [],
    summary: {
      claims: claims.length,
      proven: 0,
      unproven: claims.length,
      evidence: 0,
      stale: 0,
      tampered: 0,
      conflictingClaims: 0,
    },
  };
}

describe('tagClaimsFromEvidenceDecision — derivation from a report', () => {
  it('labels a PROVEN claim as supported and counts it', () => {
    const tagging = tagClaimsFromEvidenceDecision(
      reportWith([claim({ verdict: 'PROVEN', reasonCodes: [] })])
    );
    expect(tagging.available).toBe(true);
    expect(tagging.advisory).toBe(true);
    expect(tagging.wouldBlock).toBe(false);
    expect(tagging.tags).toEqual([
      {
        claimId: 'criterion-report',
        tag: 'supported',
        evidenceIds: ['evidence-report-check'],
        reasonCodes: [],
      },
    ]);
    expect(tagging.summary).toEqual({
      supported: 1,
      conflicting: 0,
      insufficientEvidence: 0,
      unlinked: 0,
      total: 1,
    });
  });

  it('conflicting wins even over a (malformed) PROVEN verdict', () => {
    const tagging = tagClaimsFromEvidenceDecision(
      reportWith([
        claim({ verdict: 'PROVEN', reasonCodes: ['EVIDENCE_CONFLICT'] }),
        claim({
          claimId: 'criterion-other',
          verdict: 'UNPROVEN',
          reasonCodes: ['CLAIM_EVIDENCE_MISSING'],
          evidenceIds: [],
        }),
        claim({
          claimId: 'criterion-weak',
          verdict: 'UNPROVEN',
          reasonCodes: ['EVIDENCE_PROVENANCE_WEAK', 'CLAIM_UNSUPPORTED'],
        }),
      ])
    );
    expect(tagging.tags.map((t) => [t.claimId, t.tag])).toEqual([
      ['criterion-report', 'conflicting'],
      ['criterion-other', 'unlinked'],
      ['criterion-weak', 'insufficient-evidence'],
    ]);
    expect(tagging.summary).toEqual({
      supported: 0,
      conflicting: 1,
      insufficientEvidence: 1,
      unlinked: 1,
      total: 3,
    });
  });

  it('never mutates the report it labels (read-only layer)', () => {
    const report = reportWith([claim({ verdict: 'PROVEN', reasonCodes: [] })]);
    const snapshot = JSON.stringify(report);
    tagClaimsFromEvidenceDecision(report);
    expect(JSON.stringify(report)).toBe(snapshot);
  });

  it('returns an unavailable zeroed tagging for missing/malformed reports', () => {
    for (const bad of [undefined, null, {}, { claims: 'nope' }, { claims: [{}] }]) {
      const tagging = tagClaimsFromEvidenceDecision(
        bad as unknown as EvidenceDecisionReport | undefined
      );
      expect(tagging.available).toBe(false);
      expect(tagging.tags).toEqual([]);
      expect(tagging.summary).toEqual({
        supported: 0,
        conflicting: 0,
        insufficientEvidence: 0,
        unlinked: 0,
        total: 0,
      });
      expect(tagging.wouldBlock).toBe(false);
    }
  });

  it('every tag has ar/en labels (single source for UI chips)', () => {
    const tags: ClaimEvidenceTag[] = [
      'supported',
      'conflicting',
      'insufficient-evidence',
      'unlinked',
    ];
    expect(Object.keys(CLAIM_EVIDENCE_TAG_LABELS).sort()).toEqual([...tags].sort());
    for (const tag of tags) {
      expect(CLAIM_EVIDENCE_TAG_LABELS[tag].ar.length).toBeGreaterThan(0);
      expect(CLAIM_EVIDENCE_TAG_LABELS[tag].en.length).toBeGreaterThan(0);
    }
  });
});

describe('claim evidence tags over the real evaluator (manual conflict gate)', () => {
  it('signed strong support → PROVEN claim tagged supported', async () => {
    const report = await evaluateEvidenceDecision(
      CONTRACT,
      [await signedStrongEvidence()],
      { nowMs: NOW, trustedProvenanceKeys: trustedKeys }
    );
    expect(report.claims[0].verdict).toBe('PROVEN');
    const tagging = tagClaimsFromEvidenceDecision(report);
    expect(tagging.tags[0].tag).toBe('supported');
    expect(tagging.tags[0].evidenceIds).toEqual(['evidence-report-check']);
  });

  it('unsigned support (weak provenance) → insufficient-evidence, never supported', async () => {
    const report = await evaluateEvidenceDecision(CONTRACT, [await unsignedEvidence()], {
      nowMs: NOW,
    });
    expect(report.claims[0].verdict).toBe('UNPROVEN');
    const tagging = tagClaimsFromEvidenceDecision(report);
    expect(tagging.tags[0].tag).toBe('insufficient-evidence');
    expect(tagging.summary.insufficientEvidence).toBe(1);
  });

  it('usable support + usable contradiction → conflicting (hand-built conflict)', async () => {
    const support = await unsignedEvidence({ evidenceId: 'evidence-support' });
    const contradiction = await unsignedEvidence({
      evidenceId: 'evidence-contradiction',
      content: '{"passed":false,"checks":12}',
      relation: 'contradicts',
    });
    const report = await evaluateEvidenceDecision(CONTRACT, [support, contradiction], {
      nowMs: NOW,
    });
    expect(report.claims[0].reasonCodes).toContain('EVIDENCE_CONFLICT');
    const tagging = tagClaimsFromEvidenceDecision(report);
    expect(tagging.tags[0].tag).toBe('conflicting');
    expect(tagging.tags[0].evidenceIds).toEqual(['evidence-support', 'evidence-contradiction']);
    expect(tagging.summary.conflicting).toBe(1);
    // The label is advisory: the report itself still wouldBlock nothing.
    expect(report.wouldBlock).toBe(false);
    expect(tagging.wouldBlock).toBe(false);
  });

  it('no evidence at all → unlinked', async () => {
    const report = await evaluateEvidenceDecision(CONTRACT, [], { nowMs: NOW });
    const tagging = tagClaimsFromEvidenceDecision(report);
    expect(tagging.tags[0].tag).toBe('unlinked');
    expect(tagging.tags[0].evidenceIds).toEqual([]);
    expect(tagging.summary.unlinked).toBe(1);
  });
});
