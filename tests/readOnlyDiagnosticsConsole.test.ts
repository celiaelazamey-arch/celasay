import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const page = fs.readFileSync(path.join(process.cwd(), 'src/app/page.tsx'), 'utf8');
const studio = fs.readFileSync(path.join(process.cwd(), 'src/components/WorkspaceStudio.tsx'), 'utf8');
const route = fs.readFileSync(path.join(process.cwd(), 'src/app/api/diagnostics/route.ts'), 'utf8');

describe('read-only diagnostics console contract', () => {
  it('uses live endpoints for repository checks and health', () => {
    expect(page).toContain("fetch(`/api/github?repo=${encodeURIComponent(session.repo)}`");
    expect(page).toContain("fetch(`/api/diagnostics?${params}`");
    expect(page).toContain("fetch('/api/health'");
    expect(page).toContain('command is outside the read-only allowlist');
  });

  it('does not retain fabricated build, Vercel CLI, arbitrary execution, or process APIs', () => {
    expect(page).not.toContain('Compiled successfully (0 errors)');
    expect(page).not.toContain('Vercel CLI 39.2.0');
    expect(page).not.toContain('Executed (simulated)');
    expect(studio).toContain('No shell execution');
    expect(studio).not.toContain('Simulated terminal');
    for (const source of [page, route]) {
      expect(source).not.toMatch(/node:child_process|from ['"]child_process['"]|\bexecFile?\s*\(|\bspawn\s*\(/);
    }
  });
});
