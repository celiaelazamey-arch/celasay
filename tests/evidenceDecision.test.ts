import { beforeAll, describe, expect, it } from 'vitest';
import {
  evaluateEvidenceDecision,
  hashEvidenceReviewerId,
  hashEvidenceReviewScope,
  sealEvidenceInput,
  signEvidenceProvenance,
  type EvidenceInput,
  type TrustedEvidenceProvenanceKey,
} from '@/lib/evidenceDecision';
import {
  compileShadowIntentContract,
  createIntentContract,
  type IntentContract,
  type IntentContractDraft,
} from '@/lib/intentContract';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const PROVENANCE_KEY_ID = 'test-result-authority-v1';
const HUMAN_KEY_ID = 'reviewer-owner-17-key';
const HUMAN_REVIEWER_ID = 'reviewer-owner-17';
const HUMAN_REVIEW_SCOPE = 'criterion-report';
let provenanceKeyPair: CryptoKeyPair;
let humanKeyPair: CryptoKeyPair;
let trustedProvenanceKeys: ReadonlyMap<string, TrustedEvidenceProvenanceKey>;

beforeAll(async () => {
  provenanceKeyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  humanKeyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  trustedProvenanceKeys = new Map([
    [
      PROVENANCE_KEY_ID,
      {
        publicKey: provenanceKeyPair.publicKey,
        allowedSourceTypes: ['test-result', 'deterministic-check', 'signed-doc'],
        allowedSourceFingerprints: await Promise.all(
          [
            'report-structure-test',
            'second-report-check',
            'ambiguous-goal-test',
            'policy-document-signer',
          ].map(hashEvidenceReviewerId)
        ),
      },
    ],
    [
      HUMAN_KEY_ID,
      {
        publicKey: humanKeyPair.publicKey,
        allowedSourceTypes: ['human-review'],
        allowedSourceFingerprints: [await hashEvidenceReviewerId(HUMAN_REVIEWER_ID)],
        reviewerFingerprint: await hashEvidenceReviewerId(HUMAN_REVIEWER_ID),
        allowedReviewScopeHashes: [await hashEvidenceReviewScope(HUMAN_REVIEW_SCOPE)],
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
const CONTRACT = built.normalized;

async function evidence(
  over: Partial<EvidenceInput> = {},
  contract: IntentContract = CONTRACT
): Promise<EvidenceInput> {
  const sealed = await sealEvidenceInput({
    evidenceId: 'evidence-report-check',
    claimRefs: [contract.acceptanceCriteria[0].id],
    content: '{"passed":true,"checks":12}',
    capturedAtMs: NOW,
    provenance: { sourceType: 'test-result', sourceId: 'report-structure-test' },
    verification: { method: 'deterministic-check', status: 'passed' },
    relation: 'supports',
    ...over,
  });
  const attestation = await signEvidenceProvenance(sealed, {
    keyId: PROVENANCE_KEY_ID,
    privateKey: provenanceKeyPair.privateKey,
  });
  return {
    ...sealed,
    provenance: { ...sealed.provenance, attestation },
  };
}

function evaluate(
  contract: IntentContract,
  inputs: EvidenceInput[],
  nowMs = NOW
) {
  return evaluateEvidenceDecision(contract, inputs, {
    nowMs,
    trustedProvenanceKeys,
  });
}

function canonicalizeForSignature(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeForSignature);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, nested]) => [key, canonicalizeForSignature(nested)])
    );
  }
  return value;
}

function signatureBytesToBase64Url(value: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}

