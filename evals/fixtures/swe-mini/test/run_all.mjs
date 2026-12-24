/**
 * Runs both suites in one process and prints ONE machine-readable marker
 * line. Never exits non-zero on a test failure: the caller (the isolated
 * runner) parses the marker and decides, so a harness crash is distinguishable
 * from a red test.
 */
import { run as failToPass } from './fail_to_pass.test.js';
import { run as passToPass } from './pass_to_pass.test.js';

const results = {};
for (const [name, fn] of [
  ['failToPass', failToPass],
  ['passToPass', passToPass],
]) {
  try {
    fn();
    results[name] = 'pass';
  } catch (err) {
    results[name] = `fail:${String(err && err.message ? err.message : err).slice(0, 160)}`;
  }
}

console.log(`SWE_FIXTURE_RESULT ${JSON.stringify(results)}`);
