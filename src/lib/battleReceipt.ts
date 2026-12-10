import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

interface BattleReceiptPayload {
  v: 1;
  id: string;
  a: string;
  b: string;
  issuedAt: string;
}

function configuredSecret(): string | null {
  const explicit = (process.env.BATTLE_VOTE_SECRET || '').trim();
  if (explicit.length >= 32) return explicit;
  const encryption = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (encryption.length >= 16) return `token-encryption:${encryption}`;
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (service.length >= 16) return `supabase-service:${service}`;
  return null;
}

function previousSecret(): string | null {
  const previous = (process.env.BATTLE_VOTE_SECRET_PREVIOUS || '').trim();
  return previous.length >= 32 ? previous : null;
}

function verificationSecrets(): string[] {
  const current = configuredSecret();
  const previous = previousSecret();
  return [current, previous].filter(
    (value, index, values): value is string => Boolean(value) && values.indexOf(value) === index
  );
}

export function isBattleReceiptConfigured(): boolean {
  return configuredSecret() !== null;
}

/** Presence only; exposed in admin diagnostics to make safe rotation observable. */
export function isBattleReceiptPreviousSecretConfigured(): boolean {
  return previousSecret() !== null;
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
