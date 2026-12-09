import { sha256Hex } from '@/lib/executionProof';
import type { ClaimSourceType } from '@/lib/uncertainty';

/**
 * Cryptographic provenance binding for Evidence & Decision v1.
 *
 * A content digest proves integrity only. This module separately verifies that
 * a trusted key signed the exact evidence identity, content digest, source,
 * claim links, verification result, relation, capture time, and (for human
 * review) reviewer/scope/decision binding. It performs no I/O and grants no
 * execution authority.
 */

export const EVIDENCE_PROVENANCE_SCHEMA_VERSION = 1 as const;
export const EVIDENCE_PROVENANCE_ALGORITHM = 'ECDSA_P256_SHA256' as const;
const KEY_ID_PATTERN = /^[A-Za-z0-9_.:-]{3,128}$/;

export type EvidenceRelation = 'supports' | 'contradicts' | 'neutral';
export type EvidenceVerificationMethod =
  | 'deterministic-check'
  | 'tool-outcome'
  | 'signed-record'
  | 'human-review'
  | 'declared-only';
export type EvidenceVerificationStatus = 'passed' | 'failed' | 'not-run';
export type EvidenceReviewDecision = 'APPROVE' | 'REJECT';

export interface EvidenceReviewInput {
  reviewerId: string;
  scope: string;
  decision: EvidenceReviewDecision;
}

export interface EvidenceProvenanceAttestationBody {
  schemaVersion: 1;
  algorithm: typeof EVIDENCE_PROVENANCE_ALGORITHM;
  keyId: string;
  evidenceId: string;
  contentSha256: string;
  claimRefsSha256: string;
  sourceType: ClaimSourceType;
  sourceFingerprint: string;
  verificationMethod: EvidenceVerificationMethod;
  verificationStatus: EvidenceVerificationStatus;
  relation: EvidenceRelation;
  capturedAtMs: number | null;
  review?: {
    reviewerFingerprint: string;
    scopeHash: string;
    decision: EvidenceReviewDecision;
  };
}

export interface EvidenceProvenanceAttestation
  extends EvidenceProvenanceAttestationBody {
  signature: string;
}

export interface EvidenceProvenanceSubject {
  evidenceId: string;
  claimRefs: string[];
  content: string;
  capturedAtMs?: number;
  provenance: {
    sourceType: ClaimSourceType;
    sourceId: string;
    review?: EvidenceReviewInput;
    attestation?: EvidenceProvenanceAttestation;
  };
  verification: {
    method: EvidenceVerificationMethod;
    status: EvidenceVerificationStatus;
  };
  relation: EvidenceRelation;
}

/** The caller supplies this trust root; raw evidence cannot add a trusted key. */
export interface TrustedEvidenceProvenanceKey {
  publicKey: CryptoKey;
  allowedSourceTypes: ClaimSourceType[];
  /** Exact source identities this key may attest; values are SHA-256 fingerprints. */
  allowedSourceFingerprints: string[];
  /** Required for human-review: the key must belong to this exact reviewer. */
  reviewerFingerprint?: string;
  /** Required for human-review: approval is limited to these exact scopes. */
  allowedReviewScopeHashes?: string[];
}

export type ProvenanceAttestationStatus =
  | 'verified'
  | 'missing'
  | 'untrusted'
  | 'mismatch'
  | 'invalid';

export interface EvidenceProvenanceVerification {
  status: ProvenanceAttestationStatus;
  sourceFingerprint: string;
  /** Digest of the caller-owned key reference; not a public-key material fingerprint. */
  attestorKeyRefFingerprint?: string;
  signatureVerified: boolean;
  sourceAuthorized: boolean;
  review?: {
    reviewerFingerprint: string;
    scopeHash: string;
    decision: EvidenceReviewDecision;
    identityVerified: boolean;
    scopeBound: boolean;
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, nested]) => nested !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}

function base64UrlToBytes(value: string): Uint8Array | null {
  if (value.length > 256 || !/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(
      Math.ceil(value.length / 4) * 4,
      '='
    );
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function isEcdsaP256Key(
  key: CryptoKey,
  expectedType: 'private' | 'public',
  requiredUsage: 'sign' | 'verify'
): boolean {
  const algorithm = key.algorithm;
  return (
    key.type === expectedType &&
    key.usages.includes(requiredUsage) &&
    algorithm.name === 'ECDSA' &&
    'namedCurve' in algorithm &&
    algorithm.namedCurve === 'P-256'
  );
}

function exactStringRefs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function normalizedReview(value: unknown): EvidenceReviewInput | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const review = value as Record<string, unknown>;
  if (
    typeof review.reviewerId !== 'string' ||
    !review.reviewerId.trim() ||
    typeof review.scope !== 'string' ||
    !review.scope.trim() ||
    (review.decision !== 'APPROVE' && review.decision !== 'REJECT')
  ) {
    return undefined;
  }
  return {
    reviewerId: review.reviewerId,
    scope: review.scope,
    decision: review.decision,
  };
}

export async function hashEvidenceReviewerId(reviewerId: string): Promise<string> {
  return sha256Hex(reviewerId);
}

export async function hashEvidenceReviewScope(scope: string): Promise<string> {
  return sha256Hex(scope);
}

async function buildAttestationBody(
  subject: EvidenceProvenanceSubject,
  keyId: string
): Promise<EvidenceProvenanceAttestationBody> {
  const review = normalizedReview(subject?.provenance?.review);
  return {
    schemaVersion: EVIDENCE_PROVENANCE_SCHEMA_VERSION,
    algorithm: EVIDENCE_PROVENANCE_ALGORITHM,
    keyId,
    evidenceId: typeof subject?.evidenceId === 'string' ? subject.evidenceId : '',
    contentSha256: await sha256Hex(
      typeof subject?.content === 'string' ? subject.content : ''
    ),
    claimRefsSha256: await sha256Hex(canonicalJson(exactStringRefs(subject?.claimRefs))),
    sourceType: subject?.provenance?.sourceType ?? 'none',
    sourceFingerprint: await sha256Hex(
      typeof subject?.provenance?.sourceId === 'string'
        ? subject.provenance.sourceId
        : 'unknown'
    ),
    verificationMethod: subject?.verification?.method ?? 'declared-only',
    verificationStatus: subject?.verification?.status ?? 'not-run',
    relation: subject?.relation ?? 'neutral',
    capturedAtMs:
      typeof subject?.capturedAtMs === 'number' && Number.isFinite(subject.capturedAtMs)
        ? subject.capturedAtMs
        : null,
    ...(review
      ? {
          review: {
            reviewerFingerprint: await hashEvidenceReviewerId(review.reviewerId),
            scopeHash: await hashEvidenceReviewScope(review.scope),
            decision: review.decision,
          },
        }
      : {}),
  };
}

/** Sign a detached provenance record with a private key held outside evidence input. */
export async function signEvidenceProvenance(
  subject: EvidenceProvenanceSubject,
  options: { keyId: string; privateKey: CryptoKey }
): Promise<EvidenceProvenanceAttestation> {
  if (!KEY_ID_PATTERN.test(options.keyId)) throw new Error('provenance-key-id-invalid');
  if (!isEcdsaP256Key(options.privateKey, 'private', 'sign')) {
    throw new Error('provenance-signing-key-must-be-ecdsa-p256');
  }
  const body = await buildAttestationBody(subject, options.keyId);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    options.privateKey,
    new TextEncoder().encode(canonicalJson(body))
  );
  return {
    ...body,
    signature: bytesToBase64Url(new Uint8Array(signature)),
  };
}

