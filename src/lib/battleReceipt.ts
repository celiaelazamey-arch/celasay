import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

interface BattleReceiptPayload {
  v: 1;
  id: string;
  a: string;
  b: string;
  issuedAt: string;
}

/**
 * Strict key-purpose separation (one secret per cryptographic purpose):
 * - New Battle receipts are signed EXCLUSIVELY with `BATTLE_VOTE_SECRET` (>= 32 chars).
 * - Never falls back to `TOKEN_ENCRYPTION_KEY`, `TOKEN_ENCRYPTION_KEY_PREVIOUS`,
 *   or `SUPABASE_SERVICE_ROLE_KEY`.
 * - Legacy transition plan: if migrating an older environment whose historic
 *   receipts were signed before `BATTLE_VOTE_SECRET` existed (using the legacy
 *   `token-encryption:<old_key>` string), set `BATTLE_VOTE_SECRET` to a fresh
 *   dedicated 32-byte random secret and explicitly place that legacy string into
 *   `BATTLE_VOTE_SECRET_PREVIOUS` for verification-only acceptance during the
 *   transition window, then remove `BATTLE_VOTE_SECRET_PREVIOUS`.
 */
function configuredSecret(): string | null {
  const explicit = (process.env.BATTLE_VOTE_SECRET || '').trim();
  return explicit.length >= 32 ? explicit : null;
}

function previousSecret(current: string | null): string | null {
  const previous = (process.env.BATTLE_VOTE_SECRET_PREVIOUS || '').trim();
  if (previous.length < 32) return null;
  if (current) {
    const prevBuf = Buffer.from(previous, 'utf8');
    const currBuf = Buffer.from(current, 'utf8');
    if (prevBuf.length === currBuf.length && timingSafeEqual(prevBuf, currBuf)) {
      return null;
    }
  }
  return previous;
}

function verificationSecrets(): string[] {
  const current = configuredSecret();
  if (!current) return [];
  const previous = previousSecret(current);
  return previous ? [current, previous] : [current];
}

export function isBattleReceiptConfigured(): boolean {
  return configuredSecret() !== null;
}

/** Presence only; exposed in admin diagnostics to make safe rotation observable. */
export function isBattleReceiptPreviousSecretConfigured(): boolean {
  const current = configuredSecret();
  if (!current) return false;
  return previousSecret(current) !== null;
}

function signature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(`celasay:battle:v1:${payload}`, 'utf8').digest('base64url');
}

/** Server-only receipt proving that this exact A/B pair came from a live battle. */
export function createBattleReceipt(modelA: string, modelB: string): string | null {
  const secret = configuredSecret();
  if (!secret || !modelA || !modelB || modelA === modelB) return null;
  const payload: BattleReceiptPayload = {
    v: 1,
    id: randomUUID(),
    a: modelA,
    b: modelB,
    issuedAt: new Date().toISOString(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${signature(encoded, secret)}`;
}

export function verifyBattleReceipt(
  receipt: string,
  expected: { modelA: string; modelB: string }
): { id: string; issuedAt: string } | null {
  const secrets = verificationSecrets();
  if (secrets.length === 0 || receipt.length > 2000) return null;
  const [encoded, provided, extra] = receipt.split('.');
  if (!encoded || !provided || extra) return null;
  const providedBuffer = Buffer.from(provided, 'utf8');
  const signatureMatches = secrets
    .map((secret) => Buffer.from(signature(encoded, secret), 'utf8'))
    .map(
      (expectedBuffer) =>
        providedBuffer.length === expectedBuffer.length &&
        timingSafeEqual(providedBuffer, expectedBuffer)
    );
  if (!signatureMatches.some(Boolean)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as BattleReceiptPayload;
    if (
      payload.v !== 1 ||
      payload.a !== expected.modelA ||
      payload.b !== expected.modelB ||
      !/^[0-9a-f-]{36}$/i.test(payload.id) ||
      Number.isNaN(Date.parse(payload.issuedAt))
    ) {
      return null;
    }
    return { id: payload.id, issuedAt: payload.issuedAt };
  } catch {
    return null;
  }
}
