import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateChangelog } from '../tools/changelogCheck.mjs';

/**
 * The changelog is a claim about history, so it gets the same treatment as the
 * capability table: a real merged PR per line, a merge commit per line, and a
 * structure a script can verify.
 */
describe('CHANGELOG.md', () => {
  const text = readFileSync('CHANGELOG.md', 'utf8');

  it('is structurally valid and lists the merged history', () => {
    const { errors, rows } = validateChangelog(text);
    expect(errors).toEqual([]);
    expect(rows).toBeGreaterThanOrEqual(100);
  });

  it('records this repository tag without pretending to be a release', () => {
    expect(text).toContain('## [0.1.0-audit] — 2026-12-12');
    expect(text).toMatch(/proprietary/);
    expect(text).toMatch(/not a product release/);
  });

  it('never uses the unproven 75% figure as a claim', () => {
    expect(text).not.toMatch(/\b75\s?%/);
  });

  it('carries the newest merged PR (the benchmark gate) with its merge commit', () => {
    expect(text).toContain('pull/208');
    expect(text).toContain('`0a759da`');
  });
});
