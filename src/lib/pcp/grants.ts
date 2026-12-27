/**
 * منح PCP (روابط القدرة) — إصدار وتحقق وإلغاء، بلا أي اعتماد جديد.
 *
 * الرمز الخام (`cap`) يُولَّد مرة واحدة ويُعرض للمالك مرة واحدة: 16 بايت
 * عشوائيًا بصيغة base64url بلا حشو = 22 حرفًا (مواصفة PCP 0.5 ‏§4.1).
 * ما يُخزَّن في Redis القائم هو بصمة SHA-256 للرمز فقط؛ تسريب المخزن لا
 * يمنح الروابط. المخزن نفسه قائم أصلًا (Upstash لحدود المعدل) فالتكلفة
 * المضافة صفر، وغيابه يعني فشلًا مغلقًا معلنًا (503) لا مخزنًا صامتًا
 * داخل الذاكرة يضيع عند أول إعادة نشر.
 *
 * الصلاحية تشمل: انتهاء زمني إجباري (سقف 24 ساعة في المرحلة الأولى)،
 * قائمة وحدات مغلقة من الكتالوج، وربطًا بمالك المنح وحده — العمليات
 * تُنفَّذ دائمًا بهوية المالك المخزَّنة في المنح لا بهوية حامل الرابط.
 * الإلغاء حذفٌ للسجل (وإزالة من فهرس المستخدم): كل نداء لاحق يفشل فورًا.
 * عدّاد القراءات مفتاح مستقل قصير العمر لأغراض الرصد فقط، لا قرار أمني.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Redis } from '@upstash/redis';
import { getRedis } from '@/lib/redis';
import { grantableModuleIds, getPcpModule } from './catalog';

export const PCP_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
export const PCP_DEFAULT_TTL_MINUTES = 60;
export const PCP_MIN_TTL_MINUTES = 5;
export const PCP_MAX_TTL_MINUTES = 24 * 60;
export const PCP_MAX_GRANTS_PER_USER = 20;

const GRANT_KEY_PREFIX = 'celasay:pcp:grant:';
const USER_INDEX_PREFIX = 'celasay:pcp:useridx:';
const READS_KEY_SUFFIX = ':reads';

// A user index is a set with one key-level TTL. Adding a shorter-lived grant
// must not shorten the lifetime needed by an older, still-active grant. Keep
// the greatest TTL in one atomic Redis operation so concurrent mints cannot
// race between reading and extending the index expiry.
const ADD_TO_USER_INDEX_SCRIPT = `
local current_ttl = redis.call('TTL', KEYS[1])
redis.call('SADD', KEYS[1], ARGV[1])
local requested_ttl = tonumber(ARGV[2])
if current_ttl < 0 or current_ttl < requested_ttl then
  redis.call('EXPIRE', KEYS[1], requested_ttl)
end
return 1
`;

export interface PcpGrant {
  id: string;
  userId: string;
  label: string;
  modules: string[];
  createdAt: string;
  expiresAt: string;
}

/** واجهة المخزن القابلة للحقن — الإنتاج Redis، والاختبارات مخزن ذاكرة صريح. */
export interface PcpGrantStore {
  saveGrant(tokenHash: string, grant: PcpGrant, ttlSec: number): Promise<void>;
  loadGrant(tokenHash: string): Promise<PcpGrant | null>;
  deleteGrant(tokenHash: string): Promise<void>;
  addToUserIndex(userId: string, tokenHash: string, ttlSec: number): Promise<void>;
  removeFromUserIndex(userId: string, tokenHash: string): Promise<void>;
  listUserTokenHashes(userId: string): Promise<string[]>;
  /**
   * عدّاد قراءات المنح. يُعيد العدد بعد الزيادة، أو null عندما لا يعمل
   * العدّاد (لا يؤثر في قرار الوصول — هو رصد لا بوابة).
   */
  incrementReads(tokenHash: string, ttlSec: number): Promise<number | null>;
}

export function hashPcpToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function mintPcpToken(rand: (n: number) => Uint8Array = (n) => randomBytes(n)): string {
  return Buffer.from(rand(16)).toString('base64url');
}

/**
 * علم التفعيل: مطفأ افتراضيًا مثل `CELASAY_PLAN_CARD`. سطح رابطٍ قابل
 * للمشاركة لا يُفتح بتغيير كود — يفتحه المالك بمتغير بيئة واحد في لوحة
 * Vercel (فعل مالك وفق مادة الأسرار في الدستور)، وتُقرأ قيمته هنا فقط.
 */
export function isPcpEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.PCP_ENABLED || '').trim() === 'true';
}

