import type { LookupOptions } from 'node:dns';
import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from 'node:https';
import { Readable } from 'node:stream';
import { lookup } from 'node:dns/promises';
import { isPrivateOrLocalHost, isPrivateOrLocalIp } from '@/lib/rateLimit';

export interface SafeEndpoint {
  url: URL;
}

const DNS_TIMEOUT_MS = 4000;

/**
 * Validates a user-supplied OpenAI-compatible `baseUrl` before any server-side
 * fetch (and before attaching any API key to the request):
 * - HTTPS only, default port 443 only, no embedded credentials.
 * - Hostname is not a local/private/metadata literal.
 * - Every DNS A/AAAA answer must be a public unicast IP (blocks domains that
 *   point directly at loopback, RFC1918, link-local, CGNAT, or NAT64-private).
 *
 * Callers MUST also pass `redirect: 'error'` to `fetch` so a public URL can
 * never bounce the request to an internal address via HTTP 30x.
 *
 * Note: plain `fetch` performs its own DNS resolution after this check, so
 * the TOCTOU window remained. `pinnedHttpsFetch` below closes it for the
 * custom-baseUrl egress (resolve once → validate all → pin via custom
 * `lookup`, SNI/Host preserved) and is the transport llmTransport/agentEngine
 * now use for custom base URLs. Fixed-origin provider/connector hosts keep
 * global `fetch` with `redirect: 'error'` (hostnames are compile-time
 * constants, not attacker-controlled).
 */
export async function assertPublicHttpsBaseUrl(rawBaseUrl: string): Promise<SafeEndpoint> {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl.trim());
  } catch {
    throw new Error('Custom baseUrl is not a valid URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Custom baseUrl must use HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Custom baseUrl must not contain credentials');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Custom baseUrl must use the standard HTTPS port (443)');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Custom baseUrl must not contain a query string or fragment');
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    throw new Error('Custom baseUrl must resolve to a public host');
  }

  let addresses: { address: string }[];
  try {
    addresses = await Promise.race([
      lookup(parsed.hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        const t = setTimeout(() => reject(new Error('dns-timeout')), DNS_TIMEOUT_MS);
        if (typeof t.unref === 'function') t.unref();
      }),
    ]);
  } catch {
    throw new Error('Custom baseUrl hostname could not be resolved');
  }

  if (!addresses.length || addresses.some((a) => isPrivateOrLocalIp(a.address))) {
    throw new Error('Custom baseUrl resolves to a non-public address');
  }

  return { url: parsed };
}

// ---------------------------------------------------------------------------
// G6: IP-pinning transport (TOCTOU / DNS-rebinding closure, built-ins only)
// ---------------------------------------------------------------------------

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export type DnsAllLookup = (
  hostname: string
) => Promise<{ address: string; family: number }[]>;

