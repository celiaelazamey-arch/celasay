#!/usr/bin/env node
// ADR-001 fail-closed merge-readiness verifier for the whole PR stack.
//
// Reads docs/adr/pr-stack-manifest.json (activeQueue) and/or explicit --pr
// numbers, then for each PR asserts: OPEN, MERGEABLE, mergeStateStatus=CLEAN,
// and a green push run on the head SHA (rerun protocol from ADR-001 Decision 3).
// Exits non-zero if any PR is not ready — fail-closed.
import { readFileSync } from 'node:fs';
import { gh } from './ghCli.mjs';
import { evaluatePrReadiness } from './ghGateShared.mjs';

function prState(n) {
  return JSON.parse(
    gh([
      'pr',
      'view',
      String(n),
      '--json',
      'number,state,mergeable,headRefName,headRefOid,baseRefName,mergeStateStatus',
    ]),
  );
}

function pushRunFor(n, headSha) {
  const branch = JSON.parse(gh(['pr', 'view', String(n), '--json', 'headRefName'])).headRefName;
  const list = JSON.parse(
    gh(['run', 'list', '--branch', branch, '--limit', '100', '--json', 'databaseId,headSha,status,conclusion,event']),
  );
  const run = list.find((r) => r.headSha === headSha && r.event === 'push');
  return run ? { databaseId: run.databaseId, conclusion: run.conclusion } : null;
}

function evaluateNumber(n) {
  const st = prState(n);
  const pushRun = pushRunFor(n, st.headRefOid);
  return evaluatePrReadiness({
    number: st.number,
    state: st.state,
    mergeable: st.mergeable,
    mergeStateStatus: st.mergeStateStatus,
    pushRun,
  });
}

function main() {
  const argv = process.argv.slice(2);
  const prs = [];
  const mi = argv.indexOf('--manifest');
  if (mi !== -1) {
    const m = JSON.parse(readFileSync(argv[mi + 1], 'utf8'));
    for (const n of m?.prs?.activeQueue || []) prs.push(Number(n));
  }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pr') prs.push(Number(argv[i + 1]));
  }
  if (prs.length === 0) {
    console.error('usage: prStackGate.mjs [--manifest <file>] [--pr N ...]');
    process.exit(2);
  }

  let allReady = true;
  for (const n of prs) {
    let r;
    try {
      r = evaluateNumber(n);
    } catch (e) {
      console.log(`#${n}\tERROR\t${e.message}`);
      allReady = false;
      continue;
    }
    if (!r.ready) allReady = false;
    console.log(`#${n}\t${r.ready ? 'READY' : 'NOT-READY'}\t${r.reasons.join('; ') || 'ok'}`);
  }
  process.exit(allReady ? 0 : 1);
}

main();
