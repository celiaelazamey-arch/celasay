import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A workflow job that runs `npx`, `npm run`, `node --test`, or a tool with
 * third-party imports MUST have run `npm ci` in the same job.
 *
 * Measured 2026-12-13: #207 added `tools/nodeTestSuite.mjs` to the deploy
 * agent's preflight, and `tests/plainJsScope.test.mjs` (inside that suite)
 * spawns `npx eslint`. The `Deploy production` workflow had never run
 * `npm ci`, so npx found no local ESLint, `eslint.config.mjs` failed to
 * import `globals`, and every deploy died at the plan step while `verify`
 * stayed green — verify installs first. Production stayed up only because
 * the other path (Vercel Git) was covering.
 *
 * What this proves: for every job in every workflow, a dependency-requiring
 * command implies an install in that same job. What it does not prove: that
 * the installed tree is the one a command expects (that is `npm ci`'s own
 * job), and it does not inspect `node -e` inline scripts — those are scanned
 * only for quoted-safe patterns by eye, which is why queue-drain's
 * `node -e "…require('fs')…"` stays out of scope deliberately: it is builtin
 * code, and the guard refuses to guess about strings it cannot resolve.
 *
 * Quoted text is stripped before matching so an `echo "::error:: … (npx
 * supabase db push)"` hint inside a message never counts as a command —
 * the same false positive that would make the guard cry wolf until someone
 * disables it.
 */

const WORKFLOWS_DIR = '.github/workflows';

type Job = { workflow: string; name: string; runs: string[] };

/** Extract `run:` commands per job. Line-based on purpose: no YAML library
 *  is a dependency of this repo, and gateCoverage.test.ts already parses
 *  workflows this way. The parser fails loudly (see floor assertions). */
function parseJobs(file: string, text: string): Job[] {
  const lines = text.split('\n');
  const jobsIdx = lines.findIndex((l) => l === 'jobs:');
  if (jobsIdx === -1) return [];
  const jobs: Job[] = [];
  let current: Job | null = null;
  let block: string[] | null = null;
  let blockKeyIndent = -1;
  for (let i = jobsIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() !== '' && !/^\s/.test(line)) break; // left the jobs: section
    // Inside a block scalar: content is any deeper-indented line (checked
    // first so shell text can never be mistaken for a new key).
    if (block) {
      const contentIndent = line.match(/^ */)?.[0].length ?? 0;
      if (line.trim() === '' || contentIndent > blockKeyIndent) {
        block.push(line);
        continue;
      }
      current?.runs.push(block.join('\n'));
      block = null;
    }
    const jobMatch = line.match(/^  ([A-Za-z][\w-]*):\s*$/);
    if (jobMatch) {
      current = { workflow: file, name: jobMatch[1], runs: [] };
      jobs.push(current);
      continue;
    }
    if (!current) continue;
    // Both step spellings: `        run: cmd` and `      - run: cmd`.
    const runMatch = line.match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
    if (runMatch) {
      const [, indent, rest] = runMatch;
      if (rest === '' || rest === '|' || rest === '|-' || rest === '>' || rest === '>-') {
        block = [];
        blockKeyIndent = indent.length;
        continue;
      }
      current.runs.push(rest);
    }
  }
  if (block && current) current.runs.push(block.join('\n'));
  return jobs;
}

/** Drop double- and single-quoted spans so message text is never treated
 *  as a command. Unterminated quotes are left as-is (fail visible, not
 *  silently optimistic). */
function stripQuoted(input: string): string {
  return input.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''");
}

/** Transitive static imports of a repo tool: bare specifiers need node_modules. */
function toolNeedsDeps(relPath: string, seen = new Set<string>()): string | null {
  if (seen.has(relPath)) return null;
  seen.add(relPath);
  let src: string;
  try {
    src = readFileSync(relPath, 'utf8');
  } catch {
    return `unreadable:${relPath}`; // a vanished tool is a broken gate, not a pass
  }
  const specifiers = [
    ...[...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]),
    ...[...src.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]),
    ...[...src.matchAll(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]),
  ];
  for (const spec of specifiers) {
    if (spec.startsWith('node:')) continue;
    if (spec.startsWith('.')) {
      const nested = toolNeedsDeps(join(relPath, '..', spec), seen);
      if (nested) return nested;
      continue;
    }
    return `${relPath} imports '${spec}'`;
  }
  return null;
}

/** Does this run block require an installed node_modules? Returns the reason. */
function requiresNodeModules(run: string): string | null {
  const t = stripQuoted(run);
  if (/(?:^|[\s;&|])npx\s/.test(t)) return 'runs npx';
  if (/(?:^|[\s;&|])npm\s+(?:run|test|exec)\b/.test(t)) return 'runs npm run/test/exec';
  if (/\bnode\s+--test\b/.test(t)) return 'runs node --test';
  if (/\bvitest\b/.test(t)) return 'runs vitest';
  if (/nodeTestSuite/.test(t)) return 'nodeTestSuite executes test files that spawn npx';
  for (const m of t.matchAll(/(?:^|[\s;&|])node\s+((?:[\w./-]+\/)?tools\/[\w.-]+\.mjs)/gm)) {
    const why = toolNeedsDeps(m[1]);
    if (why) return why;
  }
  return null;
}

const files = readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
const jobs: Job[] = files.flatMap((f) => parseJobs(f, readFileSync(join(WORKFLOWS_DIR, f), 'utf8')));

describe('workflow jobs that need node_modules install them first', () => {
  it('parses every workflow into at least one job (a silent parser is a blind guard)', () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) {
      const parsed = parseJobs(f, readFileSync(join(WORKFLOWS_DIR, f), 'utf8'));
      expect(parsed.length, `${f} parsed into 0 jobs`).toBeGreaterThan(0);
    }
    expect(jobs.length).toBeGreaterThanOrEqual(8);
  });

  it('no job runs a dependency-requiring command without npm ci in the same job', () => {
    const violations = jobs
      .map((job) => {
        const reasons = job.runs.map(requiresNodeModules).filter((r): r is string => r !== null);
        const installs = job.runs.some((r) => /(?:^|[\s;&|])npm\s+ci\b/.test(stripQuoted(r)));
        return { job, reasons, installs };
      })
      .filter((v) => v.reasons.length > 0 && !v.installs)
      .map((v) => `${v.job.workflow} › ${v.job.name}: ${v.reasons.join(' · ')}`);
    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('pins the measured incident: the deploy job installs before its preflight', () => {
    const deploy = jobs.find((j) => j.workflow === 'deploy-production.yml' && j.name === 'deploy');
    expect(deploy, 'deploy job missing').toBeTruthy();
    const runs = deploy!.runs.join('\n');
    expect(runs).toContain('npm ci');
    const installAt = runs.indexOf('npm ci');
    const planAt = runs.indexOf('vercel_deploy_agent.py plan');
    expect(planAt).toBeGreaterThan(-1);
    expect(installAt).toBeLessThan(planAt);
  });

  it('counts a quoted npx hint as text, not as a command', () => {
    expect(
      requiresNodeModules('echo "::error::apply migration (npx supabase db push)"'),
    ).toBeNull();
    expect(requiresNodeModules('npx eslint .')).toBe('runs npx');
    expect(requiresNodeModules('node tools/definitely-missing-tool.mjs')).toContain('unreadable');
  });
});