describe('Evidence & Decision Gate v1 — Claim → Evidence → Verdict', () => {
  it('يمنح PROVEN فقط لدليل قوي حديث سليم ومتحقق', async () => {
    const item = await evidence();
    const report = await evaluate(CONTRACT, [item]);

    expect(report).toMatchObject({
      shadow: true,
      advisory: true,
      wouldBlock: false,
      verdict: 'PROVEN',
      contractHash: CONTRACT.contractHash,
      summary: {
        claims: 1,
        proven: 1,
        unproven: 0,
        evidence: 1,
        stale: 0,
        tampered: 0,
        conflictingClaims: 0,
      },
    });
    expect(report.claims[0]).toMatchObject({
      claimId: 'criterion-report',
      verdict: 'PROVEN',
      evidenceIds: ['evidence-report-check'],
      reasonCodes: [],
    });
    expect(report.claims[0].claimFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(report.claims[0].verificationFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(report.evidence[0]).toMatchObject({
      provenance: {
        sourceType: 'test-result',
        attestation: {
          status: 'verified',
          signatureVerified: true,
          sourceAuthorized: true,
        },
      },
      integrity: { algorithm: 'sha256', status: 'valid' },
      freshness: { status: 'fresh', ageDays: 0 },
      verification: { method: 'deterministic-check', status: 'passed' },
      relation: 'supports',
      uncertainty: 'confirmed',
      strong: true,
    });

    const signedDocument = await sealEvidenceInput({
      evidenceId: 'evidence-signed-document',
      claimRefs: ['criterion-report'],
      content: 'Signed policy record confirms the acceptance criterion',
      capturedAtMs: NOW,
      provenance: {
        sourceType: 'signed-doc',
        sourceId: 'policy-document-signer',
      },
      verification: { method: 'signed-record', status: 'passed' },
      relation: 'supports',
    });
    const documentAttestation = await signEvidenceProvenance(signedDocument, {
      keyId: PROVENANCE_KEY_ID,
      privateKey: provenanceKeyPair.privateKey,
    });
    const documentReport = await evaluate(CONTRACT, [
      {
        ...signedDocument,
        provenance: {
          ...signedDocument.provenance,
          attestation: documentAttestation,
        },
      },
    ]);
    expect(documentReport).toMatchObject({
      verdict: 'PROVEN',
      evidence: [
        {
          strong: true,
          provenance: {
            sourceType: 'signed-doc',
            attestation: { status: 'verified', signatureVerified: true },
          },
        },
      ],
    });

    const human = await sealEvidenceInput({
      evidenceId: 'evidence-human-review',
      claimRefs: ['criterion-report'],
      content: 'Reviewer approved the exact acceptance criterion',
      capturedAtMs: NOW,
      provenance: {
        sourceType: 'human-review',
        sourceId: HUMAN_REVIEWER_ID,
        review: {
          reviewerId: HUMAN_REVIEWER_ID,
          scope: HUMAN_REVIEW_SCOPE,
          decision: 'APPROVE',
        },
      },
      verification: { method: 'human-review', status: 'passed' },
      relation: 'supports',
    });
    const humanAttestation = await signEvidenceProvenance(human, {
      keyId: HUMAN_KEY_ID,
      privateKey: humanKeyPair.privateKey,
    });
    const humanReport = await evaluate(CONTRACT, [
      {
        ...human,
        provenance: { ...human.provenance, attestation: humanAttestation },
      },
    ]);
    expect(humanReport.verdict).toBe('PROVEN');
    expect(humanReport.evidence[0].provenance).toMatchObject({
      attestation: {
        status: 'verified',
        signatureVerified: true,
        sourceAuthorized: true,
      },
      review: {
        identityVerified: true,
        scopeBound: true,
        decision: 'APPROVE',
      },
    });

    for (const forgery of [
      {
        review: {
          reviewerId: 'reviewer-impostor',
          scope: HUMAN_REVIEW_SCOPE,
          decision: 'APPROVE' as const,
        },
        relation: 'supports' as const,
        issue: 'EVIDENCE_REVIEW_IDENTITY_UNVERIFIED' as const,
      },
      {
        review: {
          reviewerId: HUMAN_REVIEWER_ID,
          scope: 'criterion-outside-approved-scope',
          decision: 'APPROVE' as const,
        },
        relation: 'supports' as const,
        issue: 'EVIDENCE_REVIEW_SCOPE_UNVERIFIED' as const,
      },
      {
        review: {
          reviewerId: HUMAN_REVIEWER_ID,
          scope: HUMAN_REVIEW_SCOPE,
          decision: 'REJECT' as const,
        },
        relation: 'supports' as const,
        issue: 'EVIDENCE_REVIEW_DECISION_MISMATCH' as const,
      },
    ]) {
      const forgedHuman = await sealEvidenceInput({
        ...human,
        provenance: { ...human.provenance, review: forgery.review },
        relation: forgery.relation,
      });
      const forgedAttestation = await signEvidenceProvenance(forgedHuman, {
        keyId: HUMAN_KEY_ID,
        privateKey: humanKeyPair.privateKey,
      });
      const forgedHumanReport = await evaluate(CONTRACT, [
        {
          ...forgedHuman,
          provenance: {
            ...forgedHuman.provenance,
            attestation: forgedAttestation,
          },
        },
      ]);
      expect(forgedHumanReport.verdict).toBe('UNPROVEN');
      expect(forgedHumanReport.claims[0].reasonCodes).toContain(forgery.issue);
    }
  });

  it('يرفض P-384 في مرحلتي التوقيع والتحقق عندما تعلن الخوارزمية P-256', async () => {
    const signed = await evidence();
    const p384KeyPair = (await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-384' },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;

    await expect(
      signEvidenceProvenance(signed, {
        keyId: 'p384-must-be-rejected',
        privateKey: p384KeyPair.privateKey,
      })
    ).rejects.toThrow('provenance-signing-key-must-be-ecdsa-p256');

    const trustedAttestation = signed.provenance.attestation;
    if (!trustedAttestation) throw new Error('missing trusted test attestation');
    const attestationBody: Record<string, unknown> = { ...trustedAttestation };
    delete attestationBody.signature;
    const canonicalBody = new TextEncoder().encode(
      JSON.stringify(canonicalizeForSignature(attestationBody))
    );
    const p384Signature = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      p384KeyPair.privateKey,
      canonicalBody
    );
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        p384KeyPair.publicKey,
        p384Signature,
        canonicalBody
      )
    ).toBe(true);

    const trustedPolicy = trustedProvenanceKeys.get(PROVENANCE_KEY_ID);
    if (!trustedPolicy) throw new Error('missing trusted provenance policy');
    const p384TrustedKeys = new Map<string, TrustedEvidenceProvenanceKey>([
      [
        PROVENANCE_KEY_ID,
        {
          ...trustedPolicy,
          publicKey: p384KeyPair.publicKey,
        },
      ],
    ]);
    const p384Evidence: EvidenceInput = {
      ...signed,
      provenance: {
        ...signed.provenance,
        attestation: {
          ...trustedAttestation,
          signature: signatureBytesToBase64Url(p384Signature),
        },
      },
    };
    const report = await evaluateEvidenceDecision(CONTRACT, [p384Evidence], {
      nowMs: NOW,
      trustedProvenanceKeys: p384TrustedKeys,
    });

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.evidence[0]).toMatchObject({
      strong: false,
      provenance: {
        attestation: {
          status: 'invalid',
          signatureVerified: false,
          sourceAuthorized: true,
        },
      },
    });
    expect(report.issues).toContainEqual({
      code: 'EVIDENCE_PROVENANCE_INVALID',
      evidenceId: 'evidence-report-check',
    });
  });

  it.each([
    compileShadowIntentContract('Read the report and verify the result in English'),
    compileShadowIntentContract('اقرأ التقرير وتحقق من النتيجة باللغة العربية'),
  ])('الدليل المفقود يبقي الادعاء UNPROVEN بالعربية والإنجليزية', async (contract) => {
    const report = await evaluate(contract, []);
    expect(report.verdict).toBe('UNPROVEN');
    expect(report.claims[0].verdict).toBe('UNPROVEN');
    expect(report.issues).toContainEqual({
      code: 'CLAIM_EVIDENCE_MISSING',
      claimId: 'criterion-1',
    });
    expect(report.wouldBlock).toBe(false);
  });

  it('تغيير المحتوى بعد ختمه يُكشف كتلاعب ولا يثبت الادعاء', async () => {
    const sealed = await evidence();
    const tampered = { ...sealed, content: '{"passed":false,"checks":12}' };
    const report = await evaluate(CONTRACT, [tampered]);

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.evidence[0].integrity.status).toBe('tampered');
    expect(report.summary.tampered).toBe(1);
    expect(report.issues).toContainEqual({
      code: 'EVIDENCE_TAMPERED',
      evidenceId: 'evidence-report-check',
    });

    const attestation = sealed.provenance.attestation;
    if (!attestation) throw new Error('missing test attestation');
    const forgedSignature: EvidenceInput = {
      ...sealed,
      provenance: {
        ...sealed.provenance,
        attestation: {
          ...attestation,
          signature: `${attestation.signature.startsWith('A') ? 'B' : 'A'}${
            attestation.signature.slice(1)
          }`,
        },
      },
    };
    const forgedReport = await evaluate(CONTRACT, [forgedSignature]);
    expect(forgedReport.verdict).toBe('UNPROVEN');
    expect(forgedReport.evidence[0].provenance.attestation).toMatchObject({
      status: 'invalid',
      signatureVerified: false,
    });
    expect(forgedReport.issues).toContainEqual({
      code: 'EVIDENCE_PROVENANCE_INVALID',
      evidenceId: 'evidence-report-check',
    });
  });

  it.each([
    {
      field: 'verification method',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        verification: { ...item.verification, method: 'signed-record' },
      }),
    },
    {
      field: 'verification status',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        verification: { ...item.verification, status: 'failed' },
      }),
    },
    {
      field: 'source identity',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        provenance: { ...item.provenance, sourceId: 'second-report-check' },
      }),
    },
    {
      field: 'source type',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        provenance: { ...item.provenance, sourceType: 'deterministic-check' },
      }),
    },
    {
      field: 'claim references',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        claimRefs: [...item.claimRefs, 'criterion-report'],
      }),
    },
    {
      field: 'relation',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        relation: 'contradicts',
      }),
    },
    {
      field: 'capture time',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        capturedAtMs: NOW - 60_000,
      }),
    },
    {
      field: 'evidence id',
      mutate: (item: EvidenceInput): EvidenceInput => ({
        ...item,
        evidenceId: 'evidence-forged-id',
      }),
    },
  ])(
    'أي تغيير لاحق للتوقيع في $field يُبطل المنشأ ويبقي النتيجة UNPROVEN',
    async ({ mutate }) => {
      const signed = await evidence();
      const forged = mutate(signed);
      const report = await evaluate(CONTRACT, [forged]);

      expect(report.verdict).toBe('UNPROVEN');
      expect(report.claims[0].verdict).toBe('UNPROVEN');
      expect(report.evidence[0].strong).toBe(false);
      expect(report.evidence[0].provenance.attestation).toMatchObject({
        status: 'mismatch',
        signatureVerified: false,
        sourceAuthorized: false,
      });
      expect(report.issues.map((issue) => issue.code)).toContain(
        'EVIDENCE_PROVENANCE_UNVERIFIED'
      );
    }
  );

  it('الدليل الأقدم من حد عدم اليقين يُكشف كقديم', async () => {
    const stale = await evidence({ capturedAtMs: NOW - 181 * 86_400_000 });
    const report = await evaluate(CONTRACT, [stale]);

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.evidence[0].freshness).toEqual({ status: 'stale', ageDays: 181 });
    expect(report.evidence[0].uncertainty).toBe('stale');
    expect(report.issues).toContainEqual({
      code: 'EVIDENCE_STALE',
      evidenceId: 'evidence-report-check',
    });
  });

  it('الدليل الداعم والمتناقض معًا يمنعان PROVEN ويُعلنان التعارض', async () => {
    const support = await evidence();
    const contradiction = await evidence({
      evidenceId: 'evidence-report-contradiction',
      content: '{"passed":false,"checks":12}',
      provenance: { sourceType: 'test-result', sourceId: 'second-report-check' },
      relation: 'contradicts',
    });
    const report = await evaluate(CONTRACT, [support, contradiction]);

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.summary.conflictingClaims).toBe(1);
    expect(report.claims[0].reasonCodes).toContain('EVIDENCE_CONFLICT');
    expect(report.issues).toContainEqual({
      code: 'EVIDENCE_CONFLICT',
      claimId: 'criterion-report',
    });
  });

  it.each([
    { sourceType: 'model-output' as const, method: 'declared-only' as const },
    { sourceType: 'tool-observation' as const, method: 'tool-outcome' as const },
    { sourceType: 'signed-doc' as const, method: 'signed-record' as const },
    {
      sourceType: 'human-review' as const,
      method: 'human-review' as const,
      review: {
        reviewerId: 'reviewer-owner-17',
        scope: 'criterion-report',
        decision: 'APPROVE' as const,
      },
    },
  ])(
    'التصنيف المعلن أو توقيع جهة غير مخولة لا يتحول إلى إثبات: $sourceType',
    async ({ sourceType, method, review }) => {
      const weak = await evidence({
        provenance: {
          sourceType,
          sourceId: 'self-declared-or-wrong-authority',
          ...(review ? { review } : {}),
        },
        verification: { method, status: 'passed' },
      });
      const report = await evaluate(CONTRACT, [weak]);

      expect(report.verdict).toBe('UNPROVEN');
      expect(report.evidence[0].strong).toBe(false);
      expect(report.evidence[0].provenance.attestation.status).toBe('untrusted');
      expect(report.claims[0].reasonCodes).toEqual(
        expect.arrayContaining([
          'EVIDENCE_PROVENANCE_UNVERIFIED',
          'EVIDENCE_PROVENANCE_WEAK',
        ])
      );
      if (sourceType === 'human-review') {
        expect(report.claims[0].reasonCodes).toEqual(
          expect.arrayContaining([
            'EVIDENCE_REVIEW_IDENTITY_UNVERIFIED',
            'EVIDENCE_REVIEW_SCOPE_UNVERIFIED',
          ])
        );
      }
    }
  );

  it('فشل طريقة التحقق يمنع الاعتماد حتى مع provenance قوي', async () => {
    const failed = await evidence({
      verification: { method: 'deterministic-check', status: 'failed' },
    });
    const report = await evaluate(CONTRACT, [failed]);

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.claims[0].reasonCodes).toContain('EVIDENCE_VERIFICATION_FAILED');
  });

  it('مرجع شرط قبول غير موجود يُكشف ولا يُربط صامتًا', async () => {
    const unknown = await evidence({ claimRefs: ['criterion-not-declared'] });
    const report = await evaluate(CONTRACT, [unknown]);

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.evidence[0].linkedClaims).toEqual([]);
    expect(report.issues).toContainEqual({
      code: 'EVIDENCE_REFERENCE_UNKNOWN',
      evidenceId: 'evidence-report-check',
    });
  });

  it('العقد الغامض لا ينتج PROVEN حتى مع دليل قوي الشكل', async () => {
    const contract = compileShadowIntentContract('Improve it somehow and declare success');
    const item = await evidence(
      {
        claimRefs: ['criterion-1'],
        provenance: { sourceType: 'test-result', sourceId: 'ambiguous-goal-test' },
      },
      contract
    );
    const report = await evaluate(contract, [item]);

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.issues.map((issue) => issue.code)).toContain('AMBIGUOUS_GOAL');
  });

  it('التقرير لا يسرّب المحتوى الخام أو sourceId', async () => {
    const canaryContent = 'PRIVATE-EVIDENCE-CANARY-CAIRO';
    const canarySource = 'PRIVATE-SOURCE-CANARY';
    const secretLikeId = `sk-${'z'.repeat(26)}`;
    const item = await evidence({
      evidenceId: secretLikeId,
      content: canaryContent,
      provenance: { sourceType: 'test-result', sourceId: canarySource },
    });
    const report = await evaluate(CONTRACT, [item]);
    const serialized = JSON.stringify(report);

    expect(serialized).not.toContain(canaryContent);
    expect(serialized).not.toContain(canarySource);
    expect(serialized).not.toContain(secretLikeId);
    expect(report.evidence[0].evidenceId).toBe('evidence-1');
    expect(report.evidence[0].integrity.contentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.evidence[0].provenance.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
});
