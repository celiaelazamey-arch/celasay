import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  getRedis,
  isValidUpstashRestUrl,
  resolveUpstashCredentials,
} from '@/lib/redis';

/**
 * موافقة النشر: **يصدرها الخادم**، وتُقيَّد بهوية موثّقة وبيئة والتزام محدّد،
 * وتُستهلك مرة واحدة **عبر مخزن مشترك**، وتنتهي بمهلة قصيرة.
 *
 * لماذا لا يكفي `confirm: "…"`؟ لأنها قيمة ثابتة يستطيع أي مستدعٍ إرسالها،
 * فلا تثبت هويةً ولا تربط الموافقة بطلب بعينه.
 *
 * ولماذا لا تكفي خريطة في ذاكرة النسخة؟ لأنها تجعل الرمز أحادي الاستخدام
 * **داخل نسخة واحدة** فقط. القياس على هذا المستودع: الحدّ المعدّل نفسه يعمل
 * عبر Upstash Redis، أي أن تعدد النسخ ليس افتراضًا. طلبان متوازيان لرمز
 * واحد قد يصلان نسختين، فتوافق كلٌّ منهما على نشره — أي نشران بنواة واحدة.
 *
 * القرارات التصميمية الآن:
 * 1. **الاستهلاك ذري عبر المخزن المشترك**: `SET key NX PX ttl` — عملية واحدة
 *    يضمن Redis ذريتها، فيفوز طلب واحد بالضبط ويخسر الآخر بـ`already-used`.
 *    ولا يوجد فحص-ثم-كتابة يمكن أن يتسلل بينهما طلبان.
 * 2. **الرفض الافتراضي في غياب المخزن**: `DEPLOY_CONSENT_STORE=shared` بلا
 *    اعتماديات صالحة = **منع** (`no-shared-store`)، لا رجوع صامت إلى الذاكرة.
 *    والاستهلاك لا يبدأ قبل التحقق كله، والنشر لا يبدأ قبل الاستهلاك.
 * 3. **قوة السرّ ليست طوله**: 16 حرفًا من `abcdefghijklmnop` إنتروبياه 64 بت
 *    فحسب. فالقياس هنا **إنتروبيا شانون** (≥128 بت) + حدّ أحرف مميّزة + رفض
 *    العناصر البديلة الشائعة. والسرّ لا يُسجَّل ولا يُعاد في أي استجابة.
 * 4. **الربط لا الاحتفاظ**: (المستخدم، البيئة، الالتزام) داخل الحمولة الموقّعة.
 * 5. **المفتاح الوحيد للاستهلاك هو `jti`** المُوقَّع، فلا يستطيع مستدعٍ اختيار
 *    مفتاح يتصادم أو يستهلك رمز غيره.
 */

export const DEPLOY_ENV = 'production';
/** مهلة قصيرة: الموافقة قرار لحظي لا صلاحية دائمة. */
export const CONSENT_TTL_MS = 120_000;

/** أرضية قوة السرّ: 128 بت إنتروبيا. الطول وحده ليس دليل قوة. */
export const MIN_SECRET_BITS = 128;
export const MIN_SECRET_LENGTH = 16;
export const MIN_SECRET_DISTINCT_CHARS = 8;

/** بادئة مفاتيح المخزن المشترك — تسمية صريحة كي يُقرأ ما في Redis بلا تخمين. */
export const CONSUMED_KEY_PREFIX = 'celasay:deploy-consent:consumed:';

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
  | 'weak-secret'
  | 'no-shared-store'
  | 'store-error'
  | 'malformed'
  | 'bad-signature'
  | 'expired'
  | 'wrong-user'
  | 'wrong-env'
  | 'wrong-sha'
  | 'already-used'
  | 'kill-switch';

const SHA_RE = /^[0-9a-f]{7,40}$/i;

/** عناصر بديلة تُنسخ من أمثلة الوثائق — تُرفض ولو طالت. */
const PLACEHOLDER_HINTS = [
  'changeme',
  'change-me',
  'changeit',
  'placeholder',
  'yoursecret',
  'your-secret',
  'example',
  'sample',
  'dummy',
  'password',
  'secret123',
  'consent123',
  'deploysecret',
  'deploy-consent',
  'testsecret',
  'test-secret',
  'replaceme',
  'replace-me',
  'xxxxxxxx',
];

