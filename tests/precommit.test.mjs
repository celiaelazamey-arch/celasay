/**
 * Regression guard for tools/precommit.mjs.
 *
 * The bug this file exists for: `nexus check` was listed as a generator with
 * `watch: []`. Generators are judged only by the files they touch, so the
 * command ran and its exit code was discarded — `precommit --check` exited 0
 * while `tools/nexus_check.py` exited 1 with "❌ health لم يعد يكشف commitSha".
 * Reproduced by renaming the field on 2026-12-12.
 *
 * These tests pin the contract, not the current command list: a check that
 * fails must fail the run, a check that passes must not, and a drifted
 * generator must still fail. They run with no Python and no network — the
 * commands are replaced with node one-liners.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { execute, verdict, CHECKS, GENERATORS, snapshot, changedBetween } from '../tools/precommit.mjs';
import { discover } from '../tools/nodeTestSuite.mjs';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A command that exits with `code`, written as a portable node one-liner. */
const exitWith = (code) => ['node', '-e', `process.exit(${code})`];

test('a failing check fails the run (the regression this file pins)', () => {
  const outcome = execute({ generators: [], checks: [{ label: 'broken', cmd: exitWith(1) }], checkOnly: true });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.exitCode, 1);
  assert.match(outcome.message, /Consistency check failed: broken/);
});

test('a passing check does not fail the run', () => {
  const outcome = execute({ generators: [], checks: [{ label: 'fine', cmd: exitWith(0) }], checkOnly: true });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.exitCode, 0);
});

test('a check failure is reported even when generators are clean', () => {
  // Precisely the old blind spot: nothing drifted, so the diff list was empty
  // and the run said "current" no matter what the checker printed.
  const outcome = execute({ generators: [], checks: [{ label: 'nexus check', cmd: exitWith(3) }], checkOnly: true });
  assert.equal(outcome.ok, false);
  assert.doesNotMatch(outcome.message, /are current/);
});

test('verdict keeps drift and check failures as separate, both fatal', () => {
  const both = verdict(
    { drifted: [{ label: 'state dossier', files: ['docs/STATE-DOSSIER-AR.md'] }], failedChecks: [{ label: 'nexus check', output: '❌ boom' }] },
    true,
  );
  assert.equal(both.exitCode, 1);
  assert.match(both.message, /Generated artefacts are stale/);
  assert.match(both.message, /Consistency check failed: nexus check/);
  assert.match(both.message, /boom/);
});

test('the clean path still says so', () => {
  const clean = verdict({ drifted: [], failedChecks: [] }, true);
  assert.equal(clean.exitCode, 0);
  assert.equal(clean.message, 'precommit: generated artefacts are current');
});

test('the real lists are shaped correctly: checks have no watch, generators do', () => {
  const offenders = CHECKS.filter((check) => 'watch' in check);
  assert.deepEqual(offenders, [], 'a CHECKS entry must not pretend to be a generator');
  for (const generator of GENERATORS) {
    assert.ok(Array.isArray(generator.watch) && generator.watch.length > 0, `${generator.label} watches nothing`);
  }
  // القائمة نفسها لا تُترك للحظ: كل ملف مولَّد ذُكر في watch يجب أن يكون تحت git.
  for (const generator of GENERATORS) {
    for (const path of generator.watch) {
      assert.ok(existsSync(join(process.cwd(), path)), `${path} (watched by ${generator.label}) is not in the tree`);
    }
  }
});

