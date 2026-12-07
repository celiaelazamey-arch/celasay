/**
 * piiGuard.ts — تنقية PII محلية قبل مغادرة الطلب إلى مزوّد LLM خارجي.
 *
 * المبدأ: ما لا يحتاجه النموذج لا يغادر الخادم. قبل أي استدعاء خارجي في
 * `/api/agent` تُستبدل القيم الحساسة برموز حيادية ([EMAIL_1]، [PHONE_1]…)،
 * وتُستعاد محلياً (rehydrate) في الرد النهائي قبل عرضه للمستخدم — خريطة
 * الاستبدال (vault) تبقى في نطاق الطلب ولا تُرسل للمزوّد أبداً.
 *
 * حتمي 100%: regex + Luhn + تحقق من تاريخ الهوية. بلا شبكة، بلا حزم خارجية،
 * ويكلف أقل من ملّي ثانية على المدخلات المحدودة بسقوف المسار — مناسب لقيد
 * $0 وحد Vercel (60s).
 *
 * حدود صادقة (precision-first): هذه طبقة تقليل تسريب عالية الدقة وليست كاشف
 * PII شاملاً. تغطي: الأسرار معروفة البادئات، البريد الإلكتروني، البطاقات
 * البنكية (مع فحص Luhn)، الرقم القومي المصري (14 رقماً بتاريخ ميلادي صالح)،
 * والهواتف المصرية والدولية (بأرقام غربية أو عربية مشرقية). ما لا يطابق
 * نمطاً يمرّ كما هو.
 */

import { toWesternDigits } from '@/lib/cells/arabicNormalizer';

export type PiiKind = 'secret' | 'email' | 'card' | 'nationalId' | 'phone';

const KIND_LABEL: Record<PiiKind, string> = {
  secret: 'SECRET',
  email: 'EMAIL',
  card: 'CARD',
  nationalId: 'NATIONAL_ID',
  phone: 'PHONE',
};

/**
 * خريطة الرمز ← القيمة الأصلية. تُنشأ وتموت داخل الطلب الواحد؛ إرسالها إلى
 * المزوّد يُبطل الغرض كله، لذا لا تغادر هذا الموديول إلا لاستعادة الرد.
 */
export interface PiiVault {
  /** token → original value (for rehydration). */
  byToken: Map<string, string>;
  /** original value → token (dedup: same value keeps one token). */
  byValue: Map<string, string>;
  /** unique values redacted per kind. */
  counts: Record<PiiKind, number>;
  total: number;
}

export function createPiiVault(): PiiVault {
  return {
    byToken: new Map(),
    byValue: new Map(),
    counts: { secret: 0, email: 0, card: 0, nationalId: 0, phone: 0 },
    total: 0,
  };
}

/** ملخص حيادي بلا قيم — آمن للعرض في سجل الواجهة. */
export function vaultSummary(vault: PiiVault): string {
  return (Object.keys(KIND_LABEL) as PiiKind[])
    .filter((k) => vault.counts[k] > 0)
    .map((k) => `${KIND_LABEL[k]}×${vault.counts[k]}`)
    .join(', ');
}

// --- الأنماط ---------------------------------------------------------------

// فئة الأرقام: غربية + عربية مشرقية (٠-٩) + ممتدة (۰-۹).
const D = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';

/**
 * أسرار معروفة البادئات (OpenAI/GitHub/GitLab/Slack/Google/AWS/JWT/Supabase…)
 * وبعدها Bearer tokens. الحد الأدنى للأطوال يمنع التهام كلمات عادية.
 */
const SECRET_RE = new RegExp(
  [
    '\\b(?:sk|pk|ghp|gho|ghu|ghs|ghr|glpat|shpat|xox[baprs]|AKIA|ASIA|AIza|ya29|sbp)[_-][A-Za-z0-9_-]{9,}',
    'github_pat_[A-Za-z0-9_]{20,}',
    'sb_secret_[A-Za-z0-9_-]{8,}',
    'eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{4,}',
    '\\bBearer\\s+[A-Za-z0-9._~+/=-]{16,}',
  ].join('|'),
  'g'
);

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

// مرشّح بطاقة: 13–19 رقماً بفواصل اختيارية — يبدأ وينتهي برقم (لا يبتلع
// المسافة التالية)، ولا يُخفى إلا بعد فحص Luhn.
const CARD_CANDIDATE_RE = new RegExp(
  `(?<![${D}])[${D}](?:[ \\-]?[${D}]){12,18}(?![${D}])`,
  'g'
);

// مرشّح رقم قومي مصري: يبدأ بـ 2/3 (قرن الميلاد) + 13 رقماً — يُتحقق من التاريخ.
const NATIONAL_ID_CANDIDATE_RE = new RegExp(`(?<![${D}])[23\\u0662\\u0663][${D}]{13}(?![${D}])`, 'g');

// مرشّح هاتف: رقم (بـ + اختيارية) مع فواصل — لا يُخفى إلا بعد تحقق الشكل.
const PHONE_CANDIDATE_RE = new RegExp(
  `(?<![${D}A-Za-z])\\+?[${D}][${D} .\\-()]{7,18}[${D}](?![${D}A-Za-z])`,
  'g'
);

// --- أدوات تحقق ------------------------------------------------------------

function digitsOnly(s: string): string {
  return toWesternDigits(s).replace(/\D/g, '');
}

/** فحص Luhn — يمنع إخفاء أي سلسلة أرقام عشوائية على أنها بطاقة. */
export function luhnValid(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let doubleIt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (doubleIt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doubleIt = !doubleIt;
  }
  return sum % 10 === 0;
}

