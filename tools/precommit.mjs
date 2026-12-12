#!/usr/bin/env node
/**
 * Guard against stale generated artefacts.
 *
 * Two modes, because a pre-commit hook and CI need different questions:
 *
 *   (default)  Hook: regenerate, then fail if anything changed. The changes are
 *              staged, so the author re-commits with the correct content.
 *
 *   --check    CI: fail if the working tree's artefacts differ from what the
 *              generators would produce — WITHOUT leaving the tree changed.
 *
 * `--check` has to be read-only, and the first version of it was not. It
 * regenerated first and compared afterwards, so the write destroyed the very
 * evidence it was looking for: `git diff HEAD` saw a clean tree because the
 * generator had just rewritten the file to match, and the gate exited 0 on
 * real local drift. Proved by injecting a wrong number into README's readiness
 * table: `precommit --check` exited 0 and the injected value was gone.
 *
 * The fix is order plus recovery, not the comparison:
 *
 *   1. Snapshot EVERY watched file before ANY generator runs.
 *   2. Run the generators, comparing bytes to the snapshot.
 *   3. Restore from the snapshot — per file as it drifts, and again in
 *      `finally`, and again from a SIGINT/SIGTERM handler.
 *
 * Step 3 needs the generators to be *asynchronous* children. `execFileSync`
 * blocks the event loop, so a signal handler cannot run while a generator is
 * running: the child finishes, the run proceeds, and the interrupt is felt only
 * after every file has already been rewritten. Measured on this repository —
 * with `execFileSync` a SIGINT delivered mid-run printed nothing and the run
 * completed normally; with `spawn` the handler fired and the process exited
 * 130. A gate that can lose uncommitted work is worse than no gate.
 */
import { spawn, spawnSync } from 'node:child_process';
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

/** Run a command asynchronously; resolve to {ok, output}. Never throws. */
function run(cmd) {
  return new Promise((resolve) => {
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', (error) => resolve({ ok: false, output: String(error) }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });
}

function runSync(cmd) {
  // Only used for `git diff`/`git add`, which are fast and cannot be the point
  // at which an interrupt matters. Async would complicate the ordering for no
  // gain; the generators are the long part and they go through `run`.
  try {
    const result = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8' });
    return { ok: result.status === 0, output: result.stdout ?? '' };
  } catch {
    return { ok: false, output: '' };
  }
}

const dirty = () => {
  // Hook mode: unstaged changes only (what the author forgot to re-stage).
  return runSync(['git', 'diff', '--name-only']).output.split('\n').filter(Boolean);
};

const snapshot = (path) => (existsSync(path) ? readFileSync(path) : null);

/** @type {Map<string, Buffer | null>} path -> bytes as found, before any write */
const pristine = new Map();

function restoreAll() {
  for (const [path, bytes] of pristine) {
    const now = snapshot(path);
    const same = now === null || bytes === null ? now === bytes : bytes.equals(now);
    if (same) continue;
    if (bytes === null) rmSync(path, { force: true });
    else writeFileSync(path, bytes);
  }
}

if (checkOnly) {
  for (const generator of GENERATORS) {
    if (!existsSync(generator.cmd[1])) continue;
    for (const path of generator.watch) {
      if (!pristine.has(path)) pristine.set(path, snapshot(path));
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      restoreAll();
      console.error(`\n  precommit: interrupted (${signal}); working tree restored to how it was found.`);
      process.exit(130);
    });
  }
}

async function main() {
  const drifted = [];

  try {
    for (const generator of GENERATORS) {
      if (!existsSync(generator.cmd[1])) continue;

      if (checkOnly) {
        await run(generator.cmd);
        const touched = [];
        // Only the files the generator actually changed are rewritten —
        // restoring every watched file would touch mtimes for no reason.
        for (const path of generator.watch) {
          const found = pristine.get(path) ?? null;
          const after = snapshot(path);
          const differs =
            found === null || after === null ? found !== after : !found.equals(after);
          if (!differs) continue;
          touched.push(path);
          if (found === null) rmSync(path, { force: true });
          else writeFileSync(path, found);
        }
        if (touched.length) drifted.push({ label: generator.label, files: touched });
        continue;
      }

      await run(generator.cmd);
      const touched = generator.watch.filter((path) => dirty().includes(path));
      if (touched.length) {
        drifted.push({ label: generator.label, files: touched });
        // In hook mode, stage the regenerated content so the commit carries it.
        runSync(['git', 'add', ...touched]);
      }
    }
  } finally {
    // An exception anywhere above must not leave generated bytes behind.
    if (checkOnly) restoreAll();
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
}

await main();
