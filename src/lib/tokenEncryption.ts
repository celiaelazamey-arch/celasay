import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const PREFIX = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

const PLACEHOLDER_TOKENS = [
  'change-me',
  'changeme',
  'example',
  'your-secret',
  'placeholder',
  'password',
  'token_encryption_key',
  'test-secret',
];

export type DecryptionKeySlot = 'current' | 'previous';

export interface DecryptedSecretResult {
  plaintext: string;
  keySlot: DecryptionKeySlot;
  needsReencryption: boolean;
}

export type TokenKeyEncodingKind =
  | 'unconfigured'
  | 'too-short'
  | 'hex-32-bytes'
  | 'base64-32-bytes'
  | 'legacy-passphrase-sha256';

export type TokenKeyValidationReason =
  | 'unconfigured'
  | 'too-short'
  | 'legacy-passphrase-not-raw-32-bytes'
  | 'trivial-pattern-or-placeholder'
  | 'valid-32-byte-encoded-key';

export interface TokenEncryptionKeyFormatReport {
  configured: boolean;
  meetsMinimumLength: boolean;
  encoding: TokenKeyEncodingKind;
  /** Exact decoded byte length when hex/base64, or null for legacy UTF-8 passphrases. */
  decodedBytes: number | null;
  hasTrivialPattern: boolean;
  /**
   * True iff the input decodes directly to 32 bytes (64-char hex or canonical
   * 32-byte base64/base64url) and contains no trivial repeating cycle or placeholder.
   */
  validStrict32ByteKey: boolean;
  /**
   * Always `false`: post-hoc inspection of a single string CANNOT prove that
   * the key came from a CSPRNG. Keys must be generated via `openssl rand -hex 32`
   * or `crypto.randomBytes(32)`.
   */
  cryptographicRandomnessProven: false;
  reason: TokenKeyValidationReason;
}

function tryDecodeCanonicalBase64Key(trimmed: string): Buffer | null {
  // Standard base64 (43 chars unpadded or 44 chars with '=' padding for 32 bytes)
  if (/^[A-Za-z0-9+/]{43}=?$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === KEY_BYTES) {
      const reencoded = buf.toString('base64');
      const normalizedInput = trimmed.endsWith('=') ? trimmed : `${trimmed}=`;
      if (reencoded === normalizedInput) return buf;
    }
  }
  // URL-safe base64url (43 chars unpadded or 44 chars with '=' padding for 32 bytes)
  if (/^[A-Za-z0-9_-]{43}=?$/.test(trimmed)) {
    const rawNoPad = trimmed.replace(/=+$/, '');
    const buf = Buffer.from(rawNoPad, 'base64url');
    if (buf.length === KEY_BYTES && buf.toString('base64url') === rawNoPad) {
      return buf;
    }
  }
  return null;
}

/**
 * Detects trivial non-random byte structures (all-identical bytes, short
 * repeating period <= 8 bytes such as `0123456789abcdef` repeated 4x, or
 * strictly monotonic sequential bytes). Necessary sanity guard, NOT a proof of
 * CSPRNG provenance.
 */
function hasTrivialBytePattern(buf: Buffer, rawText: string): boolean {
  const lowered = rawText.toLowerCase();
  if (PLACEHOLDER_TOKENS.some((tok) => lowered.includes(tok))) {
    return true;
  }
  if (buf.length !== KEY_BYTES) return true;

  // Reject if fewer than 8 distinct byte values exist across 32 bytes.
  const distinctBytes = new Set(buf).size;
  if (distinctBytes < 8) {
    return true;
  }

  // Reject exact periodic repetition of period 1..16 bytes (e.g. 8-byte pattern repeated 4x).
  for (const period of [1, 2, 4, 8, 16]) {
    let periodic = true;
    for (let i = period; i < buf.length; i += 1) {
      if (buf[i] !== buf[i % period]) {
        periodic = false;
        break;
      }
    }
    if (periodic) return true;
  }

  // Reject strictly ascending or descending byte sequences (mod 256).
  let ascending = true;
  let descending = true;
  for (let i = 1; i < buf.length; i += 1) {
    if (buf[i] !== ((buf[i - 1] + 1) & 0xff)) ascending = false;
    if (buf[i] !== ((buf[i - 1] - 1) & 0xff)) descending = false;
  }
  return ascending || descending;
}

