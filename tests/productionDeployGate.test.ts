import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DEPLOY_WORKFLOW = '.github/workflows/deploy-production.yml';
const POST_DEPLOY_WORKFLOW = '.github/workflows/post-deploy-verify.yml';
const SHA = 'a'.repeat(40);
const REQUIRED_JOBS = [
  'verify (24)',
  'verify (26)',
  'e2e',
  'Architecture evidence attestation',
  'Live PostgreSQL isolation gate (test:postgres)',
];

type Fixture = {
  workflow: Record<string, unknown>;
  runs: Record<string, unknown>;
  jobs: Record<string, unknown>;
};

function ciGateScript(): string {
  const lines = readFileSync(DEPLOY_WORKFLOW, 'utf8').split('\n');
  const step = lines.findIndex((line) => line.includes('name: Verify CI run identity, head_sha, and required jobs'));
  expect(step).toBeGreaterThan(-1);
  const run = lines.findIndex((line, index) => index > step && line === '        run: |');
  expect(run).toBeGreaterThan(step);
  let end = run + 1;
  while (end < lines.length) {
    const line = lines[end];
    const indentation = line.length - line.trimStart().length;
    if (line.trim() && indentation <= 8) break;
    end += 1;
  }
  return lines
    .slice(run + 1, end)
    .map((line) => (line.startsWith('          ') ? line.slice(10) : line))
    .join('\n');
}

function fixture(overrides: {
  runSha?: string;
  runWorkflowId?: number;
  runConclusion?: string;
  runStatus?: string;
  emptyRuns?: boolean;
  jobs?: Array<Record<string, unknown>>;
} = {}): Fixture {
  const runSha = overrides.runSha ?? SHA;
  const run = {
    id: 900,
    workflow_id: overrides.runWorkflowId ?? 77,
    path: '.github/workflows/ci.yml',
    head_sha: runSha,
    head_branch: 'main',
    event: 'push',
    created_at: '2026-12-29T00:00:00Z',
    status: overrides.runStatus ?? 'completed',
    conclusion: overrides.runConclusion ?? 'success',
  };
  const jobs = overrides.jobs ?? REQUIRED_JOBS.map((name) => ({
    run_id: 900,
    head_sha: SHA,
    name,
    status: 'completed',
    conclusion: 'success',
  }));
  const runs = overrides.emptyRuns ? [] : [run];
  return {
    workflow: { id: 77, path: '.github/workflows/ci.yml', state: 'active' },
    runs: { total_count: runs.length, workflow_runs: runs },
    jobs: { total_count: jobs.length, jobs },
  };
}

function runGate(data: Fixture, targetSha = SHA, githubRef = 'refs/heads/main') {
  const dir = mkdtempSync(join(tmpdir(), 'production-deploy-gate-'));
  const fakeGh = join(dir, 'gh');
  writeFileSync(
    fakeGh,
    `#!/usr/bin/env node
const fixtures = JSON.parse(process.env.GATE_FIXTURES);
const url = process.argv[process.argv.length - 1];
let data;
if (url.endsWith('/actions/workflows/ci.yml')) data = fixtures.workflow;
else if (url.includes('/runs?')) data = fixtures.runs;
else if (url.includes('/jobs?')) data = fixtures.jobs;
else { console.error('unexpected URL: ' + url); process.exit(2); }
console.log(JSON.stringify(data));
`,
  );
  chmodSync(fakeGh, 0o755);
  const script = join(dir, 'gate.sh');
  writeFileSync(script, ciGateScript());
  const result = spawnSync('bash', ['-eo', 'pipefail', script], {
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH ?? ''}`,
      GATE_FIXTURES: JSON.stringify(data),
      TARGET_SHA: targetSha,
      GITHUB_REF: githubRef,
      GH_REPO: 'owner/repo',
      GH_TOKEN: 'offline-test-token',
      CI_GATE_TIMEOUT_MS: '0',
      CI_GATE_POLL_MS: '1',
    },
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('production deployment CI gate', () => {
  it('accepts a successful CI run and jobs bound to the exact deployment SHA', () => {
    const result = runGate(fixture());
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`CI gate passed for ${SHA}`);
    expect(result.stdout).toContain('run=900');
  });

  it('fails closed for a SHA mismatch, wrong run identity, or mismatched job SHA', () => {
    const mismatchedRun = runGate(fixture({ runSha: 'b'.repeat(40) }));
    expect(mismatchedRun.status).not.toBe(0);
    expect(mismatchedRun.stderr).toContain('different head_sha');

    const wrongWorkflow = runGate(fixture({ runWorkflowId: 78 }));
    expect(wrongWorkflow.status).not.toBe(0);
    expect(wrongWorkflow.stderr).toContain('different workflow');

    const wrongRef = runGate(fixture(), SHA, 'refs/heads/arena/not-main');
    expect(wrongRef.status).not.toBe(0);
    expect(wrongRef.stderr).toContain('refs/heads/main');

    const jobs = REQUIRED_JOBS.map((name, index) => ({
      run_id: 900,
      head_sha: index === 0 ? 'b'.repeat(40) : SHA,
      name,
      status: 'completed',
      conclusion: 'success',
    }));
    const mismatchedJob = runGate(fixture({ jobs }));
    expect(mismatchedJob.status).not.toBe(0);
    expect(mismatchedJob.stderr).toContain('different head_sha');
  });

  it('fails closed when CI is missing, failed, or cancelled', () => {
    for (const data of [
      fixture({ emptyRuns: true }),
      fixture({ runConclusion: 'failure' }),
      fixture({ runConclusion: 'cancelled' }),
    ]) {
      const result = runGate(data);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('CI gate refused');
    }
  });

  it('keeps deploy behind the gate and runs identity/isolation checks after both deployment event paths', () => {
    const deploy = readFileSync(DEPLOY_WORKFLOW, 'utf8');
    const deployJob = deploy.slice(deploy.indexOf('\n  deploy:'), deploy.indexOf('\n  readiness:'));
    expect(deployJob).toContain('needs: ci_gate');
    expect(deployJob).toContain('environment: Production');

    const post = readFileSync(POST_DEPLOY_WORKFLOW, 'utf8');
    // workflow_run preserves both original deployment events (push:main and
    // workflow_dispatch) without a concurrent, duplicate push verification.
    expect(post).toContain('  workflow_run:\n    workflows: [Deploy production]\n    types: [completed]');
    expect(post).not.toMatch(/on:\n  push:/);
    expect(post).toContain('  workflow_dispatch:');
    expect(post).toContain('github.event.workflow_run.head_sha');
    expect(post.match(/ref: \$\{\{ github\.event_name/g) ?? []).toHaveLength(2);
    const account = post.slice(post.indexOf('\n  account-check:'));
    expect(account).toContain('name: Production identity and simulated account isolation');
    expect(account).toContain('if: always()');
    expect(
      account
        .split('\n')
        .filter((line) => line.trim().startsWith('if:'))
        .map((line) => line.trim()),
    ).toEqual(['if: always()', 'if: success() || failure()']);
    expect(account).toContain('tools/productionIdentity.mjs');
    expect(account).toContain('e2e/account-isolation.spec.ts');
  });
});
