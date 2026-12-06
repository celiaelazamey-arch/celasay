import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * The rebase guard's refusals, tested as refusals.
 *
 * This script decides whether a branch may be re-based onto main, and it is the
 * only thing standing between a stale assumption and a pushed, wrong history.
 * The original version baked in `672` tests measured on an older tree, so it
 * would either reject a correct rebase or — if somebody "fixed" it by pasting
 * whatever the run printed — accept anything.
 *
 * There is now no default. These tests pin the refusals, because a guard that
 * can be run with no arguments is a guard that will be.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'tools', 'b3RebaseCheck.sh');

/** Runs the guard with a controlled environment; never touches the real repo. */
function run(env) {
  const result = spawnSync('bash', [SCRIPT], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 30_000,
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

describe('b3RebaseCheck.sh refuses to run on a guess', () => {
  test('no BASE_102 is refused, before anything is touched', () => {
    const { code, out } = run({ BASE_102: '' });
    assert.equal(code, 1);
    assert.match(out, /BASE_102 is not set/);
  });

  test('a missing EXPECTED_TESTS is refused, with the reason', () => {
    const { code, out } = run({ BASE_102: 'HEAD', EXPECTED_TESTS: '' });
    assert.equal(code, 1);
    assert.match(out, /EXPECTED_TESTS is not a positive integer/);
    assert.match(out, /a number typed before measuring is a guess/);
  });

  test('a non-numeric EXPECTED_TESTS is refused', () => {
    for (const value of ['abc', '67 2', '-1', '1.5', '672tests']) {
      const { code, out } = run({ BASE_102: 'HEAD', EXPECTED_TESTS: value });
      assert.equal(code, 1, `'${value}' must be refused`);
      assert.match(out, /EXPECTED_TESTS is not a positive integer/);
    }
  });

  test('a base that is not a commit is refused', () => {
    const { code, out } = run({ BASE_102: 'deadbeefdeadbeef', EXPECTED_TESTS: '672' });
    assert.equal(code, 1);
    assert.match(out, /is not a commit known to this repository/);
  });

  test('a dirty worktree is refused before any base logic runs', async () => {
    // Order matters: cleanliness is checked first, so a run cannot rebase on
    // top of uncommitted work even when every argument is valid. Built in a
    // throwaway repository so the test does not depend on this checkout.
    const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const dir = await mkdtemp(join(tmpdir(), 'b3-dirty-'));
    try {
      spawnSync('git', ['init', '-q', '-b', 'b3-local'], { cwd: dir });
      await writeFile(join(dir, 'a.txt'), 'committed\n');
      spawnSync('git', ['add', '.'], { cwd: dir });
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base'], { cwd: dir });
      await writeFile(join(dir, 'a.txt'), 'dirty\n');

      const { code, out } = run({ BASE_102: 'HEAD', EXPECTED_TESTS: '672', B3_DIR: dir });
      assert.equal(code, 1);
      assert.match(out, /dirty worktree/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test(
    'a base B3 was not built on is refused (needs the b3-local worktree)',
    { skip: !existsSync(join(HERE, '..', 'wt-b3', '.git')) && 'no wt-b3 worktree in this checkout' },
    () => {
      const { code, out } = run({
        BASE_102: 'HEAD',
        EXPECTED_TESTS: '672',
        B3_DIR: join(HERE, '..', 'wt-b3'),
      });
      assert.equal(code, 1);
      assert.match(out, /not an ancestor of b3-local|does not contain/);
    }
  );

  test('a worktree that does not exist is refused rather than guessed at', () => {
    const { code, out } = run({
      BASE_102: 'HEAD',
      EXPECTED_TESTS: '672',
      B3_DIR: join(HERE, 'definitely-not-a-worktree'),
    });
    assert.equal(code, 1);
    assert.match(out, /no worktree at/);
  });

  test('the script never pushes — no git push anywhere in it', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(SCRIPT, 'utf8');
    // Strip comments so the doc line "Stops before anything is pushed" does not
    // trip the check that there is no push command.
    const code = source
      .split('\n')
      .filter((l) => !/^\s*#/.test(l))
      .join('\n');
    assert.doesNotMatch(code, /git\s+push/);
    assert.doesNotMatch(code, /git\s+reset/);
  });
});
