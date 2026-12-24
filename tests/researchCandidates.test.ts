import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { candidateSourcesForItem } from '@/lib/researchCandidates';

const FIXTURE_PATHS = [
  'src/lib/evidenceDecision.ts',
  'supabase/migrations/20261222000000_workspace_quotas.sql',
  'supabase/migrations/20261221000000_account_entitlements.sql',
  'src/lib/repoRetrieval.ts',
  'docs/evidence/retrieval-eval-2026-12-16.json',
];

describe('candidateSourcesForItem — real tree paths, candidates not evidence', () => {
  it('ranks real supabase paths first for a Supabase row', () => {
    const candidates = candidateSourcesForItem('Supabase', FIXTURE_PATHS);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0]).toContain('supabase/');
    expect(candidates.length).toBeLessThanOrEqual(3);
  });

  it('returns nothing for blank items or empty path sets', () => {
    expect(candidateSourcesForItem('', FIXTURE_PATHS)).toEqual([]);
    expect(candidateSourcesForItem('   ', FIXTURE_PATHS)).toEqual([]);
    expect(candidateSourcesForItem('Supabase', [])).toEqual([]);
  });

  it('is deterministic over the real generated nexus map', () => {
    const map = JSON.parse(readFileSync('src/data/nexusMap.json', 'utf8')) as {
      entries: { path: string }[];
    };
    const paths = map.entries.map((e) => e.path);
    const first = candidateSourcesForItem('Supabase', paths);
    const second = candidateSourcesForItem('Supabase', paths);
    expect(first).toEqual(second);
    expect(first[0]).toContain('supabase/');
    // Every candidate is a real tracked path from the generated map.
    for (const candidate of first) expect(paths).toContain(candidate);
  });
});
