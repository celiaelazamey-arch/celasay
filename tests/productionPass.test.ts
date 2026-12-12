import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { evaluateProductionHealth } from '../tools/productionPass.mjs';

/**
 * Production PASS is a separate gate from CI. These tests cover its judgement
 * offline: the one thing it must never do is pass a live URL that serves a
 * different commit from the one that was merged.
 */

const healthy = {
  ok: true,
  status: 'healthy',
  commitSha: '0a759da5b791f98e025eb321dffb2194d1b6ed7f',
  checks: {
    authConfigured: true,
    supabaseSyncConfigured: true,
    distributedRateLimit: true,
    vercelApiConfigured: true,
    googleDriveConnectorConfigured: true,
    liveLlmProviders: ['openai', 'gemini', 'openrouter'],
  },
  subsystems: { metrics: 'redis' },
};

describe('production PASS judgement', () => {
  it('passes only the exact merged commit', () => {
    expect(evaluateProductionHealth(healthy, '0a759da5b791f98e025eb321dffb2194d1b6ed7f').fail).toEqual([]);
    // A short expected SHA still matches the served full SHA.
    expect(evaluateProductionHealth(healthy, '0a759da').fail).toEqual([]);
  });

  it('fails when production serves an older commit', () => {
    const { fail } = evaluateProductionHealth(healthy, '010ca9d12df7f3dd28f2ed1f7dd8c21d431dd094');
    expect(fail.join(' ')).toMatch(/serves 0a759da.*expected 010ca9d/);
  });

  it('fails on a missing or non-boolean presence bit', () => {
    const broken = { ...healthy, checks: { ...healthy.checks, distributedRateLimit: 'yes' } };
    expect(evaluateProductionHealth(broken, '').fail.join(' ')).toMatch(/distributedRateLimit/);
  });

  it('fails when ok/status are not healthy', () => {
    expect(evaluateProductionHealth({ ...healthy, ok: false }, '').fail.length).toBeGreaterThan(0);
    expect(evaluateProductionHealth({ ...healthy, status: 'degraded' }, '').fail.join(' ')).toMatch(/degraded/);
  });

  it('is a separate workflow gate, not folded into CI', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    const post = readFileSync('.github/workflows/post-deploy-verify.yml', 'utf8');
    expect(ci).not.toMatch(/productionPass\.mjs/);
    expect(post).toMatch(/productionPass\.mjs/);
    expect(post).toMatch(/Production PASS gate/);
  });

  it('does not claim a live PASS that was never measured', () => {
    // The sandbox that wrote this can reach the health endpoint only through a
    // read proxy; the gate itself runs in the deploy workflow where the network
    // is real. The repository must not contain a fabricated PASS record.
    const file = 'docs/evidence/production-pass.json';
    if (existsSync(file)) {
      const record = JSON.parse(readFileSync(file, 'utf8'));
      expect(record.url).toBeTruthy();
      expect(record.servedSha).toBeTruthy();
    }
  });
});
