import { sha256Hex } from '@/lib/executionProof';
import {
  SECRET_PATTERNS,
  validateIntentContract,
  type IntentContract,
} from '@/lib/intentContract';
import {
  STALE_AFTER_DAYS,
  classifyClaim,
  type ClaimSourceType,
  type UncertaintyTag,
} from '@/lib/uncertainty';
import {
  verifyEvidenceProvenance,
  type EvidenceProvenanceAttestation,
  type EvidenceReviewInput,
  type EvidenceRelation,
  type EvidenceVerificationMethod,
  type EvidenceVerificationStatus,
  type ProvenanceAttestationStatus,
  type TrustedEvidenceProvenanceKey,
} from '@/lib/evidenceProvenance';

export {
  hashEvidenceReviewerId,
  hashEvidenceReviewScope,
  signEvidenceProvenance,
} from '@/lib/evidenceProvenance';
export type {
  EvidenceProvenanceAttestation,
  EvidenceReviewInput,
  EvidenceRelation,
  EvidenceVerificationMethod,
  EvidenceVerificationStatus,
  TrustedEvidenceProvenanceKey,
} from '@/lib/evidenceProvenance';

/**
 * Evidence & Decision Gate v1.
 *
 * A pure Shadow/Advisory decision layer over Intent Contract acceptance claims.
 * It verifies evidence integrity, detached provenance signatures, freshness,
 * verification status, and contradiction before a claim can receive PROVEN.
 * It invokes no external verifier or tool, changes no permissions, mutates no
 * plan, and never blocks execution.
 */

export const EVIDENCE_DECISION_SCHEMA_VERSION = 1 as const;
const MAX_EVIDENCE = 100;
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,100}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const DAY_MS = 86_400_000;
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/** Internal evaluator input. Raw content and identity fields never leave the report. */
export interface EvidenceInput {
  evidenceId: string;
  claimRefs: string[];
  content: string;
  declaredSha256?: string;
  capturedAtMs?: number;
  provenance: {
    sourceType: ClaimSourceType;
    sourceId: string;
    /** Required for strong human review; raw identity/scope are hashed in reports. */
    review?: EvidenceReviewInput;
    /** Detached signature over content, source, claims, method, status, and review binding. */
    attestation?: EvidenceProvenanceAttestation;
  };
  verification: {
    method: EvidenceVerificationMethod;
    status: EvidenceVerificationStatus;
  };
  relation: EvidenceRelation;
}

export type EvidenceIntegrity = 'valid' | 'tampered' | 'missing';
export type EvidenceFreshness = 'fresh' | 'stale' | 'unknown' | 'invalid';
export type ClaimDecisionVerdict = 'PROVEN' | 'UNPROVEN';
export type EvidenceDecisionVerdict = 'PROVEN' | 'UNPROVEN';

export type EvidenceDecisionIssueCode =
  | 'CONTRACT_INVALID'
  | 'AMBIGUOUS_GOAL'
  | 'CONFLICTING_REQUIREMENTS'
  | 'CLAIM_EVIDENCE_MISSING'
  | 'EVIDENCE_REFERENCE_UNKNOWN'
  | 'EVIDENCE_INTEGRITY_MISSING'
  | 'EVIDENCE_TAMPERED'
  | 'EVIDENCE_STALE'
  | 'EVIDENCE_TIME_UNKNOWN'
  | 'EVIDENCE_TIME_INVALID'
  | 'EVIDENCE_VERIFICATION_FAILED'
  | 'EVIDENCE_VERIFICATION_NOT_RUN'
  | 'EVIDENCE_PROVENANCE_UNVERIFIED'
  | 'EVIDENCE_PROVENANCE_INVALID'
  | 'EVIDENCE_REVIEW_IDENTITY_UNVERIFIED'
  | 'EVIDENCE_REVIEW_SCOPE_UNVERIFIED'
  | 'EVIDENCE_REVIEW_DECISION_MISMATCH'
  | 'EVIDENCE_PROVENANCE_WEAK'
  | 'EVIDENCE_CONFLICT'
  | 'CLAIM_UNSUPPORTED';

export interface EvidenceDecisionIssue {
  code: EvidenceDecisionIssueCode;
  claimId?: string;
  evidenceId?: string;
}

