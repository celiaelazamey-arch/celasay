import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  parseWorkflowRefs,
  evaluateSync,
  REQUIRED_ON_VERCEL,
  WORKFLOW_ONLY,
} from '../tools/syncSecretsToVercel.mjs';

/**
 * [4] — the workflow-refs ⇄ Vercel comparison. Three properties matter:
 *   1. every reference in .github/workflows is CLASSIFIED (no silent policy
 *      holes — an unclassified ref fails the gate until someone cites
 *      ENV-MATRIX and puts it on a side);
 *   2. required names missing from the live Vercel env list fail;
 *   3. without a token the tool reports untested-live (exit 2) instead of
 *      pretending a comparison happened.
 */

const REPO_REFS = parseWorkflowRefs();

describe('parseWorkflowRefs — the real workflow tree', () => {
  it('finds the known workflow references', () => {
    expect(REPO_REFS).toContain('vars.CELASAY_APPROVED_PROJECT_REF');
    expect(REPO_REFS).toContain('secrets.VERCEL_TOKEN');
    expect(REPO_REFS).toContain('secrets.VERCEL_DEPLOY_HOOK_URL');
    expect(REPO_REFS.length).toBeGreaterThanOrEqual(10);
  });

  it('every reference is classified — REQUIRED_ON_VERCEL or WORKFLOW_ONLY', () => {
    const undeclared = evaluateSync({ refs: REPO_REFS, vercelEnvNames: [] }).undeclared;
    expect(
      undeclared,
      `classify these refs in tools/syncSecretsToVercel.mjs citing docs/ENV-MATRIX.md: ${undeclared.join(', ')}`
    ).toEqual([]);
  });

  it('the policy sides do not overlap', () => {
    for (const ref of REQUIRED_ON_VERCEL.keys()) {
      expect(WORKFLOW_ONLY.has(ref), `${ref} is on both sides`).toBe(false);
    }
  });
});

describe('evaluateSync — drift detection on names only', () => {
  const allRequiredOnVercel = [...REQUIRED_ON_VERCEL.keys()].map(ref =>
    ref.replace(/^(?:vars|secrets)\./, '')
  );

  it('is clean when every required name exists on Vercel', () => {
    const result = evaluateSync({ refs: REPO_REFS, vercelEnvNames: allRequiredOnVercel });
    expect(result.ok).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it('fails when a required name is missing from Vercel', () => {
    const result = evaluateSync({
      refs: REPO_REFS,
      vercelEnvNames: allRequiredOnVercel.filter(name => name !== 'CRON_SECRET'),
    });
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('secrets.CRON_SECRET');
  });

  it('never requires a workflow-only name on Vercel', () => {
    const result = evaluateSync({ refs: REPO_REFS, vercelEnvNames: allRequiredOnVercel });
    expect(result.missing.some(ref => WORKFLOW_ONLY.has(ref))).toBe(false);
  });

  it('fails on a reference the policy has not classified', () => {
    const result = evaluateSync({
      refs: [...REPO_REFS, 'secrets.SOME_NEW_UNDECLARED_THING'],
      vercelEnvNames: allRequiredOnVercel,
    });
    expect(result.ok).toBe(false);
    expect(result.undeclared).toContain('secrets.SOME_NEW_UNDECLARED_THING');
  });
});

describe('CLI — a gap is never mistaken for a measurement', () => {
  it('exits 2 (untested-live) without VERCEL_TOKEN', () => {
    const env = { ...process.env, VERCEL_TOKEN: '', VERCEL_PROJECT_ID: '', VERCEL_TEAM_ID: '' };
    let status = 0;
    let stderr = '';
    try {
      execFileSync('node', ['tools/syncSecretsToVercel.mjs'], { env, stdio: 'pipe' });
    } catch (error) {
      status = (error as { status?: number }).status ?? 1;
      stderr = String((error as { stderr?: Buffer }).stderr ?? '');
    }
    expect(status).toBe(2);
    expect(stderr).toContain('UNTESTED-LIVE');
  });
});
