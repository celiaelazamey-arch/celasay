import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  signPurgeToken,
  verifyPurgeToken,
  PURGE_TOKEN_TTL_MS,
} from '../src/lib/purgeToken';

const SECRET = createHash('sha256').update('celasay/purge-token/unit/v1').digest('base64url');
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('purgeToken', () => {
  beforeEach(() => {
    vi.stubEnv('PURGE_TOKEN_SECRET', SECRET);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('يوقّع ويتحقّق لصاحب الرمز نفسه', async () => {
    const token = await signPurgeToken(USER);
    const res = await verifyPurgeToken(token, USER);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.payload.sub).toBe(USER);
    expect(res.payload.jti).toMatch(/[0-9a-f-]{36}/);
  });

  it('يرفض رمز مستخدم آخر', async () => {
    const token = await signPurgeToken(OTHER);
    expect(await verifyPurgeToken(token, USER)).toEqual({ ok: false, reason: 'token-user-mismatch' });
  });

  it('يرفض رمزًا منتهيًا بعد المهلة + هامش الساعة', async () => {
    const token = await signPurgeToken(USER, 1_000);
    const later = Date.now() + PURGE_TOKEN_TTL_MS;
    expect(await verifyPurgeToken(token, USER, later)).toEqual({ ok: false, reason: 'token-expired' });
  });

  it('يرفض توقيعًا مُلفّقًا أو مُعدّلًا', async () => {
    const token = await signPurgeToken(USER);
    const [body, sig] = token.split('.');
    expect(await verifyPurgeToken(`${body}.${sig.slice(0, -2)}aa`, USER)).toEqual({
      ok: false,
      reason: 'invalid-token',
    });
    expect(await verifyPurgeToken(`${body.slice(0, -2)}xx.${sig}`, USER)).toEqual({
      ok: false,
      reason: 'invalid-token',
    });
    expect(await verifyPurgeToken('garbage', USER)).toEqual({ ok: false, reason: 'invalid-token' });
    expect(await verifyPurgeToken(`${body}.${sig}.extra`, USER)).toEqual({
      ok: false,
      reason: 'invalid-token',
    });
  });

  it('يفشل مغلقًا حين يغيب السرّ (لا سرّ ⟵ لا رمز)', async () => {
    vi.stubEnv('PURGE_TOKEN_SECRET', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    await expect(signPurgeToken(USER)).rejects.toThrow('purge-token-secret-missing');
    expect(await verifyPurgeToken('abc.def', USER)).toEqual({ ok: false, reason: 'missing-secret' });
  });

  it('يقبل سرًا مشتقًا من TOKEN_ENCRYPTION_KEY عند غياب السرّ المخصّص', async () => {
    vi.stubEnv('PURGE_TOKEN_SECRET', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', SECRET);
    const token = await signPurgeToken(USER);
    expect((await verifyPurgeToken(token, USER)).ok).toBe(true);
  });

  it('يرفض سرًا قصيرًا (أقل من 32 حرفًا) بدل قبوله', async () => {
    vi.stubEnv('PURGE_TOKEN_SECRET', 'short');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    await expect(signPurgeToken(USER)).rejects.toThrow('purge-token-secret-missing');
  });

  it('كل إصدار يحمل jti مختلفًا', async () => {
    const a = await signPurgeToken(USER);
    const b = await signPurgeToken(USER);
    expect(a).not.toBe(b);
  });
});