export interface EvidenceRecordReport {
  evidenceId: string;
  linkedClaims: string[];
  provenance: {
    sourceType: ClaimSourceType;
    /** Digest for correlation only; it is not identity proof. */
    sourceFingerprint: string;
    attestation: {
      status: ProvenanceAttestationStatus;
      signatureVerified: boolean;
      sourceAuthorized: boolean;
      /** Digest of the trusted key reference; not a public-key material fingerprint. */
      attestorKeyRefFingerprint?: string;
    };
    review?: {
      reviewerFingerprint: string;
      scopeHash: string;
      decision: 'APPROVE' | 'REJECT';
      identityVerified: boolean;
      scopeBound: boolean;
    };
  };
  integrity: {
    algorithm: 'sha256';
    contentSha256: string;
    status: EvidenceIntegrity;
  };
  freshness: {
    status: EvidenceFreshness;
    ageDays?: number;
  };
  verification: {
    method: EvidenceVerificationMethod;
    status: EvidenceVerificationStatus;
  };
  relation: EvidenceRelation;
  uncertainty: UncertaintyTag;
  strong: boolean;
}

export interface ClaimDecision {
  claimId: string;
  claimFingerprint: string;
  verificationFingerprint: string;
  evidenceIds: string[];
  verdict: ClaimDecisionVerdict;
  reasonCodes: EvidenceDecisionIssueCode[];
}

export interface EvidenceDecisionReport {
  schemaVersion: typeof EVIDENCE_DECISION_SCHEMA_VERSION;
  shadow: true;
  advisory: true;
  wouldBlock: false;
  verdict: EvidenceDecisionVerdict;
  contractHash: string;
  claims: ClaimDecision[];
  evidence: EvidenceRecordReport[];
  issues: EvidenceDecisionIssue[];
  summary: {
    claims: number;
    proven: number;
    unproven: number;
    evidence: number;
    stale: number;
    tampered: number;
    conflictingClaims: number;
  };
}

interface ProcessedEvidence {
  report: EvidenceRecordReport;
  originalClaimRefs: string[];
}

function safeId(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const candidate = value.trim();
  return ID_PATTERN.test(candidate) && !SECRET_PATTERNS.some((pattern) => pattern.test(candidate))
    ? candidate
    : fallback;
}

function addIssue(
  issues: EvidenceDecisionIssue[],
  code: EvidenceDecisionIssueCode,
  claimId?: string,
  evidenceId?: string
): void {
  if (
    !issues.some(
      (issue) =>
        issue.code === code && issue.claimId === claimId && issue.evidenceId === evidenceId
    )
  ) {
    issues.push({ code, ...(claimId ? { claimId } : {}), ...(evidenceId ? { evidenceId } : {}) });
  }
}

function normalizeSourceType(value: unknown): ClaimSourceType {
  return value === 'test-result' ||
    value === 'deterministic-check' ||
    value === 'signed-doc' ||
    value === 'human-review' ||
    value === 'tool-observation' ||
    value === 'model-output' ||
    value === 'user-asserted'
    ? value
    : 'none';
}

function normalizeMethod(value: unknown): EvidenceVerificationMethod {
  return value === 'deterministic-check' ||
    value === 'tool-outcome' ||
    value === 'signed-record' ||
    value === 'human-review'
    ? value
    : 'declared-only';
}

function normalizeVerificationStatus(value: unknown): EvidenceVerificationStatus {
  return value === 'passed' || value === 'failed' ? value : 'not-run';
}

function normalizeRelation(value: unknown): EvidenceRelation {
  return value === 'supports' || value === 'contradicts' ? value : 'neutral';
}

function isStrongMethod(sourceType: ClaimSourceType, method: EvidenceVerificationMethod): boolean {
  if (sourceType === 'test-result' || sourceType === 'deterministic-check') {
    return method === 'deterministic-check';
  }
  if (sourceType === 'signed-doc') return method === 'signed-record';
  if (sourceType === 'human-review') return method === 'human-review';
  return false;
}

function contractIssueMapping(
  contractIssues: string[],
  issues: EvidenceDecisionIssue[]
): boolean {
  let invalid = false;
  if (contractIssues.includes('goal-ambiguous')) {
    addIssue(issues, 'AMBIGUOUS_GOAL');
    invalid = true;
  }
  if (contractIssues.includes('requirements-conflict')) {
    addIssue(issues, 'CONFLICTING_REQUIREMENTS');
    invalid = true;
  }
  if (
    contractIssues.some(
      (issue) => issue !== 'goal-ambiguous' && issue !== 'requirements-conflict'
    )
  ) {
    addIssue(issues, 'CONTRACT_INVALID');
    invalid = true;
  }
  return invalid;
}