/** إنتروبيا شانون لكل حرف (بت). المقياس هو ما يميّز السرّ العشوائي عن المكرر. */
function shannonBitsPerChar(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

export type SecretVerdict =
  | { ok: true; bits: number }
  | { ok: false; reason: 'no-secret' | 'weak-secret' };

/**
 * يقيس قوة سرّ HMAC. **لا يعيد السرّ ولا جزءًا منه**؛ يعيد الحكم والإنتروبيا.
 * الطول ≥ 16 شرط لزوم لا كفاية: `abcdefghijklmnop` يجتازه وإنتروبياه 64 بت.
 */
export function assessConsentSecret(raw: string | undefined): SecretVerdict {
  const s = (raw ?? '').trim();
  if (!s) return { ok: false, reason: 'no-secret' };

  const compact = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const hint of PLACEHOLDER_HINTS) {
    if (compact.includes(hint.replace(/[^a-z0-9]/g, ''))) {
      return { ok: false, reason: 'weak-secret' };
    }
  }

  if (s.length < MIN_SECRET_LENGTH) return { ok: false, reason: 'weak-secret' };
  if (new Set(s).size < MIN_SECRET_DISTINCT_CHARS) return { ok: false, reason: 'weak-secret' };

  const bits = shannonBitsPerChar(s) * s.length;
  if (bits < MIN_SECRET_BITS) return { ok: false, reason: 'weak-secret' };
  return { ok: true, bits };
}

/**
 * مفتاح الإيقاف: يمنع **الإصدار والتنفيذ** من جهة الخادم قبل أي فحص آخر.
 * مقصود أن يُقرأ داخل المكتبة لا في المسار: فلا يستطيع مسار جديد نسيانه.
 */
