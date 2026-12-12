#!/usr/bin/env node
/**
 * Guard against stale generated artefacts.
 *
 * Two modes, because a pre-commit hook and CI need different questions:
 *
 *   (default)  Hook: regenerate, then fail if anything changed. The changes are
 *              staged, so the author re-commits with the correct content.
 *
 *   --check    CI: regenerate, then fail if the working tree differs from HEAD.
 *              This must be `git diff HEAD` (index + worktree vs the commit),
 *              NOT `git diff --cached`. In a clean CI checkout nothing is
 *              staged, so `--cached` is always empty and the gate silently
 *              passed on any drift — it was decorative. Proved by reproducing
 *              the CI failure locally: the map was rewritten on disk and this
 *              gate still exited 0.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const checkOnly = process.argv.includes('--check');

// Order matters: this list is executed top to bottom.
// `nation_builder` counts every line under `src/`, and `nexusMap.json` lives
// there. Generating the map *after* the dossier shipped a dossier that was
// stale by the map's own line count — the exact +40 lines that failed CI.
// Producers run before consumers.
const GENERATORS = [
  { label: 'nexus map', cmd: ['python3', 'tools/nexus_map.py', '--write'], watch: ['src/data/nexusMap.json'] },
  { label: 'readiness block', cmd: ['node', 'tools/readinessScore.mjs', '--write', 'README.md'], watch: ['README.md'] },
  { label: 'theories gate', cmd: ['python3', 'tools/theories_gate.py', '--write'], watch: ['docs/AI-THEORY-TO-SYSTEM-AR.md'] },
  // Last: it counts the output of everything above.
  { label: 'state dossier', cmd: ['python3', 'tools/nation_builder.py', '--write'], watch: ['docs/STATE-DOSSIER-AR.md', 'docs/assets/nation-map.svg'] },
  // Not a generator: a cross-system consistency check. It fails the commit if
  // Drive naming, the sync ceiling, or the /api/health commit contract drift.
  { label: 'nexus check', cmd: ['python3', 'tools/nexus_check.py'], watch: [] },
  // Documentation honesty: README's capability table must match the tree.
  { label: 'capability table', cmd: ['node', 'tools/capabilityTable.mjs', '--check'], watch: [] },
];

function run(cmd) {
  try {
    return execFileSync(cmd[0], cmd.slice(1), { encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
}

const dirty = () => {
  // Hook mode: unstaged changes only (what the author forgot to re-stage).
  // CI mode: the whole worktree vs HEAD. `git diff HEAD` covers a generator
  // that overwrote a tracked file without staging it — exactly what happens in
  // CI, where nothing is ever staged.
  const args = checkOnly
    ? ['git', 'diff', '--name-only', 'HEAD']
    : ['git', 'diff', '--name-only'];
  return run(args).split('\n').filter(Boolean);
};

const drifted = [];

for (const generator of GENERATORS) {
  if (!existsSync(generator.cmd[1])) continue;
  run(generator.cmd);
  const touched = generator.watch.filter((path) => dirty().includes(path));
  if (touched.length) {
    drifted.push({ label: generator.label, files: touched });
    // In hook mode, stage the regenerated content so the commit carries it.
    if (!checkOnly) run(['git', 'add', ...touched]);
  }
}

if (drifted.length) {
  if (checkOnly) {
    console.error('\n  Generated artefacts are stale (CI would fail on drift):\n');
  } else {
    console.error('\n  Generated artefacts were stale and have been regenerated:\n');
  }
  for (const { label, files } of drifted) {
    console.error(`    ${label}: ${files.join(', ')}`);
  }
  console.error(
    checkOnly
      ? '\n  Run `npm run precommit` locally and commit the result.\n'
      : '\n  They are now staged. Re-run your commit; CI will agree with you.\n'
  );
  process.exit(1);
}

console.log('precommit: generated artefacts are current');