/**
 * Seal one in-memory observation at capture time. The returned payload remains
 * internal input; reports expose only its digest and source fingerprint.
 */
export async function sealEvidenceInput(
  input: Omit<EvidenceInput, 'declaredSha256'>
): Promise<EvidenceInput> {
  const content = typeof input.content === 'string' ? input.content : '';
  return { ...input, content, declaredSha256: await sha256Hex(content) };
}

export async function evaluateEvidenceDecision(
  contract: IntentContract,
  evidenceInputs: EvidenceInput[],
  options: {
    nowMs?: number;
    /** Trusted public keys are caller configuration, never evidence-controlled input. */
    trustedProvenanceKeys?: ReadonlyMap<string, TrustedEvidenceProvenanceKey>;
  } = {}
): Promise<EvidenceDecisionReport> {
  const nowMs =
    typeof options.nowMs === 'number' && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const issues: EvidenceDecisionIssue[] = [];
  const contractValidation = validateIntentContract(contract);
  const contractInvalid = contractIssueMapping(contractValidation.issues, issues);

  const contractSource =
    contract && typeof contract === 'object'
      ? (contract as unknown as Record<string, unknown>)
      : {};
  const criteria = (Array.isArray(contractSource.acceptanceCriteria)
    ? contractSource.acceptanceCriteria
    : []) as IntentContract['acceptanceCriteria'];
  const contractHash =
    typeof contractSource.contractHash === 'string' &&
    SHA256_PATTERN.test(contractSource.contractHash)
      ? contractSource.contractHash
      : '';

  const claimPublicIds = new Map<string, string>();
  criteria.forEach((criterion, index) => {
    const original = typeof criterion?.id === 'string' ? criterion.id : '';
    claimPublicIds.set(original, safeId(original, `criterion-${index + 1}`));
  });

  const rawEvidence = Array.isArray(evidenceInputs)
    ? evidenceInputs.slice(0, MAX_EVIDENCE)
    : [];
  const processed: ProcessedEvidence[] = [];

  for (let index = 0; index < rawEvidence.length; index += 1) {
    const raw = rawEvidence[index] as EvidenceInput;
    const rawEvidenceId = typeof raw?.evidenceId === 'string' ? raw.evidenceId : '';
    const evidenceId = safeId(rawEvidenceId, `evidence-${index + 1}`);
    const content = typeof raw?.content === 'string' ? raw.content : '';
    const contentSha256 = await sha256Hex(content);
    const declared =
      typeof raw?.declaredSha256 === 'string' ? raw.declaredSha256.toLowerCase() : '';
    const integrity: EvidenceIntegrity = !SHA256_PATTERN.test(declared)
      ? 'missing'
      : declared === contentSha256
        ? 'valid'
        : 'tampered';
    if (integrity === 'missing') addIssue(issues, 'EVIDENCE_INTEGRITY_MISSING', undefined, evidenceId);
    if (integrity === 'tampered') addIssue(issues, 'EVIDENCE_TAMPERED', undefined, evidenceId);

    const capturedAtMs = raw?.capturedAtMs;
    let freshness: EvidenceFreshness = 'unknown';
    let ageDays: number | undefined;
    if (typeof capturedAtMs === 'number' && Number.isFinite(capturedAtMs)) {
      if (capturedAtMs > nowMs + FUTURE_TOLERANCE_MS) {
        freshness = 'invalid';
        addIssue(issues, 'EVIDENCE_TIME_INVALID', undefined, evidenceId);
      } else {
        ageDays = Math.max(0, Math.floor((nowMs - capturedAtMs) / DAY_MS));
        freshness = ageDays > STALE_AFTER_DAYS ? 'stale' : 'fresh';
        if (freshness === 'stale') addIssue(issues, 'EVIDENCE_STALE', undefined, evidenceId);
      }
    } else {
      addIssue(issues, 'EVIDENCE_TIME_UNKNOWN', undefined, evidenceId);
    }

    const originalClaimRefs = Array.isArray(raw?.claimRefs)
      ? raw.claimRefs.filter((ref): ref is string => typeof ref === 'string').slice(0, 50)
      : [];
    const sourceType = normalizeSourceType(raw?.provenance?.sourceType);
    const sourceId =
      typeof raw?.provenance?.sourceId === 'string' ? raw.provenance.sourceId : 'unknown';
    const method = normalizeMethod(raw?.verification?.method);
    const status = normalizeVerificationStatus(raw?.verification?.status);
    const relation = normalizeRelation(raw?.relation);
    if (status === 'failed') addIssue(issues, 'EVIDENCE_VERIFICATION_FAILED', undefined, evidenceId);
    if (status === 'not-run') {
      addIssue(issues, 'EVIDENCE_VERIFICATION_NOT_RUN', undefined, evidenceId);
    }

    const provenanceVerification = await verifyEvidenceProvenance(
      {
        evidenceId: rawEvidenceId,
        claimRefs: originalClaimRefs,
        content,
        capturedAtMs,
        provenance: {
          sourceType,
          sourceId,
          ...(raw?.provenance?.review ? { review: raw.provenance.review } : {}),
          ...(raw?.provenance?.attestation
            ? { attestation: raw.provenance.attestation }
            : {}),
        },
        verification: { method, status },
        relation,
      },
      options.trustedProvenanceKeys
    );
    if (
      provenanceVerification.status === 'missing' ||
      provenanceVerification.status === 'untrusted' ||
      provenanceVerification.status === 'mismatch'
    ) {
      addIssue(issues, 'EVIDENCE_PROVENANCE_UNVERIFIED', undefined, evidenceId);
    }
    if (provenanceVerification.status === 'invalid') {
      addIssue(issues, 'EVIDENCE_PROVENANCE_INVALID', undefined, evidenceId);
    }

    const review = provenanceVerification.review;
    const reviewDecisionBound =
      sourceType !== 'human-review' ||
      Boolean(
        review &&
          ((relation === 'supports' && review.decision === 'APPROVE') ||
            (relation === 'contradicts' && review.decision === 'REJECT'))
      );
    if (sourceType === 'human-review') {
      if (!review?.identityVerified) {
        addIssue(issues, 'EVIDENCE_REVIEW_IDENTITY_UNVERIFIED', undefined, evidenceId);
      }
      if (!review?.scopeBound) {
        addIssue(issues, 'EVIDENCE_REVIEW_SCOPE_UNVERIFIED', undefined, evidenceId);
      }
      if (!reviewDecisionBound) {
        addIssue(issues, 'EVIDENCE_REVIEW_DECISION_MISMATCH', undefined, evidenceId);
      }
    }

    const provenanceConfirmed =
      provenanceVerification.status === 'verified' &&
      provenanceVerification.signatureVerified &&
      provenanceVerification.sourceAuthorized &&
      (sourceType !== 'human-review' ||
        Boolean(review?.identityVerified && review.scopeBound && reviewDecisionBound));
    const classifiedUncertainty = classifyClaim({
      sourceType,
      ...(ageDays !== undefined ? { ageDays } : {}),
      ...(sourceType === 'human-review' && provenanceConfirmed
        ? { verifiedByHuman: true }
        : {}),
    });
    const uncertainty: UncertaintyTag =
      freshness === 'invalid'
        ? 'unavailable'
        : !provenanceConfirmed && sourceType === 'human-review'
          ? 'needs_human'
          : !provenanceConfirmed && isStrongMethod(sourceType, method)
            ? 'inferred'
            : classifiedUncertainty;
    const strong =
      integrity === 'valid' &&
      freshness === 'fresh' &&
      status === 'passed' &&
      uncertainty === 'confirmed' &&
      provenanceConfirmed &&
      isStrongMethod(sourceType, method);

    const linkedClaims = originalClaimRefs
      .map((ref) => claimPublicIds.get(ref))
      .filter((ref): ref is string => Boolean(ref));
    originalClaimRefs.forEach((ref) => {
      if (!claimPublicIds.has(ref)) {
        addIssue(issues, 'EVIDENCE_REFERENCE_UNKNOWN', undefined, evidenceId);
      }
    });

    processed.push({
      originalClaimRefs,
      report: {
        evidenceId,
        linkedClaims: [...new Set(linkedClaims)],
        provenance: {
          sourceType,
          sourceFingerprint: provenanceVerification.sourceFingerprint,
          attestation: {
            status: provenanceVerification.status,
            signatureVerified: provenanceVerification.signatureVerified,
            sourceAuthorized: provenanceVerification.sourceAuthorized,
            ...(provenanceVerification.attestorKeyRefFingerprint
              ? { attestorKeyRefFingerprint: provenanceVerification.attestorKeyRefFingerprint }
              : {}),
          },
          ...(review ? { review } : {}),
        },
        integrity: { algorithm: 'sha256', contentSha256, status: integrity },
        freshness: { status: freshness, ...(ageDays !== undefined ? { ageDays } : {}) },
        verification: { method, status },
        relation,
        uncertainty,
        strong,
      },
    });
  }

  const decisions: ClaimDecision[] = [];
  for (let index = 0; index < criteria.length; index += 1) {
    const criterion = criteria[index];
    const originalId = typeof criterion?.id === 'string' ? criterion.id : '';
    const claimId = claimPublicIds.get(originalId) ?? `criterion-${index + 1}`;
    const statement = typeof criterion?.statement === 'string' ? criterion.statement : '';
    const verification = typeof criterion?.verify === 'string' ? criterion.verify : '';
    const linked = processed.filter((item) => item.originalClaimRefs.includes(originalId));
    const reasonCodes = new Set<EvidenceDecisionIssueCode>();

    if (linked.length === 0) {
      reasonCodes.add('CLAIM_EVIDENCE_MISSING');
      addIssue(issues, 'CLAIM_EVIDENCE_MISSING', claimId);
    }

    const usable = linked.filter(
      (item) =>
        item.report.integrity.status === 'valid' &&
        item.report.freshness.status === 'fresh' &&
        item.report.verification.status === 'passed'
    );
    const supports = usable.filter((item) => item.report.relation === 'supports');
    const contradicts = usable.filter((item) => item.report.relation === 'contradicts');
    if (supports.length > 0 && contradicts.length > 0) {
      reasonCodes.add('EVIDENCE_CONFLICT');
      addIssue(issues, 'EVIDENCE_CONFLICT', claimId);
    }

    linked.forEach((item) => {
      if (
        item.report.integrity.status === 'valid' &&
        item.report.freshness.status === 'fresh' &&
        item.report.verification.status === 'passed' &&
        item.report.relation === 'supports' &&
        !item.report.strong
      ) {
        reasonCodes.add('EVIDENCE_PROVENANCE_WEAK');
        addIssue(issues, 'EVIDENCE_PROVENANCE_WEAK', claimId, item.report.evidenceId);
      }
      for (const issue of issues) {
        if (issue.evidenceId === item.report.evidenceId) reasonCodes.add(issue.code);
      }
    });

    const hasStrongSupport = supports.some((item) => item.report.strong);
    const proven =
      !contractInvalid &&
      hasStrongSupport &&
      contradicts.length === 0 &&
      !reasonCodes.has('EVIDENCE_CONFLICT');
    if (!proven) {
      reasonCodes.add('CLAIM_UNSUPPORTED');
      addIssue(issues, 'CLAIM_UNSUPPORTED', claimId);
    }

    decisions.push({
      claimId,
      claimFingerprint: await sha256Hex(statement),
      verificationFingerprint: await sha256Hex(verification),
      evidenceIds: linked.map((item) => item.report.evidenceId),
      verdict: proven ? 'PROVEN' : 'UNPROVEN',
      reasonCodes: [...reasonCodes],
    });
  }

  const proven = decisions.filter((decision) => decision.verdict === 'PROVEN').length;
  const conflictingClaims = decisions.filter((decision) =>
    decision.reasonCodes.includes('EVIDENCE_CONFLICT')
  ).length;

  return {
    schemaVersion: EVIDENCE_DECISION_SCHEMA_VERSION,
    shadow: true,
    advisory: true,
    wouldBlock: false,
    verdict:
      decisions.length > 0 && proven === decisions.length ? 'PROVEN' : 'UNPROVEN',
    contractHash,
    claims: decisions,
    evidence: processed.map((item) => item.report),
    issues,
    summary: {
      claims: decisions.length,
      proven,
      unproven: decisions.length - proven,
      evidence: processed.length,
      stale: processed.filter((item) => item.report.freshness.status === 'stale').length,
      tampered: processed.filter((item) => item.report.integrity.status === 'tampered').length,
      conflictingClaims,
    },
  };
}