export function isDeployHalted(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env.VERCEL_DEPLOY_HALTED || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

// ---------------------------------------------------------------------------
// المخزن المشترك
// ---------------------------------------------------------------------------

/**
 * `shared`   — Upstash Redis مهيّأ: استهلاك ذري عبر النسخ.
 * `memory`   — بلا اعتماديات: ذاكرة النسخة (تطوير/اختبار محلي فقط).
 * `off`      — مُعطَّل صراحةً بـ`DEPLOY_CONSENT_STORE=off` = **منع**.
 * `misconfigured` — طُلب المشترك أو حُدِّدت اعتماديات غير صالحة = **منع**.
 */
export type ConsentStoreMode = 'shared' | 'memory' | 'off' | 'misconfigured';

export function resolveConsentStoreMode(
  env: Record<string, string | undefined> = process.env
): ConsentStoreMode {
  const raw = (env.DEPLOY_CONSENT_STORE || '').trim().toLowerCase();
  if (raw === 'off' || raw === 'none' || raw === 'disabled') return 'off';

  const creds = resolveUpstashCredentials(env);
  if (!creds) {
    // طلب مخزنًا مشتركًا بلا اعتماديات: لا نُسقط الطلب إلى الذاكرة بصمت،
    // لأن ذلك يعيد الفجوة نفسها ويُظهر نجاحًا غير حقيقي.
    if (raw === 'shared' || raw === 'redis' || raw === 'upstash') return 'misconfigured';
    return 'memory';
  }
  if (!isValidUpstashRestUrl(creds.url)) return 'misconfigured';
  return 'shared';
}

/** سجل الذاكرة — للمسار غير المشترك فقط، ولا يُستخدم عندما يكون المخزن مشتركًا. */
const memoryConsumed = new Map<string, number>();
const MEMORY_MAX = 10_000;

/** للاختبارات فقط — لا يصل إليه أي مسار HTTP. */
export function resetConsentStore(): void {
  memoryConsumed.clear();
}

function consumeInMemory(jti: string, exp: number, now: number): boolean {
  for (const [k, e] of memoryConsumed) {
    if (e <= now) memoryConsumed.delete(k);
  }
  if (memoryConsumed.has(jti)) return false;
  // سقف صريح: عند الامتلاء نرفض ولا نطرد سجلًا حيًّا، لأن الطرد يسمح بإعادة الاستخدام.
  if (memoryConsumed.size >= MEMORY_MAX) return false;
  memoryConsumed.set(jti, exp);
  return true;
}

/**
 * الاستهلاك الذري في المخزن المشترك: `SET <jti> NX PX <ttl>`.
 *
 * - `true`  ⟵ أخذنا المفتاح الآن (أول استهلاك)، والمهلة تساوي عمر الرمز نفسه
 *   فلا يبقى سجل بعد انتهاء صلاحيته.
 * - `false` ⟵ المفتاح موجود: استُهلك سابقًا في نسخة أخرى.
 * - `null`  ⟵ لا عميل Redis (يُعامَل `no-shared-store` عند المستدعي).
 *
 * ولا يوجد «اقرأ ثم اكتب» هنا: العملية واحدة، وهي ذرية في Redis.
 */
export async function consumeInSharedStore(
  jti: string,
  ttlMs: number,
  env: Record<string, string | undefined> = process.env
): Promise<boolean | null> {
  // العميل يُبنى من نفس البيئة التي حُسم بها الوضع، فلا يحدث أن يُحسم «مشترك»
  // من بيئة ثم يُستهلك من عميل بيئة أخرى.
  const redis = getRedis(env);
  if (!redis) return null;
  const res = await redis.set(
    `${CONSUMED_KEY_PREFIX}${DEPLOY_ENV}:${jti}`,
    String(Date.now()),
    { nx: true, px: Math.max(1000, Math.ceil(ttlMs)) }
  );
  return res === 'OK';
}

// ---------------------------------------------------------------------------
// الإصدار
// ---------------------------------------------------------------------------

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

export interface IssueResult {
  ok: true;
  token: string;
  expiresAt: number;
  sha: string;
  /** أي مخزن سيحكم الاستهلاك — يُعاد للمشغّل كي لا يكون غير مرئي. */
  store: 'shared' | 'memory';
  /** إنتروبيا المفتاح بالبت: رقم لا سرّ. */
  secretBits: number;
}
export interface IssueError {
  ok: false;
  reason: 'no-secret' | 'weak-secret' | 'no-shared-store' | 'kill-switch' | 'invalid-sha';
}

/**
 * إصدار موافقة — يُستدعى **بعد** التحقق من هوية المسؤول في المسار.
 * لا يُصدر رمزًا إن لم يكن هناك مخزن يضمن استهلاكه مرة واحدة: الرمز الذي لا
 * يمكن ضبط استهلاكه لا يُسلَّم أصلًا.
 */
export function issueConsent(
  params: { sub: string; sha: string; now?: number },
  env: Record<string, string | undefined> = process.env
): IssueResult | IssueError {
  if (isDeployHalted(env)) return { ok: false, reason: 'kill-switch' };

  const secretVerdict = assessConsentSecret(env.DEPLOY_CONSENT_SECRET);
  if (!secretVerdict.ok) return { ok: false, reason: secretVerdict.reason };

  const mode = resolveConsentStoreMode(env);
  if (mode === 'off' || mode === 'misconfigured') return { ok: false, reason: 'no-shared-store' };

  if (!SHA_RE.test(params.sha)) return { ok: false, reason: 'invalid-sha' };

  const now = params.now ?? Date.now();
  const payload: ConsentPayload = {
    sub: params.sub,
    env: DEPLOY_ENV,
    sha: params.sha.toLowerCase(),
    exp: now + CONSENT_TTL_MS,
    jti: randomUUID(),
  };
  const token = `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sign(
    payload,
    (env.DEPLOY_CONSENT_SECRET ?? '').trim()
  )}`;
  return {
    ok: true,
    token,
    expiresAt: payload.exp,
    sha: payload.sha,
    store: mode,
    secretBits: Math.round(secretVerdict.bits),
  };
}

// ---------------------------------------------------------------------------
// التحقق والاستهلاك
// ---------------------------------------------------------------------------

export type VerifyResult =
  | { ok: true; payload: ConsentPayload; store: 'shared' | 'memory' }
  | { ok: false; reason: ConsentFailure };

/**
 * التحقق والاستهلاك في خطوة واحدة، **بالترتيب**:
 * إيقاف ← سرّ قوي ← توقيع ← مهلة ← ربط (مستخدم/بيئة/التزام) ← استهلاك ذري.
 *
 * الاستهلاك آخر خطوة وقبل التنفيذ: رمز خاطئ المالك **لا** يُحرق، فيبقى صالحًا
 * لصاحبه. والحرق يقع قبل إتاحة النشر، فلا نافذة استعمال مزدوج بين فحص وتنفيذ —
 * ولا بين نسختين، لأن الفحص والحرق عملية واحدة في Redis.
 */
export async function verifyAndConsume(
  input: { token: string; sub: string; sha: string; now?: number },
  env: Record<string, string | undefined> = process.env
): Promise<VerifyResult> {
  if (isDeployHalted(env)) return { ok: false, reason: 'kill-switch' };

  const secretVerdict = assessConsentSecret(env.DEPLOY_CONSENT_SECRET);
  if (!secretVerdict.ok) return { ok: false, reason: secretVerdict.reason };
  const key = (env.DEPLOY_CONSENT_SECRET ?? '').trim();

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
    typeof payload.jti !== 'string' ||
    !payload.jti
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

  const mode = resolveConsentStoreMode(env);
  if (mode === 'off' || mode === 'misconfigured') {
    return { ok: false, reason: 'no-shared-store' };
  }

  if (mode === 'shared') {
    let consumed: boolean | null;
    try {
      consumed = await consumeInSharedStore(payload.jti, payload.exp - now + 1000, env);
    } catch {
      // عطل المخزن لا يُقرأ موافقةً، ولا يُجعل الرمز قابلاً لإعادة المحاولة
      // بحرقٍ لم يحدث: نرفض بحالة مستقلة، والسجل يقول `store-error`.
      return { ok: false, reason: 'store-error' };
    }
    if (consumed === null) return { ok: false, reason: 'no-shared-store' };
    if (!consumed) return { ok: false, reason: 'already-used' };
    return { ok: true, payload, store: 'shared' };
  }

  if (!consumeInMemory(payload.jti, payload.exp, now)) {
    return { ok: false, reason: 'already-used' };
  }
  return { ok: true, payload, store: 'memory' };
}
