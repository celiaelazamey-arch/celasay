#!/usr/bin/env node
// Single-PR read-only merge-readiness verifier (promotes runbooks/pr293-merge-gate.sh
// to a first-class, testable repo tool). Decides whether a PR is safe to merge
// under ADR-001: MERGEABLE + mergeStateStatus=CLEAN + a green pull_request run
// on the head SHA + a green (or properly rerun) push run. Prints the next safe
// step when not ready. Read-only; never pushes or merges.
import { gh } from './ghCli.mjs';
import { evaluateMergeGate } from './ghGateShared.mjs';

function prState(n) {
  return JSON.parse(
    gh(['pr', 'view', String(n), '--json', 'number,mergeable,headRefName,headRefOid,baseRefName,mergeStateStatus']),
  );
}

function runsFor(n) {
  const headRefName = JSON.parse(gh(['pr', 'view', String(n), '--json', 'headRefName'])).headRefName;
  const headSha = JSON.parse(gh(['pr', 'view', String(n), '--json', 'headRefOid'])).headRefOid;
  const list = JSON.parse(
    gh(['run', 'list', '--branch', headRefName, '--limit', '100', '--json', 'databaseId,headSha,status,conclusion,event']),
  );
  const pullRequest = list.find((r) => r.headSha === headSha && r.event === 'pull_request') || null;
  const push = list.find((r) => r.headSha === headSha && r.event === 'push') || null;
  return {
    pullRequest: pullRequest ? { status: pullRequest.status, conclusion: pullRequest.conclusion } : null,
    push: push ? { databaseId: push.databaseId, conclusion: push.conclusion } : null,
  };
}

function main() {
  const n = process.argv[2];
  if (!n) {
    console.error('usage: mergeGate.mjs <PR#>');
    process.exit(2);
  }
  const st = prState(n);
  const runs = runsFor(n);
  const r = evaluateMergeGate(
    { number: st.number, mergeable: st.mergeable, mergeStateStatus: st.mergeStateStatus },
    runs,
  );
  console.log(`PR #${r.number}: ${r.ready ? 'READY TO MERGE' : 'NOT READY'}`);
  for (const reason of r.reasons) console.log(`  - ${reason}`);
  if (!r.ready) {
    console.log(
      'Next safe step: bring the branch up to date (merge main) and re-run until READY, before any merge.',
    );
  }
  process.exit(r.ready ? 0 : 1);
}

main();