/** رقم قومي مصري صالح الشكل: القرن 2/3 + شهر 01–12 + يوم 01–31. */
export function isValidEgyptianNationalId(candidate: string): boolean {
  const d = digitsOnly(candidate);
  if (d.length !== 14) return false;
  if (d[0] !== '2' && d[0] !== '3') return false;
  const month = Number(d.slice(3, 5));
  const day = Number(d.slice(5, 7));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/**
 * تحقق شكل الهاتف (بعد تحويل الأرقام): محمول مصري (01[0125]… بصيغ محلية
 * أو دولية) أو رقم دولي صريح بـ + وطول 10–15 رقماً. غير ذلك يُرفض — فلا
 * تُخفى السنوات والمنافذ والإصدارات والأرقام العادية.
 */
export function isPhoneLike(candidate: string): boolean {
  const d = digitsOnly(candidate);
  if (d.length < 9 || d.length > 15) return false;
  if (candidate.trim().startsWith('+')) return d.length >= 10 && d.length <= 15;
  if (d.startsWith('0020') && d.length === 14) return d[4] === '1' && '0125'.includes(d[5]);
  if (d.startsWith('20') && d.length === 12) return d[2] === '1' && '0125'.includes(d[3]);
  if (d.startsWith('0') && d.length === 11) return d[1] === '1' && '0125'.includes(d[2]);
  if (d.startsWith('1') && d.length === 10) return '0125'.includes(d[1]);
  return false;
}

// --- الإخفاء والاستعادة ------------------------------------------------------

function tokenFor(kind: PiiKind, value: string, vault: PiiVault): string {
  const existing = vault.byValue.get(value);
  if (existing) return existing;
  vault.counts[kind] += 1;
  vault.total += 1;
  const token = `[${KIND_LABEL[kind]}_${vault.counts[kind]}]`;
  vault.byValue.set(value, token);
  vault.byToken.set(token, value);
  return token;
}

/**
 * يخفي PII من نص واحد ضمن vault مشترك للطلب — القيمة نفسها تحصل على الرمز
 * نفسه في كل المواضع (prompt/history/files) فيبقى السياق متماسكاً للنموذج.
 * الترتيب مهم: الأسرار أولاً، ثم البريد (حتى لا تأكل أنماط الأرقام عناوين
 * تحوي أرقاماً)، ثم الهاتف فالرقم القومي فالبطاقة — لأن بعض الأرقام تمرّ
 * بأكثر من شكل (رقم دولي 0020… قد يجتاز Luhn؛ رقم قومي قد يطابق 14 رقماً)،
 * فيحسم المرشَّحُ الأدقُّ سياقياً أولاً.
 */
export function redactPii(input: string, vault: PiiVault): string {
  if (!input) return input;
  return input
    .replace(SECRET_RE, (m) => tokenFor('secret', m, vault))
    .replace(EMAIL_RE, (m) => tokenFor('email', m, vault))
    .replace(PHONE_CANDIDATE_RE, (m) => (isPhoneLike(m) ? tokenFor('phone', m, vault) : m))
    .replace(NATIONAL_ID_CANDIDATE_RE, (m) =>
      isValidEgyptianNationalId(m) ? tokenFor('nationalId', m, vault) : m
    )
    .replace(CARD_CANDIDATE_RE, (m) => (luhnValid(digitsOnly(m)) ? tokenFor('card', m, vault) : m));
}

/**
 * يستعيد الرموز بقيمها الأصلية في رد النموذج قبل عرضه للمستخدم. متسامح مع
 * مسافات داخل القوسين ([ EMAIL_1 ]) التي قد يضيفها النموذج؛ الرموز غير
 * المعروفة تُترك كما هي بصدق.
 */
export function rehydratePii(text: string, vault: PiiVault): string {
  if (!text || vault.total === 0 || !text.includes('[')) return text;
  let out = text;
  for (const [token, original] of vault.byToken) {
    if (!out.includes('[')) break;
    const name = token.slice(1, -1);
    out = out.replace(new RegExp(`\\[\\s*${name}\\s*\\]`, 'g'), () => original);
  }
  return out;
}

// أطول رمز ممكن: [NATIONAL_ID_ + عدّاد + ] — 17 حرفاً + هامش أمان.
const MAX_TOKEN_LEN = 32;

/**
 * مستعيد آمن للبث: قد ينقسم الرمز على حدود المقاطع («[PHO» ثم «NE_1]»)،
 * لذا يحجز آخر جزء محتمل أن يكون بداية رمز ولا يبثه حتى يكتمل أو يثبت أنه
 * نص عادي. استدعِ flush() قبل إغلاق البث.
 */
export function createStreamRehydrator(vault: PiiVault): {
  push: (chunk: string) => string;
  flush: () => string;
} {
  let pending = '';
  return {
    push(chunk: string): string {
      pending += chunk;
      if (vault.total === 0) {
        const out = pending;
        pending = '';
        return out;
      }
      const cut = pending.lastIndexOf('[');
      const closed = pending.lastIndexOf(']');
      // آمن بالكامل: لا '[' أصلاً، أو آخر '[' سبق إغلاقه بـ ']' (اكتمل الرمز).
      let safe: string;
      if (cut === -1 || closed > cut) {
        safe = pending;
        pending = '';
      } else {
        safe = pending.slice(0, cut);
        pending = pending.slice(cut);
      }
      if (pending.length > MAX_TOKEN_LEN) {
        // أطول من أي رمز ممكن — لم يعد مرشحاً، أخرج فائضه بأمان.
        const overflow = pending.length - MAX_TOKEN_LEN;
        safe += pending.slice(0, overflow);
        pending = pending.slice(overflow);
      }
      return rehydratePii(safe, vault);
    },
    flush(): string {
      const out = rehydratePii(pending, vault);
      pending = '';
      return out;
    },
  };
}
