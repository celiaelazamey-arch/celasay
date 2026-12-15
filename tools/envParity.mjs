#!/usr/bin/env node
/**
 * envParity.mjs — `.env.example` ⇄ `docs/ENV-MATRIX.md` parity gate [6].
 *
 * Two directions, one exemption list:
 *   1. every key declared in .env.example must have a row in ENV-MATRIX
 *      (an example entry nobody documents is how drift starts);
 *   2. every key in ENV-MATRIX must appear in .env.example, unless it is
 *      listed with a reason in tools/env_parity_allowlist.json
 *      (platform-injected, tool-internal, or documented-unused).
 *
 * Exit codes: 0 = in parity · 1 = drift (names printed) · 2 = a source file
 * is missing/unreadable (a gate that cannot read must not pass silently).
 *
 * Runs in CI (.github/workflows/ci.yml) and as tests/envParity.test.ts.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** `KEY=` lines at column 0 (comments and indented lines ignored). */
export function parseEnvExample(text) {
  const keys = new Set();
  for (const line of text.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=/.exec(line);
    if (m) keys.add(m[1]);
  }
  return keys;
}

/** Backticked UPPERCASE keys in the first cell of ENV-MATRIX table rows. */
export function parseMatrixKeys(text) {
  const keys = new Set();
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cell = line.split('|')[1] ?? '';
    for (const m of cell.matchAll(/`([A-Z][A-Z0-9_]*)`/g)) keys.add(m[1]);
  }
  return keys;
}

/**
 * @returns {{ ok: boolean, missingInMatrix: string[], missingInExample: string[], exampleSize: number, matrixSize: number, exemptSize: number }}
 */
export function evaluateParity({ exampleKeys, matrixKeys, exemptKeys }) {
  const missingInMatrix = [...exampleKeys].filter(k => !matrixKeys.has(k)).sort();
  const missingInExample = [...matrixKeys]
    .filter(k => !exampleKeys.has(k) && !exemptKeys.has(k))
    .sort();
  return {
    ok: missingInMatrix.length === 0 && missingInExample.length === 0,
    missingInMatrix,
    missingInExample,
    exampleSize: exampleKeys.size,
    matrixSize: matrixKeys.size,
    exemptSize: exemptKeys.size,
  };
}

export function loadParity(root = ROOT) {
  const examplePath = join(root, '.env.example');
  const matrixPath = join(root, 'docs', 'ENV-MATRIX.md');
  const allowPath = join(root, 'tools', 'env_parity_allowlist.json');
  for (const p of [examplePath, matrixPath, allowPath]) {
    if (!existsSync(p)) return null;
  }
  const allow = JSON.parse(readFileSync(allowPath, 'utf8'));
  return evaluateParity({
    exampleKeys: parseEnvExample(readFileSync(examplePath, 'utf8')),
    matrixKeys: parseMatrixKeys(readFileSync(matrixPath, 'utf8')),
    exemptKeys: new Set(Object.keys(allow.exemptFromEnvExample ?? {})),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = loadParity();
  if (!result) {
    console.error('[envParity] a source file is missing (.env.example / ENV-MATRIX / allowlist)');
    process.exit(2);
  }
  console.log(
    `[envParity] example=${result.exampleSize} · matrix=${result.matrixSize} · exempt=${result.exemptSize}`
  );
  if (result.missingInMatrix.length) {
    console.log('  ❌ in .env.example but NOT documented in docs/ENV-MATRIX.md:');
    for (const k of result.missingInMatrix) console.log(`     - ${k}`);
  }
  if (result.missingInExample.length) {
    console.log('  ❌ in docs/ENV-MATRIX.md but neither in .env.example nor the allowlist:');
    for (const k of result.missingInExample) console.log(`     - ${k}`);
  }
  if (result.ok) {
    console.log('  ✅ parity — every name is documented on both sides (or explicitly exempt).');
    process.exit(0);
  }
  console.error('  fix: add the row/key, or add a reasoned entry to tools/env_parity_allowlist.json');
  process.exit(1);
}
