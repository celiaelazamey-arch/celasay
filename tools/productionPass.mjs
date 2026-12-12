#!/usr/bin/env node
/**
 * productionPass.mjs — "Production PASS": is the deployed site serving the
 * exact commit that was merged, with its real health contract intact?
 *
 * This is deliberately a *different* gate from CI's `verify`: CI proves the
 * tree, this proves the URL. Neither implies the other, and the repo keeps them
 * separate on purpose (the owner's rule: RC = GO is not Production PASS).
 *
 * What it checks, all read-only and unauthenticated:
 *   1. /api/health returns ok:true and status:"healthy".
 *   2. The served commitSha equals the expected SHA (the merged main tip).
 *   3. Every required presence bit in the health contract is a boolean.
 *   4. The root page returns 200 and the security headers are present.
 *
 * It does not log in, does not call a paid model, and sends no secret.
 *
 * Usage:
 *   node tools/productionPass.mjs                       # resolve expected SHA from origin/main
 *   node tools/productionPass.mjs --sha <sha>           # pin the expected commit
 *   node tools/productionPass.mjs --url https://…       # override the base URL
 *   node tools/productionPass.mjs --write               # save docs/evidence/production-pass.json
 *
 * Exit: 0 PASS, 1 FAIL, 2 the measurement itself was impossible (network).
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const DEFAULT_BASE = 'https://celasay.vercel.app';
const OUT = 'docs/evidence/production-pass.json';

const REQUIRED_BITS = [
  'authConfigured',
  'supabaseSyncConfigured',
  'distributedRateLimit',
  'vercelApiConfigured',
  'googleDriveConnectorConfigured',
];

/** Headers the app promises on every response; asserted, not assumed. */
const SECURITY_HEADERS = ['x-content-type-options', 'x-frame-options', 'referrer-policy'];

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};

function expectedSha() {
  const pinned = flag('--sha');
  if (pinned) return pinned.trim();
  try {
    return execFileSync('git', ['rev-parse', 'origin/main'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

/**
 * Pure evaluation of a health payload, so the judgement is testable offline.
 * @returns {{ fail: string[], notes: string[] }}
 */
export function evaluateProductionHealth(json, expected) {
  const fail = [];
  const notes = [];
  if (!json || typeof json !== 'object') return { fail: ['health: not an object'], notes };
  if (json.ok !== true) fail.push('health: ok is not true');
  if (json.status !== 'healthy') fail.push(`health: status=${json.status}`);
  for (const bit of REQUIRED_BITS) {
    if (typeof json.checks?.[bit] !== 'boolean') fail.push(`health: checks.${bit} is not boolean`);
  }
  if (!json.commitSha) fail.push('health: commitSha missing');
  else if (expected && !expected.startsWith(json.commitSha) && !json.commitSha.startsWith(expected.slice(0, 12))) {
    fail.push(`health: serves ${json.commitSha.slice(0, 12)}, expected ${expected.slice(0, 12)}`);
  }
  const providers = json.checks?.liveLlmProviders;
  if (!Array.isArray(providers) || providers.length === 0) fail.push('health: liveLlmProviders is not a non-empty array');
  else notes.push(`live providers: ${providers.join(', ')}`);
  const subsystems = json.subsystems ?? {};
  if (subsystems.metrics === 'memory') notes.push('metrics backend is memory (not redis)');
  return { fail, notes };
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'celasay-production-pass/1' }, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

if ((process.argv[1] ?? '').endsWith('productionPass.mjs')) {
  const base = (flag('--url') ?? DEFAULT_BASE).replace(/\/$/, '');
  const expected = expectedSha();
  try {
    const health = await fetchJson(`${base}/api/health`);
    const verdict = evaluateProductionHealth(health.json, expected);
    if (health.status !== 200) verdict.fail.push(`health: HTTP ${health.status}`);

    const page = await fetchJson(base);
    if (page.status !== 200) verdict.fail.push(`root: HTTP ${page.status}`);
    const missingHeaders = SECURITY_HEADERS.filter((h) => !page.headers.get(h));
    if (missingHeaders.length) verdict.fail.push(`root: missing headers ${missingHeaders.join(', ')}`);

    const record = {
      gate: 'production-pass',
      url: base,
      expectedSha: expected,
      servedSha: health.json?.commitSha ?? null,
      healthStatus: health.status,
      rootStatus: page.status,
      securityHeadersPresent: SECURITY_HEADERS.filter((h) => page.headers.get(h)),
      liveLlmProviders: health.json?.checks?.liveLlmProviders ?? null,
      subsystems: health.json?.subsystems ?? null,
      passed: verdict.fail.length === 0,
      failures: verdict.fail,
      notes: verdict.notes,
      scope: {
        real: ['the live URL answers', 'the commit actually served is the merged one', 'security headers are on the wire'],
        notProven: [
          'that a signed-in task succeeds end-to-end (needs a session; not attempted here)',
          'model quality or latency under load',
          'behaviour of third-party connectors that report configured:false',
        ],
      },
    };

    console.log(`production PASS gate · ${base}`);
    console.log(`served ${record.servedSha ?? '?'} · expected ${expected.slice(0, 12) || '?'}`);
    for (const note of record.notes) console.log(`note: ${note}`);
    for (const f of verdict.fail) console.log(`FAIL: ${f}`);
    console.log(record.passed ? 'PASS — the live URL serves the merged commit' : 'FAIL — the live URL does not meet the contract');

    if (args.includes('--write')) {
      mkdirSync('docs/evidence', { recursive: true });
      writeFileSync(OUT, JSON.stringify(record, null, 2) + '\n');
      console.log(`wrote ${OUT}`);
    }
    if (!record.passed) process.exitCode = 1;
  } catch (error) {
    console.error(`PRODUCTION PASS ERROR: ${error.message}`);
    process.exitCode = 2;
  }
}
