/**
 * SA-1/G1 — تقييم سجلات الأدلة واشتقاق حالة كل قدرة.
 */

import { cmpStr, cyrb53, derivedProvenance, nonEmpty, parseMs, stableJsonValue } from '@/lib/snapshotHelpers';
import type { SanitizedInputs } from '@/lib/snapshotSanitize';
import type {
  CapabilityAssessment,
  CapabilityEvidenceRecord,
  CapabilityOverallStatus,
  EvidencePolicyStatus,
  Freshness,
  GroupVerdict,
  InventoryProof,
  SnapshotConflict,
  SubsystemHealthInput,
  SystemSnapshot,
  UnderlyingVerdict,
} from '@/lib/snapshotTypes';

// ---------------------------------------------------------------------------
// Evidence evaluation
// ---------------------------------------------------------------------------

interface EvaluatedRecord {
  record: CapabilityEvidenceRecord;
  recordedMs: number | null;
  freshness: Freshness;
  freshnessReason: string;
  policyStatus: EvidencePolicyStatus;
  judgeable: boolean;
  completeForVerified: boolean;
  contextKey: string;
  scopeTrimmed: string | null;
  envTrimmed: string | null;
}

type TriStateComponent =
  | { state: 'absent' }
  | { state: 'null' }
  | { state: 'value'; value: string | Record<string, unknown> };

function contextComponent(v: string | null | undefined): TriStateComponent {
  if (v === undefined) return { state: 'absent' };
  if (v === null) return { state: 'null' };
  return { state: 'value', value: v.trim() };
}

function conditionsComponent(v: Record<string, unknown> | null | undefined): TriStateComponent {
  if (v === undefined) return { state: 'absent' };
  if (v === null) return { state: 'null' };
  return { state: 'value', value: v };
}

function triStateOf(v: string | Record<string, unknown> | null | undefined): 'absent' | 'null' | 'value' {
  return v === undefined ? 'absent' : v === null ? 'null' : 'value';
}

function contextKeyFor(record: CapabilityEvidenceRecord): string {
  const canonical = stableJsonValue([
    record.capabilityId,
    contextComponent(record.coverageScope),
    contextComponent(record.environment),
    conditionsComponent(record.conditions),
  ]);
  return cyrb53(canonical).toString(16).padStart(14, '0');
}

function evaluateRecord(
  record: CapabilityEvidenceRecord,
  ctx: {
    nowMs: number | null;
    identityCommit: string | null;
    policyStatus: EvidencePolicyStatus;
  },
): EvaluatedRecord {
  const recordedMs = parseMs(record.recordedAt);
  const scopeTrimmed =
    typeof record.coverageScope === 'string' && record.coverageScope.trim() !== '' ? record.coverageScope.trim() : null;
  const envTrimmed =
    typeof record.environment === 'string' && record.environment.trim() !== '' ? record.environment.trim() : null;
  const judgeable = recordedMs !== null && nonEmpty(record.coverageScope ?? null);
  const completeForVerified =
    judgeable &&
    nonEmpty(record.testId) &&
    nonEmpty(record.ref) &&
    record.commitSha !== null &&
    nonEmpty(record.environment ?? null) &&
    record.conditions !== undefined &&
    record.conditions !== null &&
    typeof record.limitations === 'string';

  let freshness: Freshness = 'unknown';
  let freshnessReason: string;
  const policy = record.validityPolicy;
  if (ctx.policyStatus !== 'approved' || policy === null) {
    freshnessReason =
      ctx.policyStatus === 'absent' ? 'policy-absent' : ctx.policyStatus === 'declared-unapproved' ? 'policy-unapproved' : 'policy-status-unknown';
  } else if (recordedMs === null) {
    freshnessReason = 'timestamp-missing';
  } else if (ctx.nowMs === null) {
    freshnessReason = 'clock-unparseable';
  } else if (recordedMs > ctx.nowMs) {
    freshnessReason = 'timestamp-in-future';
  } else if (policy.maxAgeMs === null) {
    freshnessReason = 'no-approved-window';
  } else if (ctx.nowMs - recordedMs > policy.maxAgeMs) {
    freshness = 'stale';
    freshnessReason = 'validity-window-expired';
  } else if (policy.requireCommitMatch) {
    if (ctx.identityCommit === null) {
      freshnessReason = 'identity-commit-unknown';
    } else if (record.commitSha !== ctx.identityCommit) {
      freshness = 'stale';
      freshnessReason = 'commit-mismatch';
    } else {
      freshness = 'fresh';
      freshnessReason = 'within-validity-window';
    }
  } else {
    freshness = 'fresh';
    freshnessReason = 'within-validity-window';
  }

  return {
    record,
    recordedMs,
    freshness,
    freshnessReason,
    policyStatus: ctx.policyStatus,
    judgeable,
    completeForVerified,
    contextKey: contextKeyFor(record),
    scopeTrimmed,
    envTrimmed,
  };
}

