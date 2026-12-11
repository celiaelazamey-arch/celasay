import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  signPurgeToken,
  verifyPurgeToken,
  PURGE_TOKEN_TTL_MS,
} from '../src/lib/purgeToken';
import { hashPreviewTargets } from '../src/lib/purgeControl';

const SECRET = createHash('sha256').update('celasay/purge-token/unit/v1').digest('base64url');
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PREVIEW = hashPreviewTargets(['session:a', 'connector:1']);

describe('purgeToken', () => {
  beforeEach(() => {
    vi.stubEnv('PURGE_TOKEN_SECRET', SECRET);
    vi.stubEnv('PURGE_TOKEN_SECRET_PREVIOUS', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('يوقّع المستخدم وبصمة المعاينة ويتحقق منهما', async () => {
    const token = await signPurgeToken(USER, PREVIEW);
    const res = await verifyPurgeToken(token, USER);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.payload.sub).toBe(USER);
    expect(res.payload.previewHash).toBe(PREVIEW);
    expect(res.payload.jti).toMatch(/[0-9a-f-]{36}/);
  });

  it('يرفض رمز مستخدم آخر', async () => {
    const token = await signPurgeToken(OTHER, PREVIEW);
    expect(await verifyPurgeToken(token, USER)).toEqual({ ok: false, reason: 'token-user-mismatch' });
  });

  it('يرفض رمزًا منتهيًا بعد المهلة + هامش الساعة', async () => {
    const token = await signPurgeToken(USER, PREVIEW, 1_000);
    const later = Date.now() + PURGE_TOKEN_TTL_MS;
    expect(await verifyPurgeToken(token, USER, later)).toEqual({ ok: false, reason: 'token-expired' });
  });

  it('يرفض توقيعًا مُلفّقًا أو مُعدّلًا', async () => {
    const token = await signPurgeToken(USER, PREVIEW);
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

  it('يرفض بصمة معاينة غير SHA-256 قبل إصدار الرمز', async () => {
    await expect(signPurgeToken(USER, 'not-a-hash')).rejects.toThrow('purge-preview-hash-invalid');
  });

  it('يفشل مغلقًا حين يغيب السرّ (لا سرّ ⟵ لا رمز)', async () => {
    vi.stubEnv('PURGE_TOKEN_SECRET', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    await expect(signPurgeToken(USER, PREVIEW)).rejects.toThrow('purge-token-secret-missing');
    expect(await verifyPurgeToken('abc.def', USER)).toEqual({ ok: false, reason: 'missing-secret' });
  });

  it('يرفض خلط مفاتيح التشفير بمفاتيح التوقيع (لا يشتق من TOKEN_ENCRYPTION_KEY أو TOKEN_ENCRYPTION_KEY_PREVIOUS)', async () => {
    vi.stubEnv('PURGE_TOKEN_SECRET', '');
    vi.stubEnv('PURGE_TOKEN_SECRET_PREVIOUS', '');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', SECRET);
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_PREVIOUS', SECRET);
    await expect(signPurgeToken(USER, PREVIEW)).rejects.toThrow('purge-token-secret-missing');
    expect(await verifyPurgeToken('abc.def', USER)).toEqual({ ok: false, reason: 'missing-secret' });
  });

  it('يدعم PURGE_TOKEN_SECRET_PREVIOUS للتحقق فقط أثناء التدوير دون إصدار تواقيع جديدة به', async () => {
    const oldSecret = createHash('sha256').update('celasay/purge-token/old-v1').digest('base64url');
    const newSecret = createHash('sha256').update('celasay/purge-token/new-v2').digest('base64url');

    vi.stubEnv('PURGE_TOKEN_SECRET', oldSecret);
    const inFlightToken = await signPurgeToken(USER, PREVIEW);

    // بعد التدوير بدون المفتاح السابق يُرفض الرمز القديم
    vi.stubEnv('PURGE_TOKEN_SECRET', newSecret);
    vi.stubEnv('PURGE_TOKEN_SECRET_PREVIOUS', '');
    expect(await verifyPurgeToken(inFlightToken, USER)).toEqual({
      ok: false,
      reason: 'invalid-token',
    });

    // مع ضبط المفتاح السابق للتحقق المؤقت يُقبل الرمز الجاري، وتُوقَّع الرموز الجديدة بالمفتاح الجديد وحده
    vi.stubEnv('PURGE_TOKEN_SECRET_PREVIOUS', oldSecret);
    expect((await verifyPurgeToken(inFlightToken, USER)).ok).toBe(true);

    const freshToken = await signPurgeToken(USER, PREVIEW);
    vi.stubEnv('PURGE_TOKEN_SECRET_PREVIOUS', '');
    expect((await verifyPurgeToken(freshToken, USER)).ok).toBe(true);
    expect(await verifyPurgeToken(inFlightToken, USER)).toEqual({
      ok: false,
      reason: 'invalid-token',
    });
  });

  it('يرفض سرًا قصيرًا (أقل من 32 حرفًا) بدل قبوله', async () => {
    vi.stubEnv('PURGE_TOKEN_SECRET', 'short');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    await expect(signPurgeToken(USER, PREVIEW)).rejects.toThrow('purge-token-secret-missing');
  });

  it('كل إصدار يحمل jti مختلفًا ولو كانت المعاينة نفسها', async () => {
    const a = await signPurgeToken(USER, PREVIEW);
    const b = await signPurgeToken(USER, PREVIEW);
    expect(a).not.toBe(b);
  });
});
