// Thin, read-only wrapper around the trusted `gh` CLI.
//
// ADR-0001 (local-execution-isolation) forbids running untrusted content; it
// does NOT forbid invoking the `gh` binary, which is exactly how gate.mjs
// already shells out to npm/npx/git. These tools are read-only verifiers.
import { spawnSync } from 'node:child_process';

export function gh(args) {
  const res = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.error) throw new Error(`gh spawn error: ${res.error.message}`);
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`gh exited ${res.status}: ${detail}`);
  }
  return res.stdout;
}
