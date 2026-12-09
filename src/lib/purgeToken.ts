import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * رمز موافقة المحو: يصدره الخادم بعد معاينة حقيقية، ويُقيَّد بالمستخدم
 * وبصمة مجموعة الأهداف وبمهلة قصيرة وبمعرّف فريد أحادي الاستخدام.
 *
 * القرارات:
 * 1. **موقّع بـHMAC**، والسرّ من بيئة الخادم (`PURGE_TOKEN_SECRET`، أو مشتق
 *    من `TOKEN_ENCRYPTION_KEY` عند غيابه). لا سرّ ⟵ لا حذف (fail closed).
 * 2. **مقيَّد بالمستخدم** (`sub`) وبالمعاينة (`previewHash`) وبمهلة (`exp`)
 *    وبمعرّف فريد (`jti`). تغيير أي هدف بعد المعاينة يبطل الموافقة.
 * 3. **الاستهلاك خارج هذا الملف**: المسار يربط user+jti+previewHash ثم يستهلك
 *    المفتاح ذرّيًا عبر `purgeControl.ts` قبل أي حذف.
 * 4. **نمط الفشل صريح**: `missing-secret` ليست `invalid-token`، لأن الأول عطل
 *    تشغيلي والثاني قيمة غير موثوقة.
 */

export const PURGE_TOKEN_TTL_MS = 60_000;
/** يجب أن تبقى بصمة الاستهلاك حيّة حتى نهاية نافذة القبول هذه، لا `exp` فقط. */
export const PURGE_TOKEN_CLOCK_SKEW_MS = 5_000;
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export interface PurgeTokenPayload {
  sub: string;
  previewHash: string;
  exp: number;
  jti: string;
}

export type PurgeTokenFailure =
  | 'missing-secret'
  | 'invalid-token'
  | 'token-expired'
  | 'token-user-mismatch';

export type VerifyResult =
  | { ok: true; payload: PurgeTokenPayload }
  | { ok: false; reason: PurgeTokenFailure };

function secret(): string {
  const explicit = (process.env.PURGE_TOKEN_SECRET || '').trim();
  if (explicit.length >= 32) return explicit;
  const fallback = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (fallback.length >= 32) return `purge:${fallback}`;
  return '';
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(body: string, key: string): string {
  return createHmac('sha256', key).update(body).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function signPurgeToken(
  userId: string,
  previewHash: string,
  ttlMs = PURGE_TOKEN_TTL_MS
): Promise<string> {
  const key = secret();
  if (!key) throw new Error('purge-token-secret-missing');
  if (!SHA256_PATTERN.test(previewHash)) throw new Error('purge-preview-hash-invalid');
  const payload: PurgeTokenPayload = {
    sub: userId,
    previewHash,
    exp: Date.now() + ttlMs,
    jti: crypto.randomUUID(),
  };
  const body = b64url(JSON.stringify(payload));
  return `${body}.${sign(body, key)}`;
}

export async function verifyPurgeToken(
  token: string,
  expectedUserId: string,
  now = Date.now()
): Promise<VerifyResult> {
  const key = secret();
  if (!key) return { ok: false, reason: 'missing-secret' };

  const [body, signature, ...rest] = token.split('.');
  if (!body || !signature || rest.length > 0) return { ok: false, reason: 'invalid-token' };
  if (!safeEqual(signature, sign(body, key))) return { ok: false, reason: 'invalid-token' };

  let payload: PurgeTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PurgeTokenPayload;
  } catch {
    return { ok: false, reason: 'invalid-token' };
  }
  if (
    typeof payload?.sub !== 'string' ||
    typeof payload?.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    typeof payload?.jti !== 'string' ||
    !UUID_PATTERN.test(payload.jti) ||
    typeof payload?.previewHash !== 'string' ||
    !SHA256_PATTERN.test(payload.previewHash)
  ) {
    return { ok: false, reason: 'invalid-token' };
  }
  if (payload.exp + PURGE_TOKEN_CLOCK_SKEW_MS < now) return { ok: false, reason: 'token-expired' };
  if (payload.sub !== expectedUserId) return { ok: false, reason: 'token-user-mismatch' };
  return { ok: true, payload };
}
