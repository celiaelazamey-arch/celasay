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
import { mkdtempSync, writeFileSync } from 'node:fs';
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

test('the real check list runs every checker by exit code, not by watched files', () => {
  const offenders = CHECKS.filter((check) => 'watch' in check);
  assert.deepEqual(offenders, [], 'a CHECKS entry must not pretend to be a generator');
  for (const generator of GENERATORS) {
    assert.ok(Array.isArray(generator.watch) && generator.watch.length > 0, `${generator.label} watches nothing`);
  }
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
