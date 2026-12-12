import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The durability report makes claims about specific files. This test re-reads
 * those files, so the report cannot rot into a comfortable falsehood: if
 * storage.ts ever becomes a server store, or Redis stops being TTL-bound, the
 * document is forced to change with the code.
 */

const doc = readFileSync('docs/DURABILITY-STORAGE-AR.md', 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const rel = join(dir, name.name);
    if (name.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

describe('durability report', () => {
  it('states that storage.ts is client-only, and that is still true', () => {
    const src = readFileSync('src/lib/storage.ts', 'utf8');
    expect(src).toContain('localStorage');
    expect(src).not.toMatch(/from ['"]node:fs['"]/);
    expect(src).not.toMatch(/@upstash\/redis/);
    // The only importer must remain a client component.
    const importers = ['src/app/page.tsx'];
    for (const file of importers) {
      expect(readFileSync(file, 'utf8').startsWith("'use client'")).toBe(true);
    }
  });

  it('no source file writes to the server filesystem', () => {
    const offenders = walk('src').filter((f) =>
      /\.(ts|tsx)$/.test(f) && /writeFileSync|fs\.writeFile|createWriteStream/.test(readFileSync(f, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });

  it('deploy consent really is TTL-bound in Redis', () => {
    const src = readFileSync('src/lib/deployConsent.ts', 'utf8');
    expect(src).toMatch(/CONSENT_TTL_MS\s*=\s*120_000/);
    expect(src).toContain('redis.set(');
    expect(doc).toContain('CONSENT_TTL_MS = 120_000');
  });

  it('the report admits what was not measured', () => {
    expect(doc).toMatch(/not proven/i);
    expect(doc).toContain('## 4. What is not proven here');
    expect(doc).toMatch(/chaos test|killed a live function/i);
    expect(doc).toMatch(/not legal advice/i);
  });

  it('is reachable from the documentation set it cites', () => {
    expect(existsSync('docs/DATA-RETENTION.md')).toBe(true);
    expect(doc).toContain('DATA-RETENTION.md');
  });
});
