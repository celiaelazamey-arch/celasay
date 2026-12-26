#!/usr/bin/env node
/** Guard against stale generated artefacts.
 *
 * Two modes, because a pre-commit hook and CI need different questions:
 *
 *   (default)  Hook: regenerate, then fail if anything changed. The changes are
 *              staged, so the author re-commits with the correct content.
 *
 *   --check    CI: regenerate, then fail if regeneration changed a byte —
 *              WITHOUT leaving the tree changed. It must observe, never repair.
 *
 * Two entry kinds, because they answer different questions:
 *
 *   GENERATORS  rewrite a tracked file; drift is detected by diffing that file.
 *   CHECKS      a cross-system invariant with nothing to diff (e.g. "the health
 *               route still exposes commitSha"). Their verdict is their exit
 *               code.
 *
 * Drift is detected by content, not by `git diff HEAD`. The old `--check` read
 * `git diff HEAD`, which is only meaningful in a clean CI checkout: run it in a
 * working tree that already carries the regenerated (staged or unstaged) file,
 * and it reports that file as stale while regenerating it to the identical
 * bytes. Comparing the file's hash before and after its generator is
 * state-independent: identical bytes pass whether the change is committed,
 * staged, or still in the worktree. Pinned in tests/precommit.test.mjs.
 *
 * Why CHECKS exist: `nexus check` used to be listed among GENERATORS with
 * `watch: []`. A generator is only ever inspected through the files it touched,
 * so the command ran and its exit code was thrown away — `--check` stayed green
 * while `python3 tools/nexus_check.py` printed "❌ health لم يعد يكشف commitSha"
 * and exited 1 (reproduced on 2026-12-12 by renaming the field). A check now
 * fails the run by its exit code.
 *
 * Why restore exists: regenerating first and comparing afterwards repaired the
 * drift it was meant to report, and a Ctrl-C mid-run could leave the writers'
 * output on disk, destroying whatever the author had not committed. In
 * `--check` mode every watched path is snapshotted as raw bytes before any
 * generator runs, restored per drift as it is detected, and restored again from
 * `finally` and from the signal handlers. Pinned in the "artefact gate is
 * read-only" block of tests/gateCoverage.test.ts.
 *
 * This file is the single copy of the generator list; a test parses ci.yml and
 * fails if the gates drift from it.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Order matters: this list is executed top to bottom.
// `nation_builder` counts every line under `src/`, and `nexusMap.json` lives
// there. Generating the map *after* the dossier shipped a dossier that was
// stale by the map's own line count — the exact +40 lines that failed CI.
// Producers run before consumers.
export const GENERATORS = [
  { label: 'nexus map', cmd: ['python3', 'tools/nexus_map.py', '--write'], watch: ['src/data/nexusMap.json'] },
  { label: 'readiness block', cmd: ['node', 'tools/readinessScore.mjs', '--write', 'README.md'], watch: ['README.md'] },
  // لوحة الاستقلال: تقيس أسطر `src/` و`tests/` و`docs/`، فتعمل قبل الدوسيه الذي
  // يحسب الأرقام نفسها. بلا تسجيلها هنا يبقى ملف الأدلة يتقادم بينما تمرّ كل
  // البوابات — وهو النمط الذي كلّف المستودع مرات كثيرة.
  { label: 'autonomy panel', cmd: ['node', 'tools/autonomyPanel.mjs', '--write'], watch: ['docs/evidence/autonomy-panel.json'] },
  { label: 'theories gate', cmd: ['python3', 'tools/theories_gate.py', '--write'], watch: ['docs/AI-THEORY-TO-SYSTEM-AR.md'] },
  // Writes into src/data/, so it must precede the dossier that counts src/ lines.
  { label: 'manus tour report', cmd: ['python3', 'tools/manus_pdf_inventory.py', '--pdf', 'public/docs/manus-interface-tour-2026-12-07.pdf', '--out', 'src/data/manusPdfReport.json'], watch: ['src/data/manusPdfReport.json'] },
  // Last: it counts the output of everything above.
  { label: 'state dossier', cmd: ['python3', 'tools/nation_builder.py', '--write'], watch: ['docs/STATE-DOSSIER-AR.md', 'docs/assets/nation-map.svg'] },
  // Evidence artefacts CI regenerates and diff-checks (ci.yml: retry proof,
  // output-verification, CVAB, Golden). They used to live only in CI, so a
  // stale report passed the local ship gates and failed the PR run instead —
  // the CVAB count drift (140→147) that blocked PR #231's first CI run.
  { label: 'retry proof', cmd: ['node', 'tools/proofRetry.mjs'], watch: ['docs/evidence/retry-proof.json'] },
  { label: 'output-verification proof', cmd: ['node', 'tools/proofVerification.mjs'], watch: ['docs/evidence/output-verification.json'] },
  { label: 'cvab report', cmd: ['node', 'tools/cvab.mjs'], watch: ['docs/evidence/cvab-report.json'] },
  { label: 'golden public report', cmd: ['node', 'tools/golden/run-public.mjs', '--write'], watch: ['docs/evidence/golden-public-report.json'] },
  // Constructive-review report: the approved Markdown is the single source;
  // /system reads the generated JSON, never a hand-copied second version.
  { label: 'constructive review report', cmd: ['node', 'tools/constructiveReviewReport.mjs', '--write'], watch: ['docs/evidence/constructive-review-report.json'] },
  // Hikmah graph + snapshot. It used to live only in CI (`hikmah:audit --
  // --check`), so a new module under `src/` moved `modules`/`reachable` and
  // passed all nine ship gates, then failed CI's verify job (measured on
  // 2026-12-20: driveScopePolicy.ts → 205→206, 197→198). Registering it here
  // puts the same check inside the hook, `[3/4]` of the ship and CI's
  // "artefacts are current" step — one generator, one source of truth.
  { label: 'hikmah snapshot', cmd: ['python3', 'tools/hikmah/audit.py', '--write'], watch: ['docs/evidence/hikmah.json'] },
  // P1-B: قياس Delta السياق (توكنات/طلب + زمن بناء الموجّه). حتمي بلا شبكة
  // وبلا وقت مخزَّن، ويسبق تقرير الاسترجاع لأنه لا يقرأ منه شيئًا.
  {
    label: 'context delta report',
    cmd: ['npx', 'vitest', 'run', 'tests/contextDelta.test.ts'],
    env: { CONTEXT_DELTA_WRITE: '1' },
    watch: ['docs/evidence/context-delta.json'],
  },
  // تقرير eval الاسترجاع يقارن نتائجه ببصمات المستندات، فأي تعديل على `docs/`
  // أو `src/` يُبطله — وقد أسقط `verify` مرتين في جلسة واحدة لأنه كان يُولَّد
  // يدويًا بترتيب يسبق المولّدات الأخرى. موضعه آخر القائمة عن قصد: بعد أن
  // يستقرّ كل ما يقرأه.
  {
    label: 'retrieval eval report',
    cmd: ['npx', 'vitest', 'run', 'tests/retrievalEval.test.ts'],
    env: { RETRIEVAL_EVAL_WRITE: '1' },
    watch: ['docs/evidence/retrieval-eval-2026-12-16.json'],
  },
];

// Not generators: invariants with no file to diff. Exit code is the verdict.
export const CHECKS = [
  // Fails the commit if Drive naming, the sync ceiling, or the /api/health
  // commit contract drift.
  { label: 'nexus check', cmd: ['python3', 'tools/nexus_check.py'] },
  // Documentation honesty: README's capability table must match the tree.
  { label: 'capability table', cmd: ['node', 'tools/capabilityTable.mjs', '--check'] },
];

export function run(cmd, env) {
  try {
    return execFileSync(cmd[0], cmd.slice(1), {
      encoding: 'utf8',
      stdio: 'pipe',
      env: env ? { ...process.env, ...env } : process.env,
    });
  } catch (error) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
}

/** Runs a command and reports { ok, output } without throwing. */
export function runStatus(cmd, env) {
  try {
    const stdout = execFileSync(cmd[0], cmd.slice(1), {
      encoding: 'utf8',
      stdio: 'pipe',
      env: env ? { ...process.env, ...env } : process.env,
    });
    return { ok: true, output: stdout };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

/** Content hash of each watched path, or null when the file does not exist. */
export function snapshot(paths) {
  const state = new Map();
  for (const path of paths) {
    try {
      state.set(path, createHash('sha256').update(readFileSync(path)).digest('hex'));
    } catch {
      state.set(path, null);
    }
  }
  return state;
}

/** Watched paths whose bytes changed between two snapshots (created counts). */
export function changedBetween(before, after) {
  const changed = [];
  for (const [path, hash] of after) {
    if (before.get(path) !== hash) changed.push(path);
  }
  return changed;
}

/** Raw bytes of a path, or null when it does not exist. */
function readRaw(path) {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

/** Put one path back exactly as it was found. */
function restorePath(path, bytes) {
  if (bytes === null) rmSync(path, { force: true });
  else writeFileSync(path, bytes);
}

/**
 * Pure decision: what failed, and what to print.
 * @param {{drifted: Array<{label: string, files: string[]}>, failedChecks: Array<{label: string, output: string}>, broken?: Array<{label: string, reason: string}>}} outcome
 * @param {boolean} checkOnly
 */
export function verdict(outcome, checkOnly) {
  const { drifted, failedChecks, broken = [] } = outcome;
  const ok = drifted.length === 0 && failedChecks.length === 0 && broken.length === 0;
  if (ok) return { ok, exitCode: 0, message: 'precommit: generated artefacts are current' };

  const lines = [];
  if (drifted.length) {
    lines.push(
      checkOnly
        ? '\n  Generated artefacts are stale (CI would fail on drift):\n'
        : '\n  Generated artefacts were stale and have been regenerated:\n',
    );
    for (const { label, files } of drifted) lines.push(`    ${label}: ${files.join(', ')}`);
    lines.push(
      checkOnly
        ? '\n  Run `npm run precommit` locally and commit the result.\n'
        : '\n  They are now staged. Re-run your commit; CI will agree with you.\n',
    );
  }
  for (const { label, reason } of broken) {
    lines.push(`\n  Generator could not run: ${label}\n`);
    lines.push(reason.split('\n').map((l) => `    ${l}`).join('\n'));
    lines.push('');
  }
  for (const { label, output } of failedChecks) {
    lines.push(`\n  Consistency check failed: ${label}\n`);
    const tail = output.trim().split('\n').slice(-8).join('\n');
    if (tail) lines.push(tail.split('\n').map((l) => `    ${l}`).join('\n'));
    lines.push('');
  }
  return { ok, exitCode: 1, message: lines.join('\n') };
}

/**
 * Execute generators + checks. Exported so a test can prove a failing check
 * fails the run instead of being swallowed, and that `--check` restores the
 * tree it found.
 * @param {{generators?: typeof GENERATORS, checks?: typeof CHECKS, checkOnly: boolean}} options
 */
export function execute({ generators = GENERATORS, checks = CHECKS, checkOnly }) {
  // Raw bytes of every watched path, taken before ANY generator runs. In
  // --check mode this is what "leave the tree as you found it" means — the
  // hand edits included, not the pre-edit bytes.
  const pristine = new Map();
  if (checkOnly) {
    for (const generator of generators) {
      for (const path of generator.watch ?? []) {
        if (!pristine.has(path)) pristine.set(path, readRaw(path));
      }
    }
  }

  const drifted = [];
  // A generator that stopped existing, stopped running, or watches nothing used
  // to leave `execute` with a clean drift list, so the gate printed "current".
  // All three are silence of the same kind; all three now fail the run.
  const broken = [];
  try {
    for (const generator of generators) {
      if (!Array.isArray(generator.watch) || generator.watch.length === 0) {
        broken.push({ label: generator.label, reason: 'watches nothing — drift cannot be detected' });
        continue;
      }
      // Only judge a *script argument* by existence. `node -e '…'` is a valid
      // command whose arguments are not paths; the existence check must not
      // mislabel it as missing. Commands without a script argument are judged
      // solely by their exit code below.
      const scriptArg = generator.cmd.slice(1).find((part) => /\.(?:py|mjs|cjs|js)$/.test(part));
      if (scriptArg && !existsSync(scriptArg)) {
        broken.push({ label: generator.label, reason: `script not found: ${scriptArg}` });
        continue;
      }
      const before = snapshot(generator.watch);
      const outcome = runStatus(generator.cmd, generator.env);
      if (!outcome.ok) {
        broken.push({ label: generator.label, reason: `generator exited non-zero\n${outcome.output.trim()}` });
        continue;
      }
      const touched = changedBetween(before, snapshot(generator.watch));
      if (touched.length) {
        drifted.push({ label: generator.label, files: touched });
        if (checkOnly) {
          // Observe, never repair: put the bytes back the moment they move.
          for (const path of touched) restorePath(path, pristine.get(path) ?? null);
        } else {
          // In hook mode, stage the regenerated content so the commit carries it.
          run(['git', 'add', ...touched]);
        }
      }
    }
  } finally {
    // An exception anywhere above must not leave generated bytes behind.
    if (checkOnly) {
      for (const [path, bytes] of pristine) {
        const now = readRaw(path);
        const same = bytes === null || now === null ? bytes === now : bytes.equals(now);
        if (!same) restorePath(path, bytes);
      }
    }
  }

  const failedChecks = [];
  for (const check of checks) {
    const result = runStatus(check.cmd);
    if (!result.ok) failedChecks.push({ label: check.label, output: result.output });
  }

  return verdict({ drifted, failedChecks, broken }, checkOnly);
}

function main(argv) {
  const checkOnly = argv.includes('--check');
  const outcome = execute({ checkOnly });
  const stream = outcome.ok ? console.log : console.error;
  stream(outcome.message);
  return outcome.exitCode;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // A signal that lands while a child runs kills the child, `execFileSync`
  // throws, `execute`'s `finally` restores, and only then does this handler
  // fire — so the tree is already whole when we exit.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      console.error(`\n  precommit: interrupted (${signal}); working tree restored to how it was found.`);
      process.exit(130);
    });
  }
  process.exit(main(process.argv.slice(2)));
}
