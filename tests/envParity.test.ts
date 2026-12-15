import { describe, expect, it } from 'vitest';
import {
  parseEnvExample,
  parseMatrixKeys,
  evaluateParity,
  loadParity,
} from '../tools/envParity.mjs';

/**
 * [6] `.env.example` ⇄ `docs/ENV-MATRIX.md` parity: a name declared in one
 * place and missing in the other is how configuration drift starts — so both
 * directions are gated, with exemptions that must carry a reason (the
 * allowlist is data, not code, and every entry explains itself).
 */

describe('parsers', () => {
  it('reads KEY= lines from .env.example and ignores comments/indented lines', () => {
    const keys = parseEnvExample('# comment\nFOO=\n  INDENTED=1\nBAR_2=x\nbad=\n');
    expect([...keys]).toEqual(['FOO', 'BAR_2']);
  });

  it('reads backticked keys from the first cell of matrix rows, including · pairs', () => {
    const keys = parseMatrixKeys(
      '| note |\n|---|\n| `ALPHA` · `BETA` | اختياري | x |\n| plain text | y |\n'
    );
    expect([...keys]).toEqual(['ALPHA', 'BETA']);
  });
});

describe('evaluateParity — both directions', () => {
  it('is ok when the sets match exactly', () => {
    const result = evaluateParity({
      exampleKeys: new Set(['A', 'B']),
      matrixKeys: new Set(['A', 'B']),
      exemptKeys: new Set(),
    });
    expect(result.ok).toBe(true);
  });

  it('fails when an example key has no matrix row', () => {
    const result = evaluateParity({
      exampleKeys: new Set(['A', 'GHOST']),
      matrixKeys: new Set(['A']),
      exemptKeys: new Set(),
    });
    expect(result.ok).toBe(false);
    expect(result.missingInMatrix).toEqual(['GHOST']);
  });

  it('fails when a matrix key is in neither the example nor the allowlist', () => {
    const result = evaluateParity({
      exampleKeys: new Set(['A']),
      matrixKeys: new Set(['A', 'SERVER_ONLY']),
      exemptKeys: new Set(),
    });
    expect(result.ok).toBe(false);
    expect(result.missingInExample).toEqual(['SERVER_ONLY']);
  });

  it('honours the reasoned allowlist for platform-injected names', () => {
    const result = evaluateParity({
      exampleKeys: new Set(['A']),
      matrixKeys: new Set(['A', 'GITHUB_TOKEN']),
      exemptKeys: new Set(['GITHUB_TOKEN']),
    });
    expect(result.ok).toBe(true);
    expect(result.missingInExample).toEqual([]);
  });
});

describe('the real tree is in parity', () => {
  it('.env.example ⇄ ENV-MATRIX ⇄ allowlist agree right now', () => {
    const result = loadParity();
    expect(result, 'source files must exist').toBeTruthy();
    expect(
      result!.missingInMatrix,
      `document these in docs/ENV-MATRIX.md: ${result!.missingInMatrix.join(', ')}`
    ).toEqual([]);
    expect(
      result!.missingInExample,
      `add to .env.example or to tools/env_parity_allowlist.json with a reason: ${result!.missingInExample.join(', ')}`
    ).toEqual([]);
    expect(result!.ok).toBe(true);
    expect(result!.exampleSize).toBeGreaterThan(40);
    expect(result!.matrixSize).toBeGreaterThan(50);
  });
});
