import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { recommend, PROTECTED } from '../tools/branchTriage.mjs';

/**
 * Guards for the report-only branch triage.
 *
 * The dangerous failure here is not a wrong table — it is a future edit that
 * turns a "report" into an action. These tests pin the two safety properties
 * that matter: protected branches are never listed, and an open PR is never
 * classified as archivable.
 */

describe('branch triage recommendations', () => {
  it('never proposes deleting a branch whose PR is still open', () => {
    const r = recommend({ name: 'x', tip: 'a'.repeat(40), inMain: true }, { state: 'open', number: 207 });
    expect(r.rec).toBe('merge (owner review)');
    expect(r.pr).toBe('#207 open');
  });

  it('treats a closed-unmerged PR as work that is not on main', () => {
    const r = recommend({ name: 'x', tip: 'a'.repeat(40), inMain: false }, { state: 'closed', number: 42 });
    expect(r.rec).toContain('close');
    expect(r.rec).toContain('unmerged');
  });

  it('archives only what is already in main', () => {
    expect(recommend({ name: 'x', tip: 'a'.repeat(40), inMain: true }, null).rec).toBe('archive-tag');
    expect(recommend({ name: 'x', tip: 'a'.repeat(40), inMain: false }, null).rec).not.toBe('archive-tag');
  });

  it('protects main and the squash-merged session branch by name', () => {
    expect(PROTECTED.has('main')).toBe(true);
    expect(PROTECTED.has('arena/daf0ecf1-celasay')).toBe(true);
  });

  it('ships a committed triage table that covers every row it claims', () => {
    const doc = 'docs/BRANCH-TRIAGE.md';
    expect(existsSync(doc)).toBe(true);
    const text = readFileSync(doc, 'utf8');
    // Data rows only: the decision-key table also starts with "| `".
    const rows = text.split('\n').filter((l) => /^\| `[^`]+` \| .* \| `[0-9a-f]{7}` \|/.test(l));
    const headline = Number(text.match(/Branches: \*\*(\d+)\*\*/)?.[1]);
    expect(Number.isInteger(headline)).toBe(true);
    expect(rows).toHaveLength(headline);
    // The table must carry the recommendation for every row.
    for (const line of rows) {
      expect(line).toMatch(/`(archive-tag|merge \(owner review\)|close [^`]*)`/);
    }
  });
});