export interface MintGrantInput {
  userId: string;
  label?: string;
  modules: string[];
  ttlMinutes?: number;
  now?: number;
}

export type MintGrantResult =
  | { ok: true; grant: PcpGrant; token: string; urlPath: string }
  | { ok: false; error: string; detailAr: string };

function sanitizeLabel(raw: string | undefined): string {
  const clean = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
  return clean || 'رابط وكيل PCP';
}

/**
 * التحقق من قائمة الوحدات المطلوبة قبل أي كتابة مخزن: معروفة، متاحة،
 * قابلة للمنح الآن. `core.read` تُضاف ضمنيًا ولا يمكن نزعها.
 */
export function normalizeGrantModules(
  requested: string[]
): { ok: true; modules: string[] } | { ok: false; error: string; detailAr: string } {
  const grantable = new Set(grantableModuleIds());
  const out = new Set<string>(['core.read']);
  for (const raw of requested) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    const mod = getPcpModule(id);
    if (!mod) {
      return { ok: false, error: 'pcp-module-unknown', detailAr: `وحدة غير معروفة في الكتالوج: ${id || '(فارغة)'}` };
    }
    if (!mod.available) {
      return {
        ok: false,
        error: 'pcp-module-unavailable',
        detailAr: `الوحدة «${id}» مسجّلة للمرحلة ${mod.phase} وغير متاحة بعد — لم تُمنح ولم تُعلن.`,
      };
    }
    if (!grantable.has(id)) {
      return { ok: false, error: 'pcp-module-not-grantable', detailAr: `الوحدة «${id}» غير قابلة للمنح الآن.` };
    }
    out.add(id);
  }
  return { ok: true, modules: [...out] };
}

export async function mintGrant(
  store: PcpGrantStore,
  input: MintGrantInput
): Promise<MintGrantResult> {
  const now = input.now ?? Date.now();
  const userId = (input.userId || '').trim();
  if (!userId) return { ok: false, error: 'pcp-owner-required', detailAr: 'المنح يحتاج مالكًا موثّقًا (جلسة المالك هي من تصدر الرابط).' };
  if (!Array.isArray(input.modules)) {
    return { ok: false, error: 'pcp-modules-invalid', detailAr: 'modules يجب أن تكون مصفوفة أسماء وحدات.' };
  }
  const normalized = normalizeGrantModules(input.modules);
  if (!normalized.ok) return normalized;

  const active = await listUserGrants(store, userId, now);
  if (active.length >= PCP_MAX_GRANTS_PER_USER) {
    return {
      ok: false,
      error: 'pcp-grant-limit',
      detailAr: `بلغت روابطك الفعالة الحدّ الأقصى (${PCP_MAX_GRANTS_PER_USER}) — ألغِ رابطًا قديمًا أولًا.`,
    };
  }

  const ttlMinutes = Math.min(
    PCP_MAX_TTL_MINUTES,
    Math.max(PCP_MIN_TTL_MINUTES, Math.floor(input.ttlMinutes ?? PCP_DEFAULT_TTL_MINUTES) || PCP_DEFAULT_TTL_MINUTES)
  );
  const ttlSec = ttlMinutes * 60;
  const token = mintPcpToken();
  const tokenHash = hashPcpToken(token);
  const grant: PcpGrant = {
    id: randomUUID(),
    userId,
    label: sanitizeLabel(input.label),
    modules: normalized.modules,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlSec * 1000).toISOString(),
  };
  await store.saveGrant(tokenHash, grant, ttlSec);
  await store.addToUserIndex(userId, tokenHash, ttlSec);
  return { ok: true, grant, token, urlPath: `/api/pcp/0.5/${token}` };
}

export type VerifyGrantResult =
  | { ok: true; grant: PcpGrant; tokenHash: string }
  | { ok: false; reason: 'malformed' | 'not-found' | 'expired' };

export async function verifyPcpGrant(
  store: PcpGrantStore,
  token: string,
  now: number = Date.now()
): Promise<VerifyGrantResult> {
  if (!PCP_TOKEN_RE.test(token)) return { ok: false, reason: 'malformed' };
  const tokenHash = hashPcpToken(token);
  const grant = await store.loadGrant(tokenHash);
  if (!grant) return { ok: false, reason: 'not-found' };
  if (Date.parse(grant.expiresAt) <= now) return { ok: false, reason: 'expired' };
  return { ok: true, grant, tokenHash };
}

