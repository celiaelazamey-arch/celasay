import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSupabaseProjectRef, safeProjectRef } from '../src/lib/supabaseConfig';
import { getPublicSupabaseConfig } from '../src/lib/supabaseBrowserAuth';
import { projectStatus } from '../src/lib/tenantPolicy';

/**
 * NEXT_PUBLIC_SUPABASE_URL is mandatory: the embedded default project URL was
 * removed (docs/ENV-MATRIX.md §12-ب) and this gate keeps it gone. It scans
 * every source file for three forbidden things:
 *   1. a DEFAULT_SUPABASE_* export or usage,
 *   2. the hardcoded production project ref,
 *   3. a literal Supabase host (`.supabase.co`/`.in`/`.red`) — except the
 *      CSP wildcards in proxy.ts, which the app cannot function without.
 */
function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules') continue;
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const SOURCE_FILES = collectSourceFiles('src');

describe('NEXT_PUBLIC_SUPABASE_URL is mandatory (no embedded default)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('scans a non-trivial number of source files', () => {
    expect(SOURCE_FILES.length).toBeGreaterThan(50);
  });

  it('src/ contains no DEFAULT_SUPABASE usage and no hardcoded production ref', () => {
    for (const file of SOURCE_FILES) {
      const text = readFileSync(file, 'utf8');
      expect(text, `${file} must not reference DEFAULT_SUPABASE_*`).not.toMatch(/DEFAULT_SUPABASE/);
      expect(text, `${file} must not hardcode the production project ref`).not.toMatch(
        /yqzhgogmtscoqejuxplv/
      );
    }
  });

  it('src/ embeds no literal Supabase host outside the CSP in proxy.ts', () => {
    for (const file of SOURCE_FILES) {
      if (file.endsWith(join('src', 'proxy.ts'))) continue; // connect-src/form-action wildcards
      const text = readFileSync(file, 'utf8');
      expect(text, `${file} must not embed a literal Supabase host`).not.toMatch(
        /\.supabase\.(co|in|red)/
      );
    }
  });

  it('getSupabaseProjectRef throws a clear error without env or with a foreign url', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    expect(() => getSupabaseProjectRef()).toThrow(/NEXT_PUBLIC_SUPABASE_URL is required/);
    expect(() => getSupabaseProjectRef('https://evil.example.com')).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL must be/
    );
    expect(safeProjectRef()).toBeNull();

    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnopqrst.supabase.co/');
    expect(getSupabaseProjectRef()).toBe('abcdefghijklmnopqrst');
    expect(safeProjectRef()).toBe('abcdefghijklmnopqrst');
  });

  it('browser config fails closed: a key without a url is not configured', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_pub_1');
    expect(getPublicSupabaseConfig()).toEqual({ url: '', anonKey: 'sb_pub_1', configured: false });
  });

  it('tenant trust reports mismatch when the url is missing (fail closed)', () => {
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', 'z'.repeat(20));
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', '');
    expect(projectStatus()).toBe('mismatch');
  });
});
