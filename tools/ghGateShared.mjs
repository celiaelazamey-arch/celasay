// Pure, testable decision logic for the ADR-001 fail-closed merge gates.
//
// No untrusted execution here: ADR-0001 (local-execution-isolation) governs
// model-generated code that runs user/agent content. These functions only
// decide readiness from already-fetched PR/run state, so they are trivially
// unit-testable without calling `gh` or `git`. The CLI tools in
// prStackGate.mjs / mergeGate.mjs do the I/O and hand structured data here.

export const REQUIRED_MERGE_POLICY =
  'per-PR explicit owner approval; no auto-merge; no --admin except documented one-time exception';

// Allowed values for production.gates.* as introduced by PR #293 / ADR-001.
export const ALLOWED_GATE_VALUE = /^(inactive|core-merged-inert-#\d+)(-[a-z0-9-]+)?$/;

// ADR-001 Decision 3: a cancelled/timed_out/action_required push run is NOT a
// sufficient green signal — it must be replaced by a green run on the new SHA.
export function classifyPushRun(conclusion) {
  if (conclusion === 'success')
    return { action: 'none', message: 'push run green' };
  if (conclusion === 'failure')
    return { action: 'rerun-failed', message: 'rerun --failed required' };
  if (conclusion === 'cancelled' || conclusion === 'timed_out' || conclusion === 'action_required')
    return {
      action: 'rerun-full',
      message: `${conclusion} is insufficient; full rerun required to replace it with a green run on the new SHA`,
    };
  if (conclusion == null)
    return { action: 'wait', message: 'no push run on head SHA yet' };
  return { action: 'review', message: `unexpected push conclusion: ${conclusion}` };
}

// pr: { number, state, mergeable, mergeStateStatus, pushRun: {databaseId, conclusion}|null }
export function evaluatePrReadiness(pr) {
  const reasons = [];
  if (pr.state && pr.state !== 'OPEN') reasons.push(`state=${pr.state} (not OPEN)`);
  if (pr.mergeable && pr.mergeable !== 'MERGEABLE') reasons.push(`mergeable=${pr.mergeable}`);
  if (pr.mergeStateStatus && pr.mergeStateStatus !== 'CLEAN')
    reasons.push(`mergeStateStatus=${pr.mergeStateStatus}`);

  const push = pr.pushRun || null;
  if (!push) {
    reasons.push('no push run found on head SHA');
  } else {
    const c = classifyPushRun(push.conclusion);
    if (c.action === 'rerun-failed')
      reasons.push(`push run ${push.databaseId} FAILED → rerun --failed`);
    else if (c.action === 'rerun-full')
      reasons.push(`push run ${push.databaseId} ${push.conclusion} → ${c.message}`);
    else if (c.action === 'wait') reasons.push('push run not yet present on head SHA');
    else if (c.action === 'review') reasons.push(`push run ${push.databaseId}: ${c.message}`);
  }
  return { number: pr.number, ready: reasons.length === 0, reasons };
}

// prState: { number, mergeable, mergeStateStatus }
// runs: { pullRequest: {status, conclusion}|null, push: {databaseId, conclusion}|null }
export function evaluateMergeGate(prState, runs) {
  const reasons = [];
  if (prState.mergeable && prState.mergeable !== 'MERGEABLE')
    reasons.push(`mergeable=${prState.mergeable}`);
  if (prState.mergeStateStatus && prState.mergeStateStatus !== 'CLEAN')
    reasons.push(`mergeStateStatus=${prState.mergeStateStatus}`);

  const pr = runs.pullRequest;
  if (!pr) reasons.push('no pull_request run on head SHA');
  else if (pr.status !== 'completed' || pr.conclusion !== 'success')
    reasons.push(`pull_request run ${pr.status}/${pr.conclusion}`);

  const push = runs.push;
  if (!push) {
    reasons.push('no push run on head SHA');
  } else {
    const c = classifyPushRun(push.conclusion);
    if (c.action === 'rerun-failed')
      reasons.push(`push run ${push.databaseId} FAILED → rerun --failed`);
    else if (c.action === 'rerun-full')
      reasons.push(`push run ${push.databaseId} ${push.conclusion} → ${c.message}`);
    else if (c.action === 'wait') reasons.push('push run not yet present on head SHA');
    else if (c.action === 'review') reasons.push(`push run ${push.databaseId}: ${c.message}`);
  }
  return { number: prState.number, ready: reasons.length === 0, reasons };
}

// Validates docs/adr/pr-stack-manifest.json against the ADR-001 contract.
export function validateManifest(m) {
  const errors = [];
  if (typeof m?.schemaVersion !== 'number') errors.push('schemaVersion must be a number');
  else if (m.schemaVersion !== 1) errors.push(`unsupported schemaVersion ${m.schemaVersion}`);

  if (!/^[0-9a-f]{40}$/.test(m?.baselineMain || ''))
    errors.push('baselineMain must be a 40-char hex SHA');

  const prod = m?.production || {};
  if (typeof prod.planCardEnabled !== 'boolean')
    errors.push('production.planCardEnabled must be boolean');
  const gates = prod.gates || {};
  for (const k of ['D1', 'D2', 'D3', 'D4', 'SA1']) {
    if (!(k in gates)) errors.push(`production.gates missing ${k}`);
    else if (typeof gates[k] !== 'string' || !ALLOWED_GATE_VALUE.test(gates[k]))
      errors.push(`production.gates.${k} value "${gates[k]}" not in allowed set`);
  }

  const sec = m?.security || {};
  if (!sec?.codeScanning || typeof sec.codeScanning.openAtBaseline !== 'number')
    errors.push('security.codeScanning.openAtBaseline must be a number');

  const prs = m?.prs || {};
  if (!Array.isArray(prs.activeQueue)) errors.push('prs.activeQueue must be an array');
  if (prs.mergePolicy !== REQUIRED_MERGE_POLICY)
    errors.push('prs.mergePolicy must equal the ADR-001 canonical string');

  const art = m?.artefacts || {};
  if (art.requireOfficialGenerators !== true)
    errors.push('artefacts.requireOfficialGenerators must be true');
  if (art.requirePrecommitCheck !== true) errors.push('artefacts.requirePrecommitCheck must be true');
  if (typeof art.regenerationLoop !== 'string' || art.regenerationLoop.length === 0)
    errors.push('artefacts.regenerationLoop must be a non-empty string');

  return { ok: errors.length === 0, errors };
}