// ---------------------------------------------------------------------------
// Phase 4 (§10.2): claim ↔ source tagging — read-only labels over a report.
//
// This layer only *derives* labels from an existing EvidenceDecisionReport.
// It never re-evaluates evidence, never mutates the report (so downstream
// hashes over the report stay stable), and never blocks anything:
// `advisory: true` / `wouldBlock: false` are structural, mirroring the
// shadow contract above. Turning the labels off = stop calling this
// function; no data migration or behavior change is involved.
// ---------------------------------------------------------------------------

export type ClaimEvidenceTag =
  | 'supported'
  | 'conflicting'
  | 'insufficient-evidence'
  | 'unlinked';

export interface ClaimEvidenceTagRecord {
  claimId: string;
  tag: ClaimEvidenceTag;
  /** Evidence records linked to this claim (the claim's sources). */
  evidenceIds: string[];
  reasonCodes: EvidenceDecisionIssueCode[];
}

export interface ClaimEvidenceTagging {
  schemaVersion: typeof EVIDENCE_DECISION_SCHEMA_VERSION;
  advisory: true;
  wouldBlock: false;
  /** False when there was no usable report to derive labels from. */
  available: boolean;
  tags: ClaimEvidenceTagRecord[];
  summary: {
    supported: number;
    conflicting: number;
    insufficientEvidence: number;
    unlinked: number;
    total: number;
  };
}

