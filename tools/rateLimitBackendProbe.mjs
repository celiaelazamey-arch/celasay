#!/usr/bin/env node
/** Read-only, bounded Redis observation. Never prints credentials or key names. */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PREFIX = 'celasay:rl:';
const MAX_PAGES = 20;
const MAX_KEYS = 50;

export function validateConfig(env, confirmed) {
  if (!confirmed) return 'confirmation-required';
  const raw = (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || '').trim();
  const token = (env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || '').trim();
  if (!raw || !token) return 'credentials-missing';
  try {
    const url = new URL(raw);
    const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) {
      return 'invalid-rest-url';
    }
    return { url: url.href.replace(/\/+$/, ''), token };
  } catch {
    return 'invalid-rest-url';
  }
}

/** Observation only: does not send application requests or prove shared counters. */
export async function probeBackend(config, fetchImpl = fetch) {
  async function command(args) {
    const res = await fetchImpl(config.url, {
      method: 'POST', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error('redis-request-failed');
    const data = await res.json();
    if (!data || typeof data !== 'object' || data.error || !('result' in data)) throw new Error('invalid-redis-response');
    return data.result;
  }

  try {
    let cursor = '0';
    let pages = 0;
    const keys = new Set();
    let truncated = false;
    do {
      const result = await command(['SCAN', cursor, 'MATCH', `${PREFIX}*`, 'COUNT', 50]);
      if (!Array.isArray(result) || result.length !== 2 || !/^\d+$/.test(String(result[0])) || !Array.isArray(result[1])) throw new Error('invalid-scan-response');
      cursor = String(result[0]);
      pages += 1;
      for (const key of result[1]) {
        if (typeof key !== 'string' || !key.startsWith(PREFIX)) throw new Error('invalid-scan-response');
        if (keys.size < MAX_KEYS) keys.add(key);
        else if (!keys.has(key)) truncated = true;
      }
      if (keys.size >= MAX_KEYS && cursor !== '0') truncated = true;
    } while (cursor !== '0' && pages < MAX_PAGES && keys.size < MAX_KEYS);
    if (cursor !== '0') truncated = true;

    let active = 0;
    let vanished = 0;
    let invalid = 0;
    for (const key of keys) {
      const windowMatch = /^celasay:rl:\d+:(\d+):/.exec(key);
      if (!windowMatch || !Number.isSafeInteger(Number(windowMatch[1])) || Number(windowMatch[1]) < 1) {
        invalid += 1;
        continue;
      }
      const ttl = await command(['PTTL', key]);
      if (!Number.isInteger(ttl)) throw new Error('invalid-ttl-response');
      if (ttl === -2) vanished += 1;
      else if (ttl >= 0 && ttl <= Number(windowMatch[1]) * 2 + 1000) active += 1;
      else invalid += 1;
    }
    return {
      ok: active > 0 && invalid === 0,
      observedKeys: keys.size, activeKeys: active, vanishedKeys: vanished, invalidKeys: invalid, scanTruncated: truncated,
      scope: 'Only observes matching Redis keys and expiry; it does not prove the source request, cross-instance sharing, or current enforcement.',
    };
  } catch {
    // Do not surface network errors, URLs, key names or response bodies.
    return { ok: false, error: 'redis-probe-failed', scope: 'No conclusion about the rate-limit backend.' };
  }
}

async function main() {
  if (process.argv.slice(2).some(arg => arg !== '--yes')) {
    console.error('usage: node tools/rateLimitBackendProbe.mjs --yes');
    process.exitCode = 2;
    return;
  }
  const config = validateConfig(process.env, process.argv.includes('--yes'));
  if (typeof config === 'string') {
    console.error(`probe-not-started: ${config}`);
    process.exitCode = 2;
    return;
  }
  const result = await probeBackend(config);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}

const invoked = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invoked && import.meta.url === pathToFileURL(invoked).href) await main();