const defaultDnsAll: DnsAllLookup = async (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

/**
 * Pinned-path block rule: everything `isPrivateOrLocalIp` blocks, plus any
 * IPv4-mapped/compatible IPv6 spelling (`::ffff:…`, `::a.b.c.d`) rejected
 * outright — on the pinned path we never need the mapped spelling, and
 * refusing it removes a whole parser-differential class.
 */
export function isPinnedAddressBlocked(address: string): boolean {
  const ip = address.trim().toLowerCase();
  // Fail-closed shape gate: anything that is not a well-formed dotted IPv4
  // (v4 path) is treated as blocked — DNS answers are always well-formed,
  // so a malformed string here means a parser-differential attempt.
  if (!ip.includes(':') && !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return true;
  if (ip.includes(':')) {
    if (ip.startsWith('::ffff:')) return true;
    if (/^::\d+\.\d+\.\d+\.\d+$/.test(ip)) return true;
  }
  return isPrivateOrLocalIp(address);
}

/**
 * Resolve a hostname exactly once and require every answer to be public.
 * This single resolution is the one the pinned transport later connects to —
 * no second DNS query happens at socket time (the TOCTOU closure).
 */
export async function resolvePublicAddressesOnce(
  hostname: string,
  lookupAll: DnsAllLookup = defaultDnsAll
): Promise<PinnedAddress[]> {
  let answers: { address: string; family: number }[];
  try {
    answers = await Promise.race([
      lookupAll(hostname),
      new Promise<never>((_, reject) => {
        const t = setTimeout(() => reject(new Error('dns-timeout')), DNS_TIMEOUT_MS);
        if (typeof t.unref === 'function') t.unref();
      }),
    ]);
  } catch {
    throw new Error('Custom baseUrl hostname could not be resolved');
  }
  if (!answers.length || answers.some((a) => isPinnedAddressBlocked(a.address))) {
    throw new Error('Custom baseUrl resolves to a non-public address');
  }
  return answers.map((a) => ({ address: a.address, family: (a.family === 6 ? 6 : 4) as 4 | 6 }));
}

/**
 * A `dns.lookup`-compatible function that answers exclusively from the
 * pre-validated set — it never touches DNS again, whatever the socket layer
 * asks and whenever it asks (rebinding after validation cannot move us).
 */
export function createPinnedLookup(addresses: PinnedAddress[]): NonNullable<RequestOptions['lookup']> {
  const impl = (
    hostname: string,
    options: LookupOptions | number,
    callback: (err: NodeJS.ErrnoException | null, address?: unknown, family?: unknown) => void
  ): void => {
    const opts: LookupOptions = typeof options === 'number' ? { family: options } : (options ?? {});
    const wanted = opts.family === 6 ? 6 : opts.family === 4 ? 4 : undefined;
    const pool = wanted ? addresses.filter((a) => a.family === wanted) : addresses;
    if (!pool.length) {
      const err = new Error(`getaddrinfo ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
      err.code = 'ENOTFOUND';
      callback(err);
      return;
    }
    if (opts.all) {
      callback(null, pool);
    } else {
      callback(null, pool[0].address, pool[0].family);
    }
  };
  return impl as unknown as NonNullable<RequestOptions['lookup']>;
}

/** Pure request-options builder: original hostname drives SNI + Host; IP is pinned. */
export function buildPinnedRequestOptions(url: URL, addresses: PinnedAddress[]): HttpsRequestOptions {
  return {
    hostname: url.hostname,
    port: url.port ? Number(url.port) : 443,
    path: `${url.pathname}${url.search}`,
    servername: url.hostname,
    lookup: createPinnedLookup(addresses),
    headers: { host: url.host },
  };
}

export interface PinnedFetchInit {
  method?: string;
  headers?: HeadersInit;
  body?: string | URLSearchParams | Uint8Array | ArrayBuffer | null;
  signal?: AbortSignal;
  redirect?: 'error';
}

function toHeaderRecord(init: HeadersInit | undefined): Record<string, string> {
  if (!init) return {};
  if (init instanceof Headers) {
    const out: Record<string, string> = {};
    init.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(init)) return Object.fromEntries(init);
  return { ...init };
}

function toBodyBuffer(body: PinnedFetchInit['body']): Buffer | undefined {
  if (body === null || body === undefined) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (body instanceof URLSearchParams) return Buffer.from(body.toString(), 'utf8');
  if (body instanceof Uint8Array) return Buffer.from(body);
  return Buffer.from(body);
}

/**
 * Core socket adapter over node:http/node:https → web `Response`.
 * Validation lives in `pinnedHttpsFetch`; this core only moves bytes, honors
 * abort signals, and (when `redirectError`) refuses redirect responses the
 * way fetch `redirect: 'error'` does.
 */
export async function nodeRequestToResponse(
  protocol: 'http' | 'https',
  options: RequestOptions,
  body?: Buffer,
  init: { signal?: AbortSignal; redirectError?: boolean } = {}
): Promise<Response> {
  const requester = protocol === 'https' ? httpsRequest : httpRequest;
  return new Promise<Response>((resolve, reject) => {
    const req = requester(options, (res) => {
      const status = res.statusCode ?? 502;
      if (
        init.redirectError &&
        [301, 302, 303, 307, 308].includes(status) &&
        res.headers.location
      ) {
        res.resume();
        reject(new TypeError('fetch redirect mode is error'));
        return;
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(res.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(name, v);
        } else {
          headers.set(name, value);
        }
      }
      const web = Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>;
      resolve(
        new Response(web, { status, statusText: res.statusMessage ?? '', headers })
      );
    });
    const onAbort = () => {
      req.destroy(init.signal?.reason ?? new Error('aborted'));
    };
    if (init.signal) {
      if (init.signal.aborted) {
        reject(init.signal.reason);
        req.destroy();
        return;
      }
      init.signal.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => init.signal?.removeEventListener('abort', onAbort);
      req.on('response', cleanup);
      req.on('error', cleanup);
    }
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/**
 * fetch-shaped HTTPS transport with DNS pinned to the validated answers:
 * resolve once (all must be public), then connect to that exact set via a
 * custom `lookup` — a rebinding record swapped in afterwards is never
 * consulted. `redirect: 'error'` semantics preserved; SNI/Host keep the
 * original hostname. Supports the body shapes the LLM egress uses
 * (string JSON primarily; URLSearchParams/Uint8Array/ArrayBuffer too).
 */
export async function pinnedHttpsFetch(
  input: string | URL,
  init: PinnedFetchInit = {}
): Promise<Response> {
  if (init.redirect !== undefined && init.redirect !== 'error') {
    throw new TypeError("pinnedHttpsFetch supports redirect: 'error' only");
  }
  const url = typeof input === 'string' ? new URL(input) : input;
  if (url.protocol !== 'https:') {
    throw new TypeError('pinnedHttpsFetch requires HTTPS');
  }
  const addresses = await resolvePublicAddressesOnce(url.hostname);
  const options = buildPinnedRequestOptions(url, addresses);
  options.method = init.method ?? 'GET';
  const headers = toHeaderRecord(init.headers);
  if (!('host' in headers)) headers.host = url.host;
  const body = toBodyBuffer(init.body);
  if (body && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-length')) {
    headers['content-length'] = String(body.length);
  }
  options.headers = headers;
  return nodeRequestToResponse('https', options, body, {
    signal: init.signal,
    redirectError: true,
  });
}
