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

export type TokenKeyStrengthReason =
  | 'unconfigured'
  | 'too-short'
  | 'placeholder-or-repeated'
  | 'low-entropy'
  | 'strong-256bit';

export interface TokenEncryptionKeyStrengthReport {
  configured: boolean;
  meetsMinimumLength: boolean;
  strongRandom256Bit: boolean;
  entropyBits: number;
  reason: TokenKeyStrengthReason;
}

function deriveKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  if (/^[A-Za-z0-9+/=]{43,44}$/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === 32) return decoded;
  }
  if (trimmed.length < 16) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be at least 16 characters (32-byte random key recommended).');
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

function shannonEntropyBits(input: string): number {
  if (!input) return 0;
  const counts = new Map<string, number>();
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let entropyPerChar = 0;
  const len = input.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropyPerChar -= p * Math.log2(p);
  }
  return Math.round(entropyPerChar * len * 100) / 100;
}

/**
 * Audits whether `TOKEN_ENCRYPTION_KEY` has true 256-bit random strength
 * (e.g. `openssl rand -hex 32` or `openssl rand -base64 32`) vs a weak/repeated
 * value. Pure metadata only — never returns or logs any portion of the secret.
 */
export function assessTokenEncryptionKeyStrength(
  explicitRaw?: string
): TokenEncryptionKeyStrengthReport {
  const trimmed = (explicitRaw ?? process.env.TOKEN_ENCRYPTION_KEY ?? '').trim();
  if (!trimmed) {
    return {
      configured: false,
      meetsMinimumLength: false,
      strongRandom256Bit: false,
      entropyBits: 0,
      reason: 'unconfigured',
    };
  }
  if (trimmed.length < 16) {
    return {
      configured: false,
      meetsMinimumLength: false,
      strongRandom256Bit: false,
      entropyBits: shannonEntropyBits(trimmed),
      reason: 'too-short',
    };
  }

  const lowered = trimmed.toLowerCase();
  const uniqueChars = new Set(trimmed).size;
  const hasPlaceholder = PLACEHOLDER_TOKENS.some((tok) => lowered.includes(tok));
  const entropyBits = shannonEntropyBits(trimmed);

  if (hasPlaceholder || uniqueChars < 10) {
    return {
      configured: true,
      meetsMinimumLength: true,
      strongRandom256Bit: false,
      entropyBits,
      reason: 'placeholder-or-repeated',
    };
  }

  const isRaw256Hex = /^[0-9a-fA-F]{64}$/.test(trimmed);
  const isRaw256Base64 =
    /^[A-Za-z0-9+/=]{43,44}$/.test(trimmed) && Buffer.from(trimmed, 'base64').length === 32;
  const meetsEntropy = entropyBits >= 128 && (isRaw256Hex || isRaw256Base64 || trimmed.length >= 32);

  if (!meetsEntropy) {
    return {
      configured: true,
      meetsMinimumLength: true,
      strongRandom256Bit: false,
      entropyBits,
      reason: 'low-entropy',
    };
  }

  return {
    configured: true,
    meetsMinimumLength: true,
    strongRandom256Bit: true,
    entropyBits,
    reason: 'strong-256bit',
  };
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
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Unsupported encrypted token format.');
  }
  const activeKey = getKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Corrupted encrypted token metadata.');
  }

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
