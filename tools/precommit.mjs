#!/usr/bin/env node
/**
 * Guard against stale generated artefacts.
 *
 * Two modes, because a pre-commit hook and CI need different questions:
 *
 *   (default)  Hook: regenerate, then fail if anything changed. The changes are
 *              staged, so the author re-commits with the correct content.
 *
 *   --check    CI: fail if the committed artefacts differ from what the
 *              generators would produce — WITHOUT writing to the tree.
 *
 * `--check` has to be read-only, and the first version of it was not. It
 * regenerated first and compared afterwards, so the write destroyed the very
 * evidence it was looking for: `git diff HEAD` saw a clean tree because the
 * generator had just rewritten the file to match, and the gate exited 0 on
 * real drift. Proved by injecting a wrong number into README's readiness
 * table: `precommit --check` exited 0 and the injected value was gone.
 *
 * The fix is the order, not the comparison: snapshot the watched files, run
 * the generators, compare the result to the snapshot, then restore the
 * snapshot so the tree is exactly as it was found. A gate may observe; it may
 * not repair.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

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
  const args = ['git', 'diff', '--name-only'];
  return run(args).split('\n').filter(Boolean);
};

// A read-only gate cannot ask git what changed — it must not change anything to
// find out. Snapshot the bytes, regenerate, compare bytes, restore.
const snapshot = (path) => (existsSync(path) ? readFileSync(path) : null);

const drifted = [];

for (const generator of GENERATORS) {
  if (!existsSync(generator.cmd[1])) continue;

  if (checkOnly) {
    const before = new Map(generator.watch.map((path) => [path, snapshot(path)]));
    run(generator.cmd);
    const touched = [];
    // Only the files the generator actually changed are rewritten — restoring
    // every watched file would touch mtimes for no reason and wake up watchers.
    for (const [path, bytes] of before) {
      const after = snapshot(path);
      const differs =
        bytes === null || after === null ? bytes !== after : !bytes.equals(after);
      if (!differs) continue;
      touched.push(path);
      if (bytes === null) {
        // The generator created a file that was not there: remove it.
        rmSync(path, { force: true });
      } else {
        writeFileSync(path, bytes);
      }
    }
    if (touched.length) drifted.push({ label: generator.label, files: touched });
    continue;
  }

  run(generator.cmd);
  const touched = generator.watch.filter((path) => dirty().includes(path));
  if (touched.length) {
    drifted.push({ label: generator.label, files: touched });
    // In hook mode, stage the regenerated content so the commit carries it.
    run(['git', 'add', ...touched]);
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
