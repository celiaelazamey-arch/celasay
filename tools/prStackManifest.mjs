#!/usr/bin/env node
// Validates docs/adr/pr-stack-manifest.json against the ADR-001 contract.
// Fails (exit 1) on any schema/consistency violation — fail-closed.
import { readFileSync } from 'node:fs';
import { validateManifest } from './ghGateShared.mjs';

function main() {
  const file = process.argv[2] || 'docs/adr/pr-stack-manifest.json';
  let m;
  try {
    m = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`cannot read ${file}: ${e.message}`);
    process.exit(2);
  }
  const { ok, errors } = validateManifest(m);
  if (ok) {
    console.log(`${file}: manifest valid ✔`);
    process.exit(0);
  }
  console.error(`${file}: manifest INVALID`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

main();
