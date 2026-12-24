import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WIDE_RESEARCH = readFileSync(
  join(process.cwd(), 'src/components/WideResearchView.tsx'),
  'utf8'
);

describe('wide research carries no fabricated results', () => {
  it('has no invented numeric scores or simulated generation in source', () => {
    // The deleted implementation seeded rows with scores (9.8/9.1/…) and
    // "generated" better ones from a timer. A numeric score literal coming
    // back in this component means fabrication returned.
    expect(WIDE_RESEARCH).not.toMatch(/score:\s*\d/);
    expect(WIDE_RESEARCH).not.toContain('Simulated parallel');
    expect(WIDE_RESEARCH).not.toMatch(/setTimeout\([^)]*setProgress/);
    expect(WIDE_RESEARCH).not.toContain('الخيار الأفضل (Leader)');
  });

  it('starts empty and builds user-named scaffolds only', () => {
    expect(WIDE_RESEARCH).toContain('wide-research-empty-state');
    expect(WIDE_RESEARCH).toContain("status: 'scaffold'");
    expect(WIDE_RESEARCH).toContain('useState<ResearchItem[]>([])');
    expect(WIDE_RESEARCH).toContain("score: null");
  });
});
