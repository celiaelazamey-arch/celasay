import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';

/**
 * موافقة النشر: **يصدرها الخادم**، وتُقيَّد بهوية موثّقة وبيئة والتزام محدّد،
 * وتُستهلك مرة واحدة، وتنتهي بمهلة قصيرة.
 *
 * لماذا لا يكفي `confirm: "…"`؟ لأنها قيمة ثابتة يستطيع أي مستدعٍ إرسالها،
 * فلا تثبت هويةً ولا تربط الموافقة بطلب بعينه. القياس أثبت ذلك عمليًا:
 * مستخدم مسجَّل عادي بتوكنه كان ينشر إلى الإنتاج بنفس النص.
 *
 * ثلاثة قرارات تصميمية:
 * 1. **رفض افتراضي**: غياب `DEPLOY_CONSENT_SECRET` يعني `deny`، لا موافقة.
 *    سرّ غائب لا يصبح «بلا تحقق».
 * 2. **الربط لا الاحتفاظ**: الرمز يحمل (المستخدم، البيئة، SHA) داخل الحمولة
 *    الموقّعة، فتُقارن عند الاستخدام. رمز صادر لمستخدم لا يصلح لغيره.
 * 3. **أحادي الاستخدام بالاستهلاك**: كل `jti` يُستهلك عند أول تحقق ناجح، فلا
 *    يصحّ إعادة إرسال نفس الرمز ولو داخل المهلة.
 */

export const DEPLOY_ENV = 'production';
/** مهلة قصيرة: الموافقة قرار لحظي لا صلاحية دائمة. */
export const CONSENT_TTL_MS = 120_000;

export interface ConsentPayload {
  /** من أصدر الرمز — المستخدم الموثّق. */
  sub: string;
  /** البيئة المقيَّد بها. */
  env: string;
  /** الالتزام المطلوب نشره بالضبط. */
  sha: string;
  /** انتهاء الصلاحية (ms). */
  exp: number;
  /** معرّف فريد: مفتاح الاستهلاك. */
  jti: string;
}

export type ConsentFailure =
  | 'no-secret'
  | 'malformed'
  | 'bad-signature'
  | 'expired'
  | 'wrong-user'
  | 'wrong-env'
  | 'wrong-sha'
  | 'already-used'
  | 'kill-switch';

const SHA_RE = /^[0-9a-f]{7,40}$/i;

/** سرّ التوقيع — غيابه = رفض، لا تجاوز. */
function secret(env: Record<string, string | undefined>): string | null {
  const s = (env.DEPLOY_CONSENT_SECRET || '').trim();
  return s.length >= 16 ? s : null;
}

/**
 * مفتاح الإيقاف: يمنع **التنفيذ** من جهة الخادم قبل أي فحص آخر.
 * مقصود أن يُقرأ داخل المكتبة لا في المسار: فلا يستطيع مسار جديد نسيانه.
 */
export function isDeployHalted(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env.VERCEL_DEPLOY_HALTED || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function sign(payload: ConsentPayload, key: string): string {
  return createHmac('sha256', key)
    .update(`${payload.sub}.${payload.env}.${payload.sha}.${payload.exp}.${payload.jti}`)
    .digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** سجل الاستهلاك: `jti` ⟵ انتهاء صلاحيته. يُنظَّف عند كل قراءة. */
const consumed = new Map<string, number>();

/** للاختبارات فقط — لا يصل إليه أي مسار HTTP. */
export function resetConsentStore(): void {
  consumed.clear();
}

function pruneConsumed(now: number): void {
  for (const [jti, exp] of consumed) {
    if (exp <= now) consumed.delete(jti);
  }
}

export interface IssueResult {
  ok: true;
  token: string;
  expiresAt: number;
  sha: string;
}
export interface IssueError {
  ok: false;
  reason: 'no-secret' | 'kill-switch' | 'invalid-sha';
}

/**
 * إصدار موافقة — يُستدعى **بعد** التحقق من هوية المسؤول في المسار.
 * اختيار الإصدار في دالة منفصلة يجعل الربط (من، وأي بيئة، وأي SHA) صريحًا.
 */
export function issueConsent(
  params: { sub: string; sha: string; now?: number },
  env: Record<string, string | undefined> = process.env
): IssueResult | IssueError {
  if (isDeployHalted(env)) return { ok: false, reason: 'kill-switch' };
  const key = secret(env);
  if (!key) return { ok: false, reason: 'no-secret' };
  if (!SHA_RE.test(params.sha)) return { ok: false, reason: 'invalid-sha' };

  const now = params.now ?? Date.now();
  const payload: ConsentPayload = {
    sub: params.sub,
    env: DEPLOY_ENV,
    sha: params.sha.toLowerCase(),
    exp: now + CONSENT_TTL_MS,
    jti: randomUUID(),
  };
  const token = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sign(payload, key)}`;
  return { ok: true, token, expiresAt: payload.exp, sha: payload.sha };
}

export type VerifyResult = { ok: true; payload: ConsentPayload } | { ok: false; reason: ConsentFailure };

/**
 * التحقق والاستهلاك في خطوة واحدة.
 *
 * الاستهلاك يحدث **بعد** نجاح كل الفحوص فقط، لا قبلها: رمز خاطئ المالك لا
 * يُحرق، فيمكن لصاحبه استخدامه. والحرق يقع قبل إتاحة التنفيذ، فلا نافذة
 * استعمال مزدوج بين الفحص والتنفيذ.
 */
export function verifyAndConsume(
  input: { token: string; sub: string; sha: string; now?: number },
  env: Record<string, string | undefined> = process.env
): VerifyResult {
  if (isDeployHalted(env)) return { ok: false, reason: 'kill-switch' };
  const key = secret(env);
  if (!key) return { ok: false, reason: 'no-secret' };

  const raw = (input.token || '').trim();
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return { ok: false, reason: 'malformed' };

  let payload: ConsentPayload;
  try {
    payload = JSON.parse(Buffer.from(raw.slice(0, dot), 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (
    !payload ||
    typeof payload.sub !== 'string' ||
    typeof payload.env !== 'string' ||
    typeof payload.sha !== 'string' ||
    typeof payload.exp !== 'number' ||
    typeof payload.jti !== 'string'
  ) {
    return { ok: false, reason: 'malformed' };
  }

  if (!safeEqual(sign(payload, key), raw.slice(dot + 1))) {
    return { ok: false, reason: 'bad-signature' };
  }

  const now = input.now ?? Date.now();
  if (payload.exp <= now) return { ok: false, reason: 'expired' };
  if (payload.sub !== input.sub) return { ok: false, reason: 'wrong-user' };
  if (payload.env !== DEPLOY_ENV) return { ok: false, reason: 'wrong-env' };
  if (payload.sha !== input.sha.toLowerCase()) return { ok: false, reason: 'wrong-sha' };

  pruneConsumed(now);
  if (consumed.has(payload.jti)) return { ok: false, reason: 'already-used' };
  consumed.set(payload.jti, payload.exp);

  return { ok: true, payload };
}
