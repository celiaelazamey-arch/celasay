import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { computeCapabilities, CAPABILITIES, MARKER_BEGIN } from '../tools/capabilityTable.mjs';

/**
 * Guards for the README capability table.
 *
 * The failure mode this prevents is the one the owner objected to: a README
 * that shows ✅ for everything. These tests make `verified` mean something and
 * make a hand-edited table fail.
 */

describe('README capability table', () => {
  it('every row cites a file, a command, and a stated limit', () => {
    for (const row of CAPABILITIES) {
      expect(row.evidence.length).toBeGreaterThan(0);
      expect(row.command.length).toBeGreaterThan(0);
      expect(row.limit.length).toBeGreaterThan(20);
    }
  });

  it('every cited evidence file exists in the tree', () => {
    for (const row of CAPABILITIES) {
      for (const file of row.evidence) expect(existsSync(file), `${row.capability}: ${file}`).toBe(true);
    }
  });

  it('a row is verified only with a test file, never from documentation alone', () => {
    const { rows } = computeCapabilities();
    for (const row of rows) {
      if (row.status === 'verified') {
        expect(row.evidence.some((e) => /^tests\/.*\.test\.tsx?$/.test(e))).toBe(true);
      }
      // Evidence that does not exist can never be "verified".
      if (row.evidence.some((e) => !existsSync(e))) expect(row.status).not.toBe('verified');
    }
  });

  it('the committed README block matches the tree (no stale claims)', () => {
    const readme = readFileSync('README.md', 'utf8');
    expect(readme).toContain(MARKER_BEGIN);
    const { rows, counts } = computeCapabilities();
    expect(readme).toContain(
      `**Capability status (${counts.verified ?? 0} verified · ${counts.reported ?? 0} reported · ${counts.absent ?? 0} absent)**`
    );
    for (const row of rows) expect(readme).toContain(row.capability);
  });

  it('uses the three honest states, not a bare checkmark', () => {
    const readme = readFileSync('README.md', 'utf8');
    const block = readme.slice(readme.indexOf(MARKER_BEGIN));
    expect(block).toMatch(/(verified|reported|absent)/);
    expect(block).not.toMatch(/\| ✅ \|/); // the old all-green table shape
  });
});