/**
 * Parses and validates a strict 32-byte encoded key (64-char hex or canonical
 * 32-byte base64/base64url), rejecting arbitrary passphrases and trivial
 * repeating patterns. Never includes key material in thrown errors.
 */
export function parseStrict32ByteKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Encryption key is empty; expected 32-byte hex or base64 value.');
  }
  let decoded: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    decoded = Buffer.from(trimmed, 'hex');
  } else {
    decoded = tryDecodeCanonicalBase64Key(trimmed);
  }
  if (!decoded || decoded.length !== KEY_BYTES) {
    throw new Error(
      'Encryption key must decode to exactly 32 bytes (64 hex chars or 43/44-char base64).'
    );
  }
  if (hasTrivialBytePattern(decoded, trimmed)) {
    throw new Error('Encryption key exhibits a trivial repeating or placeholder byte pattern.');
  }
  return decoded;
}

function deriveKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = tryDecodeCanonicalBase64Key(trimmed);
  if (b64) {
    return b64;
  }
  if (trimmed.length < 16) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY must be at least 16 characters (32-byte random key recommended).'
    );
  }
  return createHash('sha256').update(trimmed, 'utf8').digest();
}

export function isTokenEncryptionConfigured(): boolean {
  const raw = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  return raw.length >= 16;
}

function getKey(): Buffer {
  const raw = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (!raw) {
    throw new Error('TOKEN_ENCRYPTION_KEY is not configured.');
  }
  return deriveKey(raw);
}

/**
 * Optional decryption-only predecessor key used during a controlled key
 * rotation window (`TOKEN_ENCRYPTION_KEY_PREVIOUS`). Never used to encrypt new
 * secrets; ignored if absent, shorter than 16 chars, or identical to the
 * active `TOKEN_ENCRYPTION_KEY`.
 */
function getPreviousKey(activeKey: Buffer): Buffer | null {
  const rawPrev = (process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS || '').trim();
  if (rawPrev.length < 16) return null;
  const candidate = deriveKey(rawPrev);
  if (candidate.length === activeKey.length && timingSafeEqual(candidate, activeKey)) {
    return null;
  }
  return candidate;
}

/**
 * Presence-only boolean for admin diagnostics (`/api/health?deep=true`):
 * reports whether a distinct decryption-only rotation predecessor is active,
 * without ever exposing values or lengths.
 */
export function isTokenEncryptionPreviousKeyConfigured(): boolean {
  if (!isTokenEncryptionConfigured()) return false;
  try {
    const active = getKey();
    return getPreviousKey(active) !== null;
  } catch {
    return false;
  }
}

/**
 * Validates whether `TOKEN_ENCRYPTION_KEY` is formatted as an explicit decoded
 * 32-byte key (hex or base64/base64url) free of trivial repeating patterns, vs
 * a legacy UTF-8 passphrase hashed with SHA-256.
 *
 * Note: `cryptographicRandomnessProven` is always `false` because no post-hoc
 * check on a single string can prove CSPRNG provenance; operators must generate
 * keys using `openssl rand -hex 32` or `openssl rand -base64 32`.
 */
export function validateTokenEncryptionKeyFormat(
  explicitRaw?: string
): TokenEncryptionKeyFormatReport {
  const trimmed = (explicitRaw ?? process.env.TOKEN_ENCRYPTION_KEY ?? '').trim();
  if (!trimmed) {
    return {
      configured: false,
      meetsMinimumLength: false,
      encoding: 'unconfigured',
      decodedBytes: null,
      hasTrivialPattern: false,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'unconfigured',
    };
  }
  if (trimmed.length < 16) {
    return {
      configured: false,
      meetsMinimumLength: false,
      encoding: 'too-short',
      decodedBytes: null,
      hasTrivialPattern: false,
      validStrict32ByteKey: false,
      cryptographicRandomnessProven: false,
      reason: 'too-short',
    };
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, 'hex');
    const trivial = hasTrivialBytePattern(decoded, trimmed);
    return {
      configured: true,
      meetsMinimumLength: true,
      encoding: 'hex-32-bytes',
      decodedBytes: KEY_BYTES,
      hasTrivialPattern: trivial,
      validStrict32ByteKey: !trivial,
      cryptographicRandomnessProven: false,
      reason: trivial ? 'trivial-pattern-or-placeholder' : 'valid-32-byte-encoded-key',
    };
  }

  const decodedB64 = tryDecodeCanonicalBase64Key(trimmed);
  if (decodedB64) {
    const trivial = hasTrivialBytePattern(decodedB64, trimmed);
    return {
      configured: true,
      meetsMinimumLength: true,
      encoding: 'base64-32-bytes',
      decodedBytes: KEY_BYTES,
      hasTrivialPattern: trivial,
      validStrict32ByteKey: !trivial,
      cryptographicRandomnessProven: false,
      reason: trivial ? 'trivial-pattern-or-placeholder' : 'valid-32-byte-encoded-key',
    };
  }

  const lowered = trimmed.toLowerCase();
  const hasPlaceholder =
    PLACEHOLDER_TOKENS.some((tok) => lowered.includes(tok)) || new Set(trimmed).size < 8;
  return {
    configured: true,
    meetsMinimumLength: true,
    encoding: 'legacy-passphrase-sha256',
    decodedBytes: null,
    hasTrivialPattern: hasPlaceholder,
    validStrict32ByteKey: false,
    cryptographicRandomnessProven: false,
    reason: hasPlaceholder
      ? 'trivial-pattern-or-placeholder'
      : 'legacy-passphrase-not-raw-32-bytes',
  };
}

