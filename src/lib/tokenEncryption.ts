import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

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
 * Encrypts a sensitive OAuth token with AES-256-GCM.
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

export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Unsupported encrypted token format.');
  }
  const key = getKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Corrupted encrypted token metadata.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
