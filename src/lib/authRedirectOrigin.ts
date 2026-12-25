import type { NextRequest } from 'next/server';

const PRODUCTION_ORIGIN = 'https://celasay.vercel.app';
const DEVELOPMENT_ORIGIN = 'http://localhost:3000';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

function parseOrigin(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

function isValidRequestHostname(hostname: string): boolean {
  if (isLocalHostname(hostname)) return true;
  // URL already validates IP literals. A public preview origin must be a DNS
  // name, not a single-label or otherwise ambiguous proxy hostname.
  if (hostname.includes(':')) return true;
  const labels = hostname.split('.');
  return (
    labels.length > 1 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

function hasSafeHostHeaders(req: NextRequest): boolean {
  return ['host', 'x-forwarded-host'].every((name) => {
    const value = req.headers.get(name);
    if (!value) return true;
    return value.split(',').every((part) => {
      const authority = part.trim();
      if (!authority || /[\s\\/@?#]/.test(authority)) return false;
      try {
        const url = new URL(`http://${authority}`);
        return (
          !url.username &&
          !url.password &&
          url.pathname === '/' &&
          !url.search &&
          !url.hash &&
          isValidRequestHostname(url.hostname)
        );
      } catch {
        return false;
      }
    });
  });
}

function readConfiguredOrigin(): URL | null {
  const configured = parseOrigin(process.env.NEXT_PUBLIC_SITE_URL);
  if (
    !configured ||
    configured.protocol !== 'https:' ||
    isLocalHostname(configured.hostname) ||
    !isValidRequestHostname(configured.hostname)
  ) {
    return null;
  }
  return configured;
}

function readRequestOrigin(req: NextRequest): URL | null {
  // A URL such as http://lohttps//celasay... is parsed by WHATWG URL as a
  // valid origin plus a path beginning with //. Do not propagate that proxy
  // artifact into an OAuth callback or an error redirect.
  if (req.nextUrl.pathname.startsWith('//') || !hasSafeHostHeaders(req)) return null;
  const request = parseOrigin(req.nextUrl.origin);
  if (!request) return null;

  const local = isLocalHostname(request.hostname);
  if (request.protocol !== 'https:' && !(request.protocol === 'http:' && local)) {
    return null;
  }
  return isValidRequestHostname(request.hostname) ? request : null;
}

/**
 * Return a safe absolute origin for OAuth initiation and callback redirects.
 * Production always uses the configured canonical HTTPS origin. Preview and
 * local development retain a valid request origin so PKCE cookies stay on the
 * same host, but malformed proxy hosts fail closed to a known safe origin.
 */
export function getAuthRedirectOrigin(req: NextRequest): string {
  const configured = readConfiguredOrigin();

  if (process.env.VERCEL_ENV === 'production') {
    return configured?.origin ?? PRODUCTION_ORIGIN;
  }

  const request = readRequestOrigin(req);
  if (request) return request.origin;
  if (configured) return configured.origin;

  const development =
    process.env.VERCEL_ENV === 'development' || process.env.NODE_ENV === 'development';
  return development ? DEVELOPMENT_ORIGIN : PRODUCTION_ORIGIN;
}
