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
 * Note: `fetch` performs its own DNS resolution after this check, so a
 * sub-second DNS-rebinding TOCTOU window cannot be eliminated without a custom
 * transport dispatcher; combine with `redirect: 'error'`, user-supplied keys
 * only (never server keys), and zero response-body reflection on errors.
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
