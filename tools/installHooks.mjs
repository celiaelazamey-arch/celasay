#!/usr/bin/env node
/**
 * Install the repository's git hooks. Opt-in only: run `npm run hooks:install`.
 *
 * Deliberately NOT wired to `prepare`. Installing dependencies must never run
 * repository code or write to `.git/hooks`: that turns `npm ci` — including in
 * CI, which may hold secrets — into an execution surface, and npm is moving
 * install scripts behind explicit approval. The CI gate is the real protection;
 * this hook only shortens the loop for whoever chooses to enable it.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';

const HOOKS = {
  'pre-commit': '#!/bin/sh\nnpm run --silent precommit\n',
};

try {
  execFileSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' });
} catch {
  process.exit(0);
}

const hooksDir = '.git/hooks';
if (!existsSync(hooksDir)) mkdirSync(hooksDir, { recursive: true });

for (const [name, body] of Object.entries(HOOKS)) {
  const path = `${hooksDir}/${name}`;
  writeFileSync(path, body, { mode: 0o755 });
  chmodSync(path, 0o755);
}

console.log(`hooks: installed ${Object.keys(HOOKS).join(', ')}`);
console.log('hooks: remove with  rm .git/hooks/pre-commit');
console.log('hooks: CI enforces the same invariant, so this is optional');
