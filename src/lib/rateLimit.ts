import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

/**
 * Rate limiting + client/IP classification.
 *
 * Two tiers:
 * - `rateLimit` (sync): per-instance fixed-window guard, always available.
 * - `enforceRateLimit` (async): distributed sliding-window quota backed by
 *   Upstash Redis when `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`
 *   are configured; otherwise (or on Redis timeout/error) falls back to the
 *   per-instance guard and reports which backend actually enforced the limit.
 *
 * Authenticated routes should key on the verified `user.id` (never solely on
 * `x-forwarded-for`, which clients can spoof outside Vercel).
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
  backend?: 'upstash' | 'memory' | 'memory-fallback';
}

export interface UpstashCredentials {
  url: string;
  token: string;
}

/**
 * Resolves Upstash REST credentials. Supports BOTH manual `UPSTASH_REDIS_REST_*`
 * (preferred) and `KV_REST_API_*` auto-injected by Vercel Marketplace / Vercel KV.
 */
export function resolveUpstashCredentials(
  env: Record<string, string | undefined> = process.env
): UpstashCredentials | null {
  const url = (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || '').trim();
  const token = (env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

/**
 * `@upstash/redis` speaks HTTP REST only. A `rediss://` / `redis://` TLS connection
 * string from the Upstash console will fail on every call; plain HTTP is allowed
 * only for local dev (`serverless-redis-http` / Docker).
 */
export function isValidUpstashRestUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') {
      return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
    }
    return false;
  } catch {
    return false;
  }
}

export function isDistributedRateLimitConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const creds = resolveUpstashCredentials(env);
  return Boolean(creds && isValidUpstashRestUrl(creds.url));
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();

  // Opportunistic cleanup so the map cannot grow without bound.
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
    // If every bucket is still active under a flood, drop oldest insertions.
    if (buckets.size > MAX_BUCKETS * 2) {
      const excess = buckets.size - MAX_BUCKETS;
      let i = 0;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        if (++i >= excess) break;
      }
    }
  }

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSec: 0, backend: 'memory' };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      backend: 'memory',
    };
  }
  return { ok: true, remaining: limit - bucket.count, retryAfterSec: 0, backend: 'memory' };
}

let cachedCreds: UpstashCredentials | null = null;
let cachedRedis: Redis | null = null;
let limiterCache = new Map<string, Ratelimit>();
let warnedInvalidUrl = false;
const UPSTASH_TIMEOUT_MS = 2500;

function getUpstashLimiter(
  creds: UpstashCredentials,
  limit: number,
  windowMs: number
): Ratelimit | null {
  if (!isValidUpstashRestUrl(creds.url)) {
    if (!warnedInvalidUrl) {
      warnedInvalidUrl = true;
      console.warn(
        '[rateLimit] Invalid Upstash REST URL scheme. Copy the REST API https:// URL from Upstash Console (not rediss://). Falling back to per-instance memory.'
      );
    }
    return null;
  }

  // Rebuild client + limiters whenever credentials rotate (dev reload, tests, key rotation).
  if (
    !cachedRedis ||
    !cachedCreds ||
    cachedCreds.url !== creds.url ||
    cachedCreds.token !== creds.token
  ) {
    cachedCreds = creds;
    cachedRedis = new Redis({
      url: creds.url,
      token: creds.token,
      // Keep retries inside our 2.5s upstream budget rather than retrying after fallback.
      retry: { retries: 2, backoff: (n) => Math.min(200, 50 * 2 ** n) },
    });
    limiterCache = new Map();
  }

  const cacheKey = `${limit}:${windowMs}`;
  let limiter = limiterCache.get(cacheKey);
  if (!limiter) {
    limiter = new Ratelimit({
      redis: cachedRedis,
      limiter: Ratelimit.slidingWindow(limit, `${Math.max(1, Math.ceil(windowMs / 1000))} s`),
      prefix: `celasay:rl:${limit}:${windowMs}`,
      analytics: false,
      // Disable the SDK's built-in 5s fail-open timer: our outer race owns the
      // timeout and falls back to the ENFORCING local guard instead of allowing traffic.
      timeout: 0,
    });
    limiterCache.set(cacheKey, limiter);
  }
  return limiter;
}

/** Distributed-first rate limit check with a bounded upstream timeout. */
export async function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const creds = resolveUpstashCredentials();
  if (!creds) return rateLimit(key, limit, windowMs);

  const limiter = getUpstashLimiter(creds, limit, windowMs);
  if (!limiter) {
    return { ...rateLimit(key, limit, windowMs), backend: 'memory-fallback' };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      limiter.limit(key),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('upstash-timeout')), UPSTASH_TIMEOUT_MS);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    const retryAfterSec = result.success
      ? 0
      : Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
    return {
      ok: result.success,
      remaining: result.remaining,
      retryAfterSec,
      backend: 'upstash',
    };
  } catch {
    // Availability fallback: still enforce the local guard rather than letting
    // a Redis outage either block all users or remove all limits.
    const local = rateLimit(key, limit, windowMs);
    return { ...local, backend: 'memory-fallback' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Best-effort client IP on Vercel (platform sets x-forwarded-for). */
export function clientKey(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0].trim();
    if (first) return first.slice(0, 64);
  }
  return (req.headers.get('x-real-ip') || 'unknown').slice(0, 64);
}

// ---------------------------------------------------------------------------
// IP classification (SSRF defense)
// ---------------------------------------------------------------------------

