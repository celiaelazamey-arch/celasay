import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ARCHITECTURE_GATES,
  buildArchitectureCiAttestation,
  REQUIRED_NODE_MAJORS,
  serializeArchitectureEvidence,
} from '../tools/architectureEvidence.mjs';
import { evaluateArchitectureEvidence } from '@/lib/architectureEvidence';

const COMMIT = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const VERIFIED_AT = '2026-12-19T12:00:00.000Z';

function validInput() {
  return {
    testedCommitSha: COMMIT,
    checkedOutCommitSha: COMMIT,
    testedTreeSha: TREE,
    verifiedNodeMajors: [24, 26],
    workingTreeClean: true,
    verifyJobResult: 'success',
    generatedAt: VERIFIED_AT,
    runId: '123456789',
    runAttempt: '1',
    workflowName: 'CI',
    runUrl: 'https://github.com/example/repo/actions/runs/123456789',
    eventName: 'push',
    pullRequestHeadSha: null,
  };
}

describe('architecture evidence engine', () => {
  it('verifies only a clean, successful Node 24/26 matrix bound to the tested tree', () => {
    const report = buildArchitectureCiAttestation(validInput());
    expect(report).toMatchObject({
      status: 'Verified',
      classification: 'source',
      confidence: 'high',
      verifiedAt: VERIFIED_AT,
      commit: { testedSha: COMMIT, testedTreeSha: TREE, pullRequestHeadSha: null },
      nodeMatrix: { required: [24, 26], verified: [24, 26] },
      workflow: { verifyJobResult: 'success', runId: '123456789' },
    });
    expect(report.gates.map((gate) => gate.id)).toEqual(ARCHITECTURE_GATES.map((gate) => gate.id));
    expect(report.gates.every((gate) => gate.testPaths.length > 0)).toBe(true);
    expect(report.gates.find((gate) => gate.id === 'gate:database-inventory')?.testPaths).toEqual([
      'tests/systemArchitecture.test.ts',
      'tests/semanticProbeSql.test.ts',
    ]);
    expect(report.gates.find((gate) => gate.id === 'gate:semantic-probe-view-acl')?.testPaths)
      .toEqual(['tests/semanticProbeSql.test.ts']);
    expect(report.knownGaps.join(' ')).toMatch(/does not prove live Supabase grants/);
    expect(report.knownGaps.join(' ')).toMatch(/Playwright end-to-end checks are a separate job/);
    const serialized = serializeArchitectureEvidence(report);
    expect(serialized.content.endsWith('\n')).toBe(true);
    expect(serialized.sha256).toBe(createHash('sha256').update(serialized.content, 'utf8').digest('hex'));
  });

  it('refuses a different tested commit, dirty worktree, failed matrix, or missing Node major', () => {
    expect(() => buildArchitectureCiAttestation({ ...validInput(), checkedOutCommitSha: 'c'.repeat(40) })).toThrow(/must equal/);
    expect(() => buildArchitectureCiAttestation({ ...validInput(), workingTreeClean: false })).toThrow(/dirty worktree/);
    expect(() => buildArchitectureCiAttestation({ ...validInput(), verifyJobResult: 'failure' })).toThrow(/has not succeeded/);
    expect(() => buildArchitectureCiAttestation({ ...validInput(), verifiedNodeMajors: [24] })).toThrow(/Node 24 and 26/);
  });

  it('keeps PR merge-tree identity separate from the proposed head commit', () => {
    const report = buildArchitectureCiAttestation({
      ...validInput(),
      testedCommitSha: COMMIT,
      checkedOutCommitSha: COMMIT,
      eventName: 'pull_request',
      pullRequestHeadSha: 'c'.repeat(40),
    });
    expect(report.commit).toEqual({
      testedSha: COMMIT,
      testedTreeSha: TREE,
      pullRequestHeadSha: 'c'.repeat(40),
    });
  });

  it('reads the required 24/26 matrix and emits an artifact only after that matrix', () => {
    expect(REQUIRED_NODE_MAJORS).toEqual([24, 26]);
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(workflow).toMatch(/matrix:\s*\n\s*node:\s*\[24, 26\]/);
    expect(workflow).toMatch(/architecture-evidence:[\s\S]*?needs:\s*verify/);
    expect(workflow).toContain('tools/architectureEvidence.mjs');
    expect(workflow).toContain('architecture-evidence-${{ github.sha }}');
    expect(workflow).toContain('architecture-evidence.json.sha256');
  });

  it('does not promote absent, stale, mismatched, failed, or non-live observations', () => {
    const current = {
      classification: 'source' as const,
      currentFingerprint: 'source-hash',
      verifiedFingerprint: 'source-hash',
      testResult: 'passed' as const,
      verifiedAt: VERIFIED_AT,
      maxAgeMs: 60_000,
      currentCommitSha: COMMIT,
      verifiedCommitSha: COMMIT,
    };
    const now = Date.parse(VERIFIED_AT) + 30_000;

    expect(evaluateArchitectureEvidence({ ...current, verifiedAt: null }, now)).toBe('Unknown');
    expect(evaluateArchitectureEvidence({ ...current, currentCommitSha: null }, now)).toBe('Unknown');
    expect(evaluateArchitectureEvidence({ ...current, testResult: 'failed' }, now)).toBe('Mismatch');
    expect(evaluateArchitectureEvidence({ ...current, classification: 'unverified', testResult: 'failed' }, now)).toBe('Mismatch');
    expect(evaluateArchitectureEvidence({ ...current, testResult: 'failed', verifiedCommitSha: 'c'.repeat(40) }, now)).toBe('Stale');
    expect(evaluateArchitectureEvidence({ ...current, testResult: 'failed', verifiedAt: null }, now)).toBe('Unknown');
    expect(evaluateArchitectureEvidence({ ...current, verifiedFingerprint: 'other' }, now)).toBe('Stale');
    expect(evaluateArchitectureEvidence({ ...current, verifiedCommitSha: 'c'.repeat(40) }, now)).toBe('Stale');
    expect(evaluateArchitectureEvidence({ ...current, classification: 'live', liveObservation: false }, now)).toBe('Unknown');
    expect(evaluateArchitectureEvidence({ ...current, classification: 'unverified' }, now)).toBe('Unknown');
    expect(evaluateArchitectureEvidence(current, now)).toBe('Verified');
    expect(evaluateArchitectureEvidence(current, now + 120_000)).toBe('Stale');
  });
});