function parseEnvelope(payload: string): { iv: Buffer; tag: Buffer; ciphertext: Buffer } {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Unsupported encrypted token format.');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Corrupted encrypted token metadata.');
  }
  return { iv, tag, ciphertext };
}

function decryptWithSpecificKey(key: Buffer, iv: Buffer, tag: Buffer, ciphertext: Buffer): string {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Encrypts a sensitive OAuth token with AES-256-GCM using the active primary
 * `TOKEN_ENCRYPTION_KEY` only (never `TOKEN_ENCRYPTION_KEY_PREVIOUS`).
 * Format: `v1:<iv_b64>:<auth_tag_b64>:<ciphertext_b64>`
 */
export function encryptSecret(plaintext: string): string {
  const key = getKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PREFIX,
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

/**
 * Decrypts an AES-256-GCM payload (`v1:<iv>:<tag>:<ct>`), trying the active
 * `TOKEN_ENCRYPTION_KEY` first and falling back to `TOKEN_ENCRYPTION_KEY_PREVIOUS`
 * during a controlled key rotation window. Reports whether re-encryption under
 * the active key is needed.
 */
export function decryptSecretWithMetadata(payload: string): DecryptedSecretResult {
  const { iv, tag, ciphertext } = parseEnvelope(payload);
  const activeKey = getKey();

  try {
    const plaintext = decryptWithSpecificKey(activeKey, iv, tag, ciphertext);
    return { plaintext, keySlot: 'current', needsReencryption: false };
  } catch {
    const prevKey = getPreviousKey(activeKey);
    if (prevKey) {
      try {
        const plaintext = decryptWithSpecificKey(prevKey, iv, tag, ciphertext);
        return { plaintext, keySlot: 'previous', needsReencryption: true };
      } catch {
        // Fall through to generic authentication error.
      }
    }
    throw new Error('Unable to authenticate encrypted token.');
  }
}

export function decryptSecret(payload: string): string {
  return decryptSecretWithMetadata(payload).plaintext;
}

/**
 * Checks whether a ciphertext authenticates strictly under the active
 * `TOKEN_ENCRYPTION_KEY` ALONE (ignoring `TOKEN_ENCRYPTION_KEY_PREVIOUS`).
 * Used by pre-retirement verification to prove zero dormant records still
 * depend on `TOKEN_ENCRYPTION_KEY_PREVIOUS` before removing it.
 */
export function canDecryptWithActiveKeyOnly(payload: string): boolean {
  try {
    const { iv, tag, ciphertext } = parseEnvelope(payload);
    const activeKey = getKey();
    decryptWithSpecificKey(activeKey, iv, tag, ciphertext);
    return true;
  } catch {
    return false;
  }
}

/**
 * Re-encrypts a stored ciphertext under the active `TOKEN_ENCRYPTION_KEY` if
 * (and only if) it was authenticated via `TOKEN_ENCRYPTION_KEY_PREVIOUS`.
 * Leaves ciphertexts already sealed under the active key untouched.
 */
export function reencryptSecretIfNeeded(payload: string): {
  ciphertext: string;
  rotated: boolean;
} {
  const { plaintext, needsReencryption } = decryptSecretWithMetadata(payload);
  if (!needsReencryption) {
    return { ciphertext: payload, rotated: false };
  }
  return {
    ciphertext: encryptSecret(plaintext),
    rotated: true,
  };
}