/** منح المستخدم الفعالة الآن فقط (غير المنتهية)، بلا أي بصمة أو رمز خام. */
export async function listUserGrants(
  store: PcpGrantStore,
  userId: string,
  now: number = Date.now()
): Promise<PcpGrant[]> {
  const hashes = await store.listUserTokenHashes(userId);
  const grants: PcpGrant[] = [];
  for (const hash of hashes) {
    const grant = await store.loadGrant(hash);
    if (grant && grant.userId === userId && Date.parse(grant.expiresAt) > now) {
      grants.push(grant);
    }
  }
  grants.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return grants;
}

/**
 * إلغاء منحٍ يملكه المستخدم نفسه. يبحث داخل فهرس المستخدم فقط، فلا يملك
 * أي حامل رابطٍ إلغاء منح غيره حتى لو عرف معرّفه.
 */
export async function revokeUserGrant(
  store: PcpGrantStore,
  userId: string,
  grantId: string
): Promise<boolean> {
  const hashes = await store.listUserTokenHashes(userId);
  for (const hash of hashes) {
    const grant = await store.loadGrant(hash);
    if (grant && grant.id === grantId && grant.userId === userId) {
      await store.deleteGrant(hash);
      await store.removeFromUserIndex(userId, hash);
      return true;
    }
  }
  return false;
}

/** مخزن الإنتاج: Redis القائم نفسه (Upstash). null = غير مهيأ ⇒ فشل مغلق. */
export function getPcpGrantStore(): PcpGrantStore | null {
  const redis: Redis | null = getRedis();
  if (!redis) return null;
  return {
    async saveGrant(tokenHash, grant, ttlSec) {
      await redis.set(`${GRANT_KEY_PREFIX}${tokenHash}`, grant, { ex: ttlSec });
    },
    async loadGrant(tokenHash) {
      const value = await redis.get<PcpGrant>(`${GRANT_KEY_PREFIX}${tokenHash}`);
      return value ?? null;
    },
    async deleteGrant(tokenHash) {
      await redis.del(`${GRANT_KEY_PREFIX}${tokenHash}`, `${GRANT_KEY_PREFIX}${tokenHash}${READS_KEY_SUFFIX}`);
    },
    async addToUserIndex(userId, tokenHash, ttlSec) {
      const key = `${USER_INDEX_PREFIX}${userId}`;
      // Redis EVAL runs server-side Lua; this is not JavaScript eval.
      await redis.exec([
        'EVAL',
        ADD_TO_USER_INDEX_SCRIPT,
        '1',
        key,
        tokenHash,
        String(ttlSec),
      ]);
    },
    async removeFromUserIndex(userId, tokenHash) {
      await redis.srem(`${USER_INDEX_PREFIX}${userId}`, tokenHash);
    },
    async listUserTokenHashes(userId) {
      const members = await redis.smembers(`${USER_INDEX_PREFIX}${userId}`);
      return Array.isArray(members) ? members.map(String) : [];
    },
    async incrementReads(tokenHash, ttlSec) {
      try {
        const key = `${GRANT_KEY_PREFIX}${tokenHash}${READS_KEY_SUFFIX}`;
        const count = await redis.incr(key);
        if (count === 1) await redis.expire(key, ttlSec);
        return count;
      } catch {
        return null;
      }
    },
  };
}

/**
 * مخزن ذاكرة للاختبارات فقط — وجوده لا يعني أن الإنتاج يستخدمه (الإنتاج
 * يمر حصرًا عبر `getPcpGrantStore` ويفشل مغلقًا بغياب Redis).
 */
export function createMemoryPcpGrantStore(): PcpGrantStore & { dumpHashes(): string[] } {
  const grants = new Map<string, PcpGrant>();
  const index = new Map<string, Set<string>>();
  const reads = new Map<string, number>();
  return {
    async saveGrant(tokenHash, grant) {
      grants.set(tokenHash, grant);
    },
    async loadGrant(tokenHash) {
      return grants.get(tokenHash) ?? null;
    },
    async deleteGrant(tokenHash) {
      grants.delete(tokenHash);
      reads.delete(tokenHash);
    },
    async addToUserIndex(userId, tokenHash) {
      const set = index.get(userId) ?? new Set<string>();
      set.add(tokenHash);
      index.set(userId, set);
    },
    async removeFromUserIndex(userId, tokenHash) {
      index.get(userId)?.delete(tokenHash);
    },
    async listUserTokenHashes(userId) {
      return [...(index.get(userId) ?? [])];
    },
    async incrementReads(tokenHash) {
      const next = (reads.get(tokenHash) ?? 0) + 1;
      reads.set(tokenHash, next);
      return next;
    },
    dumpHashes() {
      return [...grants.keys(), ...reads.keys()];
    },
  };
}