export function assessCapabilities(params: {
  safe: SanitizedInputs;
  nowMs: number | null;
  nowStr: string;
  identityCommit: string | null;
  policyStatusFor: (record: CapabilityEvidenceRecord) => EvidencePolicyStatus;
  proofValid: boolean;
  proof: InventoryProof | null;
  unknowns: SystemSnapshot['unknowns'];
  blindSpots: SystemSnapshot['blindSpots'];
  conflicts: SnapshotConflict[];
}): CapabilityAssessment[] {
  const {
    safe, nowMs, nowStr, identityCommit, policyStatusFor,
    proofValid, proof, unknowns, blindSpots, conflicts,
  } = params;
  // --- evaluate evidence records ---
  const evaluated: EvaluatedRecord[] = safe.records.map((record) =>
    evaluateRecord(record, { nowMs, identityCommit, policyStatus: policyStatusFor(record) }),
  );

  const capabilityIdSet = new Set<string>(safe.capabilityIds);
  for (const r of evaluated) capabilityIdSet.add(r.record.capabilityId);
  for (const cid of Object.keys(safe.existence)) capabilityIdSet.add(cid);
  for (const cid of Object.keys(safe.blocked)) capabilityIdSet.add(cid);
  const capabilityIds = [...capabilityIdSet].sort(cmpStr);

  const subsystemById = new Map(safe.subsystems.map((s) => [s.id, s]));

  const capabilities: CapabilityAssessment[] = [];

  for (const cid of capabilityIds) {
    const trace: { rule: string; detail: string }[] = [];
    const cidRecords = evaluated.filter((e) => e.record.capabilityId === cid);
    const existenceEvidence = safe.existence[cid] ?? null;
    const blockedNow = safe.blocked[cid]?.blocked === true;

    // operational context — independent axis, never merged into the verdict
    const subsystemId = safe.subsystemByCapability[cid] ?? null;
    let operationalContext: CapabilityAssessment['operationalContext'];
    if (subsystemId === null) {
      operationalContext = { subsystemId: null, subsystemState: 'not-applicable', provenance: null };
    } else if (subsystemById.has(subsystemId)) {
      const sub = subsystemById.get(subsystemId) as SubsystemHealthInput;
      operationalContext = { subsystemId, subsystemState: sub.state, provenance: sub.provenance };
    } else {
      operationalContext = { subsystemId, subsystemState: 'unknown', provenance: null };
      trace.push({ rule: 'operational-context', detail: `declared subsystem '${subsystemId}' not present in health input` });
    }
    if (blockedNow) trace.push({ rule: 'blockedNow', detail: 'gate evidence declares this capability currently blocked' });

    // group verdicts by context
    const groups = new Map<string, EvaluatedRecord[]>();
    for (const e of cidRecords) {
      const arr = groups.get(e.contextKey) ?? [];
      arr.push(e);
      groups.set(e.contextKey, arr);
    }

    const groupVerdicts: GroupVerdict[] = [];
    let anyConflict = false;
    let newestFailed: { scope: string | null; recordedMs: number } | null = null;
    let newestDegraded: { scope: string | null; recordedMs: number } | null = null;
    let newestVerified: { scope: string | null; recordedMs: number } | null = null;
    let newestStale: { scope: string | null; recordedMs: number } | null = null;

    const newestOf = (arr: EvaluatedRecord[]): EvaluatedRecord | null => {
      let best: EvaluatedRecord | null = null;
      for (const e of arr) {
        if (best === null) {
          best = e;
          continue;
        }
        const a = e.recordedMs ?? -1;
        const b = best.recordedMs ?? -1;
        if (a > b || (a === b && cmpStr(e.record.testId, best.record.testId) > 0)) best = e;
      }
      return best;
    };

    for (const [contextKey, groupRecords] of [...groups.entries()].sort((x, y) => cmpStr(x[0], y[0]))) {
      const deciding = groupRecords.filter((e) => e.judgeable && e.freshness === 'fresh');
      // A real conflict requires contradictory verdicts at the SAME commit:
      // verdicts from different commits are not comparable and never merge.
      const passCommits = new Set(deciding.filter((e) => e.record.verdict === 'pass').map((e) => e.record.commitSha));
      const conflicted = deciding.some((e) => e.record.verdict === 'fail' && passCommits.has(e.record.commitSha));
      const representative = groupRecords[0] as EvaluatedRecord;
      const scope = representative.scopeTrimmed;
      const env = representative.envTrimmed;
      const newestDeciding = newestOf(deciding);
      const newestOverall = newestOf(groupRecords);

      let status: CapabilityOverallStatus;
      if (conflicted) {
        status = 'UNKNOWN';
        anyConflict = true;
        conflicts.push({
          field: `capability:${cid}`,
          entries: deciding
            .filter((e) => e.record.verdict === 'pass' || e.record.verdict === 'fail')
            .map((e) => ({
              sourceId: e.record.testId,
              valueSummary: `${e.record.verdict} scope=${e.scopeTrimmed ?? 'absent'}`,
              observedAt: e.record.recordedAt,
              sourceFingerprint: null,
            })),
          resolution: 'unresolved',
        });
        trace.push({
          rule: 'R1-conflict',
          detail: `context ${contextKey} has contradictory fresh verdicts under one scope/commit/conditions`,
        });
      } else if (newestDeciding !== null) {
        const v = newestDeciding.record.verdict;
        const ms = newestDeciding.recordedMs ?? -1;
        if (v === 'fail') {
          status = 'FAILED';
          if (newestFailed === null || ms > newestFailed.recordedMs) newestFailed = { scope, recordedMs: ms };
        } else if (v === 'partial') {
          status = 'DEGRADED';
          if (newestDegraded === null || ms > newestDegraded.recordedMs) newestDegraded = { scope, recordedMs: ms };
        } else if (
          newestDeciding.completeForVerified &&
          identityCommit !== null &&
          newestDeciding.record.commitSha === identityCommit
        ) {
          status = 'VERIFIED';
          if (newestVerified === null || ms > newestVerified.recordedMs) newestVerified = { scope, recordedMs: ms };
        } else if (newestDeciding.completeForVerified) {
          // Absolute contract rule: VERIFIED requires commit match even if an
          // approved policy declares requireCommitMatch=false.
          status = 'UNKNOWN';
          trace.push({
            rule: 'R2-commit-match-required',
            detail: `fresh pass in context ${contextKey} does not match the snapshot commit; VERIFIED requires commit match absolutely`,
          });
        } else {
          status = 'UNKNOWN';
          trace.push({
            rule: 'R2-incomplete-record',
            detail: `newest fresh pass in context ${contextKey} lacks required fields for VERIFIED`,
          });
        }
      } else {
        const staleJudgeable = groupRecords.filter((e) => e.judgeable && e.freshness === 'stale');
        if (staleJudgeable.length > 0) {
          status = 'STALE';
          const newestStaleRec = newestOf(staleJudgeable) as EvaluatedRecord;
          const ms = newestStaleRec.recordedMs ?? -1;
          if (newestStale === null || ms > newestStale.recordedMs) newestStale = { scope, recordedMs: ms };
          trace.push({
            rule: 'R3-stale',
            detail: `context ${contextKey} has only stale evidence; underlying verdicts preserved`,
          });
        } else {
          status = 'UNKNOWN';
          trace.push({
            rule: 'R2-unverifiable',
            detail: `context ${contextKey} has no fresh approved judgeable evidence`,
          });
        }
      }

      groupVerdicts.push({
        contextKey,
        coverageScope: scope,
        environment: env,
        environmentState: triStateOf(representative.record.environment),
        conditionsState: triStateOf(representative.record.conditions),
        conditionsPresent: representative.record.conditions !== undefined && representative.record.conditions !== null,
        status,
        conflicted,
        newestRecordedAt: newestOverall?.record.recordedAt ?? null,
        recordCount: groupRecords.length,
      });
    }

    let overallStatus: CapabilityOverallStatus;
    let statusScope: string | null = null;
    const inventoryBasis: CapabilityAssessment['inventoryBasis'] = null;

    if (cidRecords.length === 0) {
      // R4 — no functioning evidence
      if (existenceEvidence !== null && blockedNow) {
        overallStatus = 'BLOCKED';
        trace.push({ rule: 'R4-blocked', detail: 'existence proven and gate blocks exercise; no functioning evidence' });
      } else if (existenceEvidence !== null) {
        overallStatus = 'IMPLEMENTED';
        trace.push({ rule: 'R4-implemented', detail: 'existence proven; no functioning evidence supplied' });
      } else if (proofValid && proof !== null) {
        if (proof.knownGaps.includes(cid)) {
          overallStatus = 'UNKNOWN';
          trace.push({ rule: 'R4-unknown', detail: 'capability inside a declared inventory known gap' });
        } else {
          const covering = proof.procedureByScope.find((s) => s.coveredCapabilityIds.includes(cid));
          if (covering && !covering.artifactRefs.includes(cid)) {
            // D2 gate: a structurally valid enumeration is NOT an approved
            // independent inventory mechanism, so absence stays UNKNOWN.
            overallStatus = 'UNKNOWN';
            trace.push({
              rule: 'R4-inventory-gated-d2',
              detail: `absent from a structurally valid enumeration of scope '${covering.scopeId}', but NOT_IMPLEMENTED is unissuable until an auditable inventory mechanism is approved (D2)`,
            });
          } else if (covering) {
            overallStatus = 'UNKNOWN';
            trace.push({
              rule: 'R4-unknown',
              detail: 'listed in inventory enumeration but no existence evidence supplied',
            });
          } else {
            overallStatus = 'UNKNOWN';
            trace.push({ rule: 'R4-unknown', detail: 'outside every declared inventory scope' });
          }
        }
      } else {
        overallStatus = 'UNKNOWN';
        trace.push({ rule: 'R4-unknown', detail: 'no existence evidence, no functioning evidence, no valid inventory proof' });
      }
    } else if (anyConflict) {
      overallStatus = 'UNKNOWN';
      trace.push({ rule: 'R1', detail: 'contradictory fresh evidence in at least one context; nothing hidden' });
    } else if (newestFailed !== null) {
      overallStatus = 'FAILED';
      statusScope = newestFailed.scope;
      trace.push({ rule: 'R2-fail-dominates', detail: 'a fresh failing context exists; passing contexts remain in groupVerdicts' });
    } else if (newestDegraded !== null) {
      overallStatus = 'DEGRADED';
      statusScope = newestDegraded.scope;
      trace.push({ rule: 'R2', detail: 'newest fresh evidence in a context reports partial functioning' });
    } else if (newestVerified !== null) {
      overallStatus = 'VERIFIED';
      statusScope = newestVerified.scope;
      trace.push({ rule: 'R2-verified-scoped', detail: 'fresh approved complete evidence; verdict limited to its coverage scope' });
    } else if (newestStale !== null) {
      overallStatus = 'STALE';
      statusScope = newestStale.scope;
      trace.push({ rule: 'R3', detail: 'only stale evidence available; verdicts preserved in underlyingVerdicts' });
    } else {
      overallStatus = 'UNKNOWN';
      trace.push({ rule: 'R2-unknown', detail: 'evidence exists but none is fresh, approved and judgeable' });
    }

    if (overallStatus === 'UNKNOWN') {
      const firstReason = trace.find((t) => t.rule !== 'blockedNow')?.detail ?? 'insufficient evidence';
      unknowns.push({
        field: `capability:${cid}`,
        reason: firstReason,
        provenance: derivedProvenance(`capability:${cid}`, nowStr, identityCommit),
      });
      if (cidRecords.length === 0 && existenceEvidence === null) {
        blindSpots.push({
          area: `capability:${cid}`,
          reason: 'no-evidence',
          provenance: derivedProvenance(`capability:${cid}`, nowStr, identityCommit),
        });
      }
    }

    const underlyingVerdicts: UnderlyingVerdict[] = [...cidRecords]
      .sort((a, b) => {
        const am = a.recordedMs ?? -1;
        const bm = b.recordedMs ?? -1;
        if (am !== bm) return bm - am;
        return cmpStr(a.record.testId, b.record.testId);
      })
      .map((e) => ({
        testId: e.record.testId,
        verdict: e.record.verdict,
        commitSha: e.record.commitSha,
        recordedAt: e.record.recordedAt,
        coverageScope: e.record.coverageScope ?? null,
        limitations: e.record.limitations,
        freshness: e.freshness,
        policyStatus: e.policyStatus,
        complete: e.completeForVerified,
      }));

    capabilities.push({
      capabilityId: cid,
      overallStatus,
      statusScope,
      underlyingVerdicts,
      groupVerdicts,
      existenceEvidence,
      inventoryBasis,
      operationalContext,
      blockedNow,
      derivationTrace: trace,
      provenance: derivedProvenance(`capability:${cid}`, nowStr, identityCommit),
    });
  }
  return capabilities;
}
