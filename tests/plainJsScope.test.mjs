import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/**
 * Plain-JS tooling is checked by something.
 *
 * Measured 2026-12-12 against the then-current config: `tools/__probe_bug.mjs`
 * containing `return notDefinedAnywhere();` and a misspelled identifier passed
 * `npm run lint` (the flat config declared no `no-undef` for `.mjs`, so ESLint
 * parsed the file and said nothing) and passed `npm run typecheck` (`allowJs`
 * is on, `checkJs` is off — tsc loaded the file and did not look inside it).
 *
 * These two gates are what `npm run ship` runs before every push. So a typo
 * that only dies at runtime — on the deploy path, at that — had no gate at all.
 * The config now sets `no-undef` for `.mjs/.cjs/.js` under `tools/` and
 * `tests/` as an error, and this test proves the gate fires.
 */
const ROOT = new URL('..', import.meta.url).pathname;
const PROBE = join(ROOT, 'tools', '__scope_probe.mjs');

const lint = (target) =>
  spawnSync('npx', ['eslint', '--format', 'json', target], { cwd: ROOT, encoding: 'utf8' });

describe('ESLint catches undefined names in plain-JS tools', () => {
  test('a call to an undefined function is an error, not silence', () => {
    writeFileSync(PROBE, 'export function run() { return notDefinedAnywhere(); }\n');
    try {
      const out = lint(PROBE);
      // eslint exits 1 on errors; --format json still prints the report.
      const report = JSON.parse(out.stdout || '[]');
      const messages = report.flatMap((f) => f.messages);
      const undef = messages.filter((m) => m.ruleId === 'no-undef');
      assert.equal(out.status, 1, `eslint must fail on an undefined name; got status ${out.status}`);
      assert.ok(
        undef.some((m) => m.message.includes('notDefinedAnywhere')),
        `expected no-undef for notDefinedAnywhere; got ${JSON.stringify(messages)}`,
      );
    } finally {
      rmSync(PROBE, { force: true });
    }
  });

  test('the scope rule covers tools/ and tests/, and Node globals are known', () => {
    const config = readFileSync(join(ROOT, 'eslint.config.mjs'), 'utf8');
    // القاعدة موجودة كخطأ، وملفات الأدوات داخل نطاقها.
    assert.match(config, /'no-undef':\s*'error'/);
    assert.match(config, /tools\/\*\*\/\*\.mjs/);
    // وبلا هذا الاستيراد تعود `process`/`URL`/`Buffer` مجهولة في كل ملف أداة.
    assert.match(config, /import globals from 'globals'/);
    assert.match(config, /globals\.node/);
    // ولأن الحارس مصمَّم على `.mjs`، يجب أن يبقى النوعان الآخران ملتزمين أيضًا.
    assert.match(config, /tools\/\*\*\/\*\.cjs/);
    assert.match(config, /tools\/\*\*\/\*\.js/);
  });

  test('the repository itself is clean under the new rule', () => {
    const out = spawnSync('npx', ['eslint', '.', '--format', 'json'], { cwd: ROOT, encoding: 'utf8' });
    const report = JSON.parse(out.stdout || '[]');
    const undef = report.flatMap((f) => f.messages).filter((m) => m.ruleId === 'no-undef');
    assert.deepEqual(undef, [], `unexpected no-undef findings: ${JSON.stringify(undef)}`);
  });
});