export const CLAIM_EVIDENCE_TAG_LABELS: Record<
  ClaimEvidenceTag,
  { ar: string; en: string }
> = {
  supported: { ar: 'مدعوم بدليل', en: 'evidence-supported' },
  conflicting: { ar: 'دليل متعارض', en: 'conflicting evidence' },
  'insufficient-evidence': { ar: 'دليل غير كافٍ', en: 'insufficient evidence' },
  unlinked: { ar: 'لا دليل مرتبط', en: 'no linked evidence' },
};

const EMPTY_TAGGING_SUMMARY = {
  supported: 0,
  conflicting: 0,
  insufficientEvidence: 0,
  unlinked: 0,
  total: 0,
} as const;

/**
 * Derive a read-only evidence label per claim from an existing report.
 *
 * Precedence is deliberate: `conflicting` wins over everything else (a claim
 * with both usable support and usable contradiction must never read as
 * supported, even in a malformed/hand-built report), then `supported`
 * (verdict PROVEN), then `unlinked` (no evidence linked at all), and finally
 * `insufficient-evidence` (evidence linked but not strong enough to prove).
 *
 * Malformed input yields `available: false` with zeroed counts instead of
 * throwing — a labeling layer must never break the surface it labels.
 */
export function tagClaimsFromEvidenceDecision(
  report: EvidenceDecisionReport | null | undefined
): ClaimEvidenceTagging {
  const unavailable: ClaimEvidenceTagging = {
    schemaVersion: EVIDENCE_DECISION_SCHEMA_VERSION,
    advisory: true,
    wouldBlock: false,
    available: false,
    tags: [],
    summary: { ...EMPTY_TAGGING_SUMMARY },
  };
  if (!report || typeof report !== 'object') return unavailable;
  const claims = (report as { claims?: unknown }).claims;
  if (!Array.isArray(claims)) return unavailable;

  const tags: ClaimEvidenceTagRecord[] = [];
  for (const claim of claims as ClaimDecision[]) {
    if (!claim || typeof claim !== 'object') continue;
    const claimId = typeof claim.claimId === 'string' ? claim.claimId : '';
    if (!claimId) continue;
    const reasonCodes = (Array.isArray(claim.reasonCodes) ? claim.reasonCodes : []).filter(
      (code): code is EvidenceDecisionIssueCode => typeof code === 'string'
    );
    const evidenceIds = (Array.isArray(claim.evidenceIds) ? claim.evidenceIds : []).filter(
      (id): id is string => typeof id === 'string' && id.length > 0
    );
    const tag: ClaimEvidenceTag = reasonCodes.includes('EVIDENCE_CONFLICT')
      ? 'conflicting'
      : claim.verdict === 'PROVEN'
        ? 'supported'
        : evidenceIds.length === 0
          ? 'unlinked'
          : 'insufficient-evidence';
    tags.push({ claimId, tag, evidenceIds, reasonCodes });
  }

  // An array of only-malformed claims is not an empty report: say unavailable
  // rather than "zero claims", so consumers never read damage as emptiness.
  if (claims.length > 0 && tags.length === 0) return unavailable;

  return {
    schemaVersion: EVIDENCE_DECISION_SCHEMA_VERSION,
    advisory: true,
    wouldBlock: false,
    available: true,
    tags,
    summary: {
      supported: tags.filter((t) => t.tag === 'supported').length,
      conflicting: tags.filter((t) => t.tag === 'conflicting').length,
      insufficientEvidence: tags.filter((t) => t.tag === 'insufficient-evidence').length,
      unlinked: tags.filter((t) => t.tag === 'unlinked').length,
      total: tags.length,
    },
  };
}
