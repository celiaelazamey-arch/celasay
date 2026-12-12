#!/usr/bin/env node
/**
 * Run every `node:test` suite in `tests/`, and prove none of them is orphaned.
 *
 * Why not `node --test tests/`? On Node 22 the directory argument looks for
 * `test.js`-style files and fails with "Cannot find module …/tests/" — measured
 * in this repo on 2026-12-12. So the file list is discovered here and passed
 * explicitly, which works identically on 22, 24 and 26.
 *
 * Why the orphan check? On 2026-12-12 `tests/b3RebaseCheck.test.mjs` (25 tests
 * guarding the rebase refusals) was run by NO CI step: `npm test` is Vitest and
 * its include pattern is `*.test.ts(x)`; CI ran only `readinessScore` and
 * `precommit` by name. A passing suite nobody executes is not coverage — it is
 * a comment with syntax. This script is the one entry point; a new
 * `tests/*.test.mjs` is picked up automatically, and if a gate ever stops
 * calling this script, `tests/precommit.test.mjs` fails the tree.
 *
 * Usage: node tools/nodeTestSuite.mjs [--json]
 */
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { join, relative } from 'node:path';

export const TEST_DIR = 'tests';
export const SUITE_PATTERN = /^.*\.test\.mjs$/;

/** Every file that matches the suite pattern, sorted for determinism. */
export function discover(root = process.cwd()) {
  const dir = join(root, TEST_DIR);
  return readdirSync(dir)
    .filter((name) => SUITE_PATTERN.test(name))
    .sort()
    .map((name) => join(TEST_DIR, name));
}

/** Run the discovered files with the running Node binary. */
export function run(files, root = process.cwd()) {
  if (files.length === 0) {
    // An empty list is a broken gate, not a clean one: it would report success
    // forever after a rename.
    return { ok: false, output: `no files match ${SUITE_PATTERN} under ${TEST_DIR}/` };
  }
  const result = spawnSync(process.execPath, ['--test', ...files], {
    cwd: root,
    encoding: 'utf8',
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  return { ok: result.status === 0, output: output.trim() };
}

function main(argv) {
  const files = discover();
  const outcome = run(files);
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ files, ok: outcome.ok, tail: outcome.output.slice(-2000) }, null, 2));
  } else {
    console.log(`node:test suite — ${files.length} file(s): ${files.map((f) => relative('.', f)).join(' · ')}`);
    const summary = outcome.output.split('\n').filter((line) => /^# (tests|pass|fail|skipped)/.test(line));
    if (summary.length) console.log(summary.join('\n'));
    if (!outcome.ok) console.error(outcome.output.slice(-4000));
  }
  return outcome.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main(process.argv.slice(2)));
}