test('the hikmah snapshot is a generator here, not a CI-only surprise', () => {
  // 2026-12-20: adding src/lib/driveScopePolicy.ts moved hikmah `modules`
  // 205→206 and `reachable` 197→198. Every local ship gate passed; CI's verify
  // job failed on `hikmah:audit -- --check`, because that snapshot was checked
  // only in CI and in tools/gate.mjs, not where the ship and the commit look.
  // Registering it as a generator is the one place all three read.
  const hikmah = GENERATORS.find((g) => g.watch.includes('docs/evidence/hikmah.json'));
  assert.ok(hikmah, 'docs/evidence/hikmah.json has no generator in precommit');
  assert.equal(hikmah.label, 'hikmah snapshot');
  assert.deepEqual(hikmah.cmd, ['python3', 'tools/hikmah/audit.py', '--write']);
  // وCI يظلّ يقرأ نفس الملف بالأمر الصارم — الطرفان على مصدر واحد.
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /npm run hikmah:audit -- --check/);
  // الحارس لا يقرأ نصًّا مكتوبًا هنا فقط: مسار اللقطة الذي يكتبه المولّد هو نفسه
  // الذي يقرؤه الفحص الصارم في CI، واللذان يمرّان عبر السكربت المعلَن.
  const audit = readFileSync('tools/hikmah/audit.py', 'utf8');
  const snapshot = audit.match(/^SNAPSHOT = ROOT \/ '([^']+)'$/m);
  assert.ok(snapshot, 'tools/hikmah/audit.py has no SNAPSHOT path');
  assert.deepEqual(
    [...hikmah.watch],
    [snapshot[1]],
    'the generator watches a different file than audit.py writes and --check compares',
  );
  assert.ok(hikmah.cmd.includes('tools/hikmah/audit.py'), 'generator does not run the audited script');
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.match(pkg.scripts['hikmah:audit'] ?? '', /tools\/hikmah\/audit\.py/);
});

test('a missing generator command fails the run', () => {
  const r = execute({
    generators: [{ label: 'ghost', cmd: ['python3', 'tools/gone.py', '--write'], watch: ['src/data/nexusMap.json'] }],
    checks: [],
    checkOnly: true,
  });
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.match(r.message, /Generator could not run: ghost/);
});

test('a generator that exits non-zero fails the run', () => {
  const r = execute({
    generators: [{ label: 'crash', cmd: ['node', '-e', 'process.exit(9)'], watch: ['src/data/nexusMap.json'] }],
    checks: [],
    checkOnly: true,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /Generator could not run: crash/);
});

test('a generator with an empty watch list fails instead of passing blind', () => {
  const r = execute({
    generators: [{ label: 'blind', cmd: ['node', '-e', 'process.exit(0)'], watch: [] }],
    checks: [],
    checkOnly: true,
  });
  assert.equal(r.ok, false);
  assert.match(r.message, /watches nothing/);
});

test('drift is detected by content, not by git state', () => {
  // The regression this file learned the hard way: a git-diff-based check
  // reported files as stale while regenerating them to identical bytes whenever
  // they were already changed (staged or unstaged) in the worktree.
  const dir = mkdtempSync(join(tmpdir(), 'precommit-'));
  const file = join(dir, 'generated.txt');
  writeFileSync(file, 'same bytes');

  const before = snapshot([file]);
  writeFileSync(file, 'same bytes'); // generator rewrote identical content
  assert.deepEqual(changedBetween(before, snapshot([file])), []);

  writeFileSync(file, 'different bytes');
  assert.deepEqual(changedBetween(before, snapshot([file])), [file]);
});

test('a generator that creates its watched file counts as drift', () => {
  const dir = mkdtempSync(join(tmpdir(), 'precommit-'));
  const file = join(dir, 'not-yet.txt');
  const before = snapshot([file]);
  writeFileSync(file, 'created by the generator');
  assert.deepEqual(changedBetween(before, snapshot([file])), [file]);
});

test('every node:test file is inside the one suite the gates run', () => {
  // 2026-12-12: b3RebaseCheck.test.mjs (25 tests) was executed by no gate.
  // The suite is discovered, so the only way to orphan a file is to stop
  // calling the suite. This asserts both halves: discovery finds the known
  // files, and the gates reference the runner by name.
  const discovered = discover(process.cwd()).map((f) => f.split('/').pop()).sort();
  for (const known of ['b3RebaseCheck.test.mjs', 'precommit.test.mjs', 'readinessScore.test.mjs']) {
    assert.ok(discovered.includes(known), `${known} missing from discovery`);
  }
  const gates = [
    ['.github/workflows/ci.yml', 'node tools/nodeTestSuite.mjs'],
    ['tools/deploy_gate.py', 'tools/nodeTestSuite.mjs'],
    ['tools/vercel_deploy_agent.py', 'tools/nodeTestSuite.mjs'],
    ['tools/verify_real.py', 'tools/nodeTestSuite.mjs'],
  ];
  for (const [file, needle] of gates) {
    assert.ok(readFileSync(file, 'utf8').includes(needle), `${file} no longer runs ${needle}`);
  }
});
