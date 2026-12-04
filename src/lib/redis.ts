import { Redis } from '@upstash/redis';

/**
 * Shared server-side Upstash Redis client (`@upstash/redis`).
 * Server-only: never import from Client Components (holds the secret REST token).
 *
 * Follows the official `upstash-redis-js` skill:
 * - HTTP REST client for serverless/edge: no TCP pooling, `cache: 'no-store'`,
 *   auto-pipelining and native JS auto-(de)serialization enabled by default.
 * - Same env contract as `Redis.fromEnv()`: `UPSTASH_REDIS_REST_URL` / `TOKEN`
 *   first, then `KV_REST_API_URL` / `TOKEN` (Vercel Marketplace / Vercel KV).
 * - Lazy singleton: importing this module during `next build` without env vars
 *   never throws — `getRedis()` returns `null` until configured.
 *
 * Celasay hardening on top:
 * - Rejects `rediss://` / `redis://` TLS strings and non-localhost plain HTTP.
 * - Rebuilds the singleton automatically when credentials rotate.
 * - Bounded retries (2, <=200ms backoff) + per-attempt `AbortSignal.timeout`
 *   so even direct Redis commands outside rate limiting cannot hang forever.
 *
 * Recommended database for Celasay: name `celasay-ratelimit`, single primary
 * region `us-east-1` (same region as Supabase `yqzhgogmtscoqejuxplv` / Vercel iad1).
 */

export interface UpstashCredentials {
  url: string;
  token: string;
}

/** Hard ceiling per Upstash HTTP attempt (matches the rate-limit race budget). */
export const REDIS_REQUEST_TIMEOUT_MS = 2500;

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

/** True when both REST credentials are present AND the URL is a usable REST endpoint. */
export function isRedisConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const creds = resolveUpstashCredentials(env);
  return Boolean(creds && isValidUpstashRestUrl(creds.url));
}

let cachedCreds: UpstashCredentials | null = null;
let cachedRedis: Redis | null = null;
let warnedInvalidUrl = false;

/**
 * Returns the shared Redis client, or `null` when unconfigured / misconfigured.
 * Always check the return value before running commands:
 *
 * ```ts
 * const redis = getRedis();
 * if (redis) await redis.set('celasay:example', { ok: true }, { ex: 60 });
 * ```
 */
export function getRedis(
  env: Record<string, string | undefined> = process.env
): Redis | null {
  const creds = resolveUpstashCredentials(env);
  if (!creds) return null;

  if (!isValidUpstashRestUrl(creds.url)) {
    if (!warnedInvalidUrl) {
      warnedInvalidUrl = true;
      console.warn(
        '[redis] Invalid Upstash REST URL. Copy the REST API https:// URL from Upstash Console (not rediss://). Redis is disabled until fixed.'
      );
    }
    return null;
  }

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
      cache: 'no-store',
      keepAlive: true,
      signal: () => AbortSignal.timeout(REDIS_REQUEST_TIMEOUT_MS),
      // Keep retries short rather than retrying long after callers moved on.
      retry: { retries: 2, backoff: (n) => Math.min(200, 50 * 2 ** n) },
    });
  }

  return cachedRedis;
}
