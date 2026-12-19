#!/usr/bin/env node
/**
 * Emit a short-lived artifact only after the complete Node 24/26 `verify` matrix
 * has succeeded. The report is tied to the exact Git tree tested and is not a
 * production database or deployment claim.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REQUIRED_NODE_MAJORS = [24, 26];

export const ARCHITECTURE_GATES = [
  {
    id: 'gate:database-inventory',
    testPaths: ['tests/systemArchitecture.test.ts', 'tests/semanticProbeSql.test.ts'],
  },
  {
    id: 'gate:semantic-probe-view-acl',
    testPaths: ['tests/semanticProbeSql.test.ts'],
  },
  {
    id: 'gate:rest-method-access',
    testPaths: ['tests/apiAccessMatrix.test.ts', 'tests/systemArchitecture.test.ts'],
  },
  {
    id: 'gate:nexus-rate-61',
    testPaths: ['tests/nexusMap.test.ts'],
  },
  {
    id: 'gate:app-router-pages',
    testPaths: ['tests/systemArchitecture.test.ts'],
  },
];

const VERIFY_STEPS = [
  'npm run lint',
  'npx tsc --noEmit',
  'npm test',
  'npm run test:coverage',
  'node tools/precommit.mjs --check',
  'node tools/nodeTestSuite.mjs',
  'python3 -m unittest discover -s tests -p test_*.py',
  'npm run build',
];

const SHA_RE = /^[0-9a-f]{40}$/i;

/**
 * @typedef {object} ArchitectureAttestationInput
 * @property {string} testedCommitSha
 * @property {string} checkedOutCommitSha
 * @property {string} testedTreeSha
 * @property {number[]} verifiedNodeMajors
 * @property {boolean} workingTreeClean
 * @property {string} verifyJobResult
 * @property {string} generatedAt
 * @property {string} runId
 * @property {string} runAttempt
 * @property {string} workflowName
 * @property {string} runUrl
 * @property {string} eventName
 * @property {string|null} [pullRequestHeadSha]
 */

/** @param {ArchitectureAttestationInput} input */
export function buildArchitectureCiAttestation(input) {
  if (!SHA_RE.test(input.testedCommitSha) || !SHA_RE.test(input.checkedOutCommitSha)) {
    throw new Error('A full 40-character commit SHA is required.');
  }
  if (input.testedCommitSha !== input.checkedOutCommitSha) {
    throw new Error('The artifact commit must equal the checked-out commit that was tested.');
  }
  if (!SHA_RE.test(input.testedTreeSha)) throw new Error('A full Git tree SHA is required.');
  if (!input.workingTreeClean) throw new Error('Refusing to attest a dirty worktree.');
  if (input.verifyJobResult !== 'success') throw new Error('The Node verify matrix has not succeeded.');
  const verifiedNodeMajors = [...new Set(input.verifiedNodeMajors)].sort((a, b) => a - b);
  if (JSON.stringify(verifiedNodeMajors) !== JSON.stringify(REQUIRED_NODE_MAJORS)) {
    throw new Error(`Expected successful Node ${REQUIRED_NODE_MAJORS.join(' and ')} jobs.`);
  }
  const generatedAtMs = Date.parse(input.generatedAt);
  if (!Number.isFinite(generatedAtMs)) throw new Error('A valid UTC verification timestamp is required.');
  if (!input.runId || !input.runAttempt || !input.workflowName || !input.runUrl) {
    throw new Error('The GitHub Actions run identity is incomplete.');
  }
  if (input.pullRequestHeadSha && !SHA_RE.test(input.pullRequestHeadSha)) {
    throw new Error('The pull request head SHA is malformed.');
  }

  return {
    schemaVersion: 1,
    evidenceType: 'architecture-ci-attestation',
    status: 'Verified',
    classification: 'source',
    confidence: 'high',
    verifiedAt: new Date(generatedAtMs).toISOString(),
    commit: {
      testedSha: input.testedCommitSha.toLowerCase(),
      testedTreeSha: input.testedTreeSha.toLowerCase(),
      pullRequestHeadSha: input.pullRequestHeadSha?.toLowerCase() ?? null,
    },
    workflow: {
      name: input.workflowName,
      event: input.eventName,
      runId: input.runId,
      runAttempt: input.runAttempt,
      runUrl: input.runUrl,
      verifyJobResult: input.verifyJobResult,
    },
    nodeMatrix: {
      required: REQUIRED_NODE_MAJORS,
      verified: verifiedNodeMajors,
    },
    gates: ARCHITECTURE_GATES.map(({ id, testPaths }) => ({
      id,
      status: 'Verified',
      testPaths,
      result: 'passed',
    })),
    completedSteps: VERIFY_STEPS,
    knownGaps: [
      'This attests repository checks at testedSha/testedTreeSha only.',
      'It does not prove live Supabase grants, live connector status, or deployed Vercel routes.',
      'Playwright end-to-end checks are a separate job and are not a prerequisite for this architecture attestation.',
      'For pull requests, testedSha is the merge ref; pullRequestHeadSha names the proposed branch commit.',
    ],
  };
}

export function serializeArchitectureEvidence(report) {
  const content = `${JSON.stringify(report, null, 2)}\n`;
  const sha256 = createHash('sha256').update(content, 'utf8').digest('hex');
  return { content, sha256 };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function main(argv = process.argv.slice(2), env = process.env) {
  const outputPath = argv[0];
  if (!outputPath) throw new Error('Usage: node tools/architectureEvidence.mjs <output-json-path>');
  if (env.GITHUB_ACTIONS !== 'true') throw new Error('This attestation can only be emitted in GitHub Actions.');

  const testedCommitSha = env.TESTED_COMMIT_SHA ?? env.GITHUB_SHA ?? '';
  const checkedOutCommitSha = git(['rev-parse', 'HEAD']);
  const testedTreeSha = git(['rev-parse', 'HEAD^{tree}']);
  const workingTreeClean = git(['status', '--porcelain', '--untracked-files=all']) === '';
  const verifiedNodeMajors = (env.VERIFIED_NODE_MAJORS ?? '').split(',').map((value) => Number(value.trim()));
  const runId = env.GITHUB_RUN_ID ?? '';
  const runAttempt = env.GITHUB_RUN_ATTEMPT ?? '';
  const serverUrl = (env.GITHUB_SERVER_URL ?? '').replace(/\/+$/, '');
  const repository = (env.GITHUB_REPOSITORY ?? '').replace(/^\/+|\/+$/g, '');
  const runUrl = serverUrl && repository && runId ? `${serverUrl}/${repository}/actions/runs/${runId}` : '';
  const report = buildArchitectureCiAttestation({
    testedCommitSha,
    checkedOutCommitSha,
    testedTreeSha,
    verifiedNodeMajors,
    workingTreeClean,
    verifyJobResult: env.VERIFY_JOB_RESULT ?? '',
    generatedAt: new Date().toISOString(),
    runId,
    runAttempt,
    workflowName: env.GITHUB_WORKFLOW ?? '',
    runUrl,
    eventName: env.GITHUB_EVENT_NAME ?? '',
    pullRequestHeadSha: env.PR_HEAD_SHA || null,
  });
  const destination = resolve(outputPath);
  const { content, sha256 } = serializeArchitectureEvidence(report);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, content, 'utf8');
  writeFileSync(`${destination}.sha256`, `${sha256}  ${basename(destination)}\n`, 'utf8');
  console.log(`architecture evidence: ${report.status} · ${report.commit.testedSha} · Node ${report.nodeMatrix.verified.join('/')} · sha256 ${sha256}`);
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`architecture evidence: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