function unsignedAttestation(
  attestation: EvidenceProvenanceAttestation
): EvidenceProvenanceAttestationBody {
  const body = { ...attestation } as Partial<EvidenceProvenanceAttestation>;
  delete body.signature;
  return body as EvidenceProvenanceAttestationBody;
}

/** Verify signature, trusted source authority, and reviewer/scope binding. */
export async function verifyEvidenceProvenance(
  subject: EvidenceProvenanceSubject,
  trustedKeys: ReadonlyMap<string, TrustedEvidenceProvenanceKey> = new Map()
): Promise<EvidenceProvenanceVerification> {
  const sourceId =
    typeof subject?.provenance?.sourceId === 'string'
      ? subject.provenance.sourceId
      : 'unknown';
  const sourceFingerprint = await sha256Hex(sourceId);
  const attestation = subject?.provenance?.attestation;
  if (!attestation || typeof attestation !== 'object') {
    return {
      status: 'missing',
      sourceFingerprint,
      signatureVerified: false,
      sourceAuthorized: false,
    };
  }

  const keyId = typeof attestation.keyId === 'string' ? attestation.keyId : '';
  const attestorKeyRefFingerprint = await sha256Hex(keyId || 'unknown');
  const trusted = KEY_ID_PATTERN.test(keyId) ? trustedKeys.get(keyId) : undefined;
  const expected = await buildAttestationBody(subject, keyId);
  let review: EvidenceProvenanceVerification['review'];
  if (expected.review) {
    review = {
      ...expected.review,
      identityVerified:
        trusted?.reviewerFingerprint === expected.review.reviewerFingerprint &&
        expected.sourceFingerprint === expected.review.reviewerFingerprint,
      scopeBound: Boolean(
        trusted?.allowedReviewScopeHashes?.includes(expected.review.scopeHash)
      ),
    };
  }

  if (
    attestation.schemaVersion !== EVIDENCE_PROVENANCE_SCHEMA_VERSION ||
    attestation.algorithm !== EVIDENCE_PROVENANCE_ALGORITHM ||
    canonicalJson(unsignedAttestation(attestation)) !== canonicalJson(expected)
  ) {
    return {
      status: 'mismatch',
      sourceFingerprint,
      attestorKeyRefFingerprint,
      signatureVerified: false,
      sourceAuthorized: false,
      ...(review ? { review } : {}),
    };
  }
  if (
    !trusted ||
    !trusted.allowedSourceTypes.includes(expected.sourceType) ||
    !trusted.allowedSourceFingerprints.includes(expected.sourceFingerprint)
  ) {
    return {
      status: 'untrusted',
      sourceFingerprint,
      attestorKeyRefFingerprint,
      signatureVerified: false,
      sourceAuthorized: false,
      ...(review ? { review } : {}),
    };
  }
  if (!isEcdsaP256Key(trusted.publicKey, 'public', 'verify')) {
    return {
      status: 'invalid',
      sourceFingerprint,
      attestorKeyRefFingerprint,
      signatureVerified: false,
      sourceAuthorized: true,
      ...(review ? { review } : {}),
    };
  }

  const signature = base64UrlToBytes(attestation.signature);
  if (!signature) {
    return {
      status: 'invalid',
      sourceFingerprint,
      attestorKeyRefFingerprint,
      signatureVerified: false,
      sourceAuthorized: true,
      ...(review ? { review } : {}),
    };
  }
  let signatureVerified = false;
  try {
    signatureVerified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      trusted.publicKey,
      Uint8Array.from(signature).buffer,
      new TextEncoder().encode(canonicalJson(expected))
    );
  } catch {
    signatureVerified = false;
  }
  return {
    status: signatureVerified ? 'verified' : 'invalid',
    sourceFingerprint,
    attestorKeyRefFingerprint,
    signatureVerified,
    sourceAuthorized: true,
    ...(review ? { review } : {}),
  };
}
