import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { validateManifest } from '../tools/ghGateShared.mjs';

function base() {
  return {
    schemaVersion: 1,
    baselineMain: 'f'.repeat(40),
    production: {
      planCardEnabled: false,
      gates: {
        D1: 'inactive-no-approved-policies',
        D2: 'inactive-no-independent-inventory',
        D3: 'inactive-collector-not-wired',
        D4: 'inactive',
        SA1: 'core-merged-inert-#291-not-wired',
      },
    },
    security: { codeScanning: { branch: 'main', openAtBaseline: 6 } },
    prs: {
      activeQueue: [283, 280, 277, 271],
      mergePolicy:
        'per-PR explicit owner approval; no auto-merge; no --admin except documented one-time exception',
    },
    artefacts: {
      requireOfficialGenerators: true,
      requirePrecommitCheck: true,
      regenerationLoop: 'add files -> eval:retrieval -> precommit -> precommit --check',
    },
  };
}

describe('validateManifest (ADR-001 manifest contract)', () => {
  it('accepts a well-formed manifest', () => {
    expect(validateManifest(base()).ok).toBe(true);
  });
  it('rejects a wrong mergePolicy', () => {
    const m = base();
    m.prs.mergePolicy = 'auto-merge allowed';
    expect(validateManifest(m).ok).toBe(false);
  });
  it('rejects a bad gate value', () => {
    const m = base();
    m.production.gates.D1 = 'bogus';
    const r = validateManifest(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.includes('D1'))).toBe(true);
  });
  it('rejects a non-40-char baselineMain', () => {
    const m = base();
    m.baselineMain = 'abc';
    expect(validateManifest(m).ok).toBe(false);
  });
  it('rejects a missing gate key', () => {
    const m = base();
    // @ts-expect-error delete for negative test
    delete m.production.gates.SA1;
    expect(validateManifest(m).ok).toBe(false);
  });
});

describe('prStackManifest.mjs CLI', () => {
  it('passes a valid manifest fixture', () => {
    const out = execSync('node tools/prStackManifest.mjs tests/fixtures/pr-stack-manifest.valid.json', {
      encoding: 'utf8',
    });
    expect(out).toContain('manifest valid');
  });
  it('rejects an invalid manifest fixture', () => {
    let code = 0;
    try {
      execSync('node tools/prStackManifest.mjs tests/fixtures/pr-stack-manifest.invalid.json', {
        encoding: 'utf8',
      });
    } catch (e) {
      code = (e as { status?: number }).status ?? 1;
    }
    expect(code).toBe(1);
  });
});