function parseIpv4(h: string): number | null {
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

const BLOCKED_IPV4_CIDRS: [number, number][] = [
  [0x00000000, 8], // 0.0.0.0/8 "this network"
  [0x0a000000, 8], // 10.0.0.0/8 private
  [0x64400000, 10], // 100.64.0.0/10 CGNAT
  [0x7f000000, 8], // 127.0.0.0/8 loopback
  [0xa9fe0000, 16], // 169.254.0.0/16 link-local / cloud metadata
  [0xac100000, 12], // 172.16.0.0/12 private
  [0xc0000000, 24], // 192.0.0.0/24 IETF protocol assignments
  [0xc0000200, 24], // 192.0.2.0/24 TEST-NET-1
  [0xc0586300, 24], // 192.88.99.0/24 6to4 relay anycast (deprecated)
  [0xc0a80000, 16], // 192.168.0.0/16 private
  [0xc6120000, 15], // 198.18.0.0/15 benchmarking
  [0xc6336400, 24], // 198.51.100.0/24 TEST-NET-2
  [0xcb007100, 24], // 203.0.113.0/24 TEST-NET-3
  [0xe0000000, 4], // 224.0.0.0/4 multicast
  [0xf0000000, 4], // 240.0.0.0/4 reserved + 255.255.255.255
];

export function isPrivateIpv4(h: string): boolean {
  const ip = parseIpv4(h);
  if (ip === null) return false;
  for (const [base, prefix] of BLOCKED_IPV4_CIDRS) {
    // Avoid JS 32-bit shift wraparound when prefix is 32.
    const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
    if (((ip & mask) >>> 0) === ((base & mask) >>> 0)) return true;
  }
  return false;
}

/** Expands an IPv6 literal (without zone id) into a 128-bit BigInt, or null. */
function parseIpv6(raw: string): bigint | null {
  const h = raw.toLowerCase();
  if (h.includes('%')) return null;
  const dc = h.indexOf('::');
  if (dc !== h.lastIndexOf('::')) return null; // more than one '::'

  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    // Embedded IPv4 tail, e.g. ::ffff:127.0.0.1
    if (tokens[tokens.length - 1].includes('.')) {
      const v4 = parseIpv4(tokens[tokens.length - 1]);
      if (v4 === null) return null;
      tokens.pop();
      const groups: number[] = [];
      for (const tok of tokens) {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        groups.push(parseInt(tok, 16));
      }
      groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      return groups;
    }
    const groups: number[] = [];
    for (const tok of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
      groups.push(parseInt(tok, 16));
    }
    return groups;
  };

  let groups: number[];
  if (dc >= 0) {
    const left = parsePart(h.slice(0, dc));
    const right = parsePart(h.slice(dc + 2));
    if (!left || !right || left.length + right.length >= 8) return null;
    groups = [...left, ...new Array(8 - left.length - right.length).fill(0), ...right];
  } else {
    const full = parsePart(h);
    if (!full || full.length !== 8) return null;
    groups = full;
  }

  let value = 0n;
  for (const g of groups) value = (value << 16n) | BigInt(g);
  return value;
}

const V6_32 = 0xffffffffn;

/** True for non-public IPv4/IPv6 addresses returned by DNS or given literally. */
export function isPrivateOrLocalIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '');
  if (ip.includes(':')) {
    const v6 = parseIpv6(ip);
    if (v6 === null) return true; // unparseable → unsafe
    // IPv4-compatible (a.b.c.d) and IPv4-mapped (::ffff:a.b.c.d)
    if (v6 <= V6_32) return isPrivateIpv4(`${Number((v6 >> 24n) & 255n)}.${Number((v6 >> 16n) & 255n)}.${Number((v6 >> 8n) & 255n)}.${Number(v6 & 255n)}`);
    if ((v6 >> 32n) === 0xffffn) {
      const v4 = Number(v6 & V6_32) >>> 0;
      return isPrivateIpv4(`${(v4 >>> 24) & 255}.${(v4 >>> 16) & 255}.${(v4 >>> 8) & 255}.${v4 & 255}`);
    }
    const inRange = (base: bigint, prefix: bigint) =>
      v6 >> (128n - prefix) === base >> (128n - prefix);
    return (
      inRange(0xfc00n << 112n, 7n) || // fc00::/7 unique-local
      inRange(0xfe80n << 112n, 10n) || // fe80::/10 link-local
      inRange(0xff00n << 112n, 8n) || // ff00::/8 multicast
      inRange(0x20010db8n << 96n, 32n) || // 2001:db8::/32 documentation
      inRange(0x0064ff9bn << 96n, 32n) // 64:ff9b::/96 NAT64 prefix (conservatively blocked)
    );
  }
  // Non-IPv4 dotted/integer/hex forms (e.g. 2130706433, 0x7f000001) are never allowed.
  if (/^\d+$/.test(ip) || /^0x/i.test(ip)) return true;
  return isPrivateIpv4(ip);
}

/** True for hosts/URLs that must never be fetched server-side (SSRF guard). */
export function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.lan') ||
    h.endsWith('.home.arpa') ||
    h === 'metadata.google.internal' ||
    h.includes(':') // IPv6 literal in URL — resolved addresses are checked separately
  ) {
    return true;
  }
  if (/^\d+$/.test(h) || /^0x/i.test(h)) return true; // integer/hex IPv4 obfuscation
  if (/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(h)) {
    // Malformed octets (>255) are rejected as unsafe too.
    if (parseIpv4(h) === null) return true;
    return isPrivateIpv4(h);
  }
  // Single-label hostnames (intranet) are not public endpoints.
  if (!h.includes('.')) return true;
  return false;
}
