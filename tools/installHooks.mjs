#!/usr/bin/env node
/**
 * Install the repository's git hooks. Runs on `npm ci` via the `prepare` script.
 *
 * Deliberately silent when git is unavailable (a tarball install, a CI image
 * without git): a missing hook must never break an install.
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
