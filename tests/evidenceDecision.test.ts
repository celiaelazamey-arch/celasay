import { describe, expect, it } from 'vitest';
import {
  evaluateEvidenceDecision,
  sealEvidenceInput,
  type EvidenceInput,
} from '@/lib/evidenceDecision';
import {
  compileShadowIntentContract,
  createIntentContract,
  type IntentContract,
  type IntentContractDraft,
} from '@/lib/intentContract';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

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
  return sealEvidenceInput({
    evidenceId: 'evidence-report-check',
    claimRefs: [contract.acceptanceCriteria[0].id],
    content: '{"passed":true,"checks":12}',
    capturedAtMs: NOW,
    provenance: { sourceType: 'test-result', sourceId: 'report-structure-test' },
    verification: { method: 'deterministic-check', status: 'passed' },
    relation: 'supports',
    ...over,
  });
}

describe('Evidence & Decision Gate v1 — Claim → Evidence → Verdict', () => {
  it('يمنح PROVEN فقط لدليل قوي حديث سليم ومتحقق', async () => {
    const item = await evidence();
    const report = await evaluateEvidenceDecision(CONTRACT, [item], { nowMs: NOW });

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
      provenance: { sourceType: 'test-result' },
      integrity: { algorithm: 'sha256', status: 'valid' },
      freshness: { status: 'fresh', ageDays: 0 },
      verification: { method: 'deterministic-check', status: 'passed' },
      relation: 'supports',
      uncertainty: 'confirmed',
      strong: true,
    });
  });

  it.each([
    compileShadowIntentContract('Read the report and verify the result in English'),
    compileShadowIntentContract('اقرأ التقرير وتحقق من النتيجة باللغة العربية'),
  ])('الدليل المفقود يبقي الادعاء UNPROVEN بالعربية والإنجليزية', async (contract) => {
    const report = await evaluateEvidenceDecision(contract, [], { nowMs: NOW });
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
    const report = await evaluateEvidenceDecision(CONTRACT, [tampered], { nowMs: NOW });

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.evidence[0].integrity.status).toBe('tampered');
    expect(report.summary.tampered).toBe(1);
    expect(report.issues).toContainEqual({
      code: 'EVIDENCE_TAMPERED',
      evidenceId: 'evidence-report-check',
    });
  });

  it('الدليل الأقدم من حد عدم اليقين يُكشف كقديم', async () => {
    const stale = await evidence({ capturedAtMs: NOW - 181 * 86_400_000 });
    const report = await evaluateEvidenceDecision(CONTRACT, [stale], { nowMs: NOW });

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
    const report = await evaluateEvidenceDecision(CONTRACT, [support, contradiction], {
      nowMs: NOW,
    });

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
  ])('قول النموذج أو ملاحظة الأداة وحدهما لا يتحولان إلى إثبات: $sourceType', async ({ sourceType, method }) => {
    const weak = await evidence({
      provenance: { sourceType, sourceId: 'weak-source' },
      verification: { method, status: 'passed' },
    });
    const report = await evaluateEvidenceDecision(CONTRACT, [weak], { nowMs: NOW });

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.evidence[0].strong).toBe(false);
    expect(report.claims[0].reasonCodes).toContain('EVIDENCE_PROVENANCE_WEAK');
  });

  it('فشل طريقة التحقق يمنع الاعتماد حتى مع provenance قوي', async () => {
    const failed = await evidence({
      verification: { method: 'deterministic-check', status: 'failed' },
    });
    const report = await evaluateEvidenceDecision(CONTRACT, [failed], { nowMs: NOW });

    expect(report.verdict).toBe('UNPROVEN');
    expect(report.claims[0].reasonCodes).toContain('EVIDENCE_VERIFICATION_FAILED');
  });

  it('مرجع شرط قبول غير موجود يُكشف ولا يُربط صامتًا', async () => {
    const unknown = await evidence({ claimRefs: ['criterion-not-declared'] });
    const report = await evaluateEvidenceDecision(CONTRACT, [unknown], { nowMs: NOW });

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
    const report = await evaluateEvidenceDecision(contract, [item], { nowMs: NOW });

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
    const report = await evaluateEvidenceDecision(CONTRACT, [item], { nowMs: NOW });
    const serialized = JSON.stringify(report);

    expect(serialized).not.toContain(canaryContent);
    expect(serialized).not.toContain(canarySource);
    expect(serialized).not.toContain(secretLikeId);
    expect(report.evidence[0].evidenceId).toBe('evidence-1');
    expect(report.evidence[0].integrity.contentSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.evidence[0].provenance.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
});
