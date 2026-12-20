import { NextResponse } from 'next/server';

/** Default body limit for ordinary JSON API endpoints (1 MiB). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;
export const AUTH_MAX_BODY_BYTES = 16 * 1024;
/** Workspace agent payload ceiling (10 MiB). */
export const WORKSPACE_MAX_BODY_BYTES = 10 * 1024 * 1024;
/** Session sync includes files and recent messages; keep a larger but finite cap. */
export const SUPABASE_SYNC_MAX_BODY_BYTES = 16 * 1024 * 1024;

export interface BodySizeCheckResult {
  ok: boolean;
  contentLength: number;
  response?: NextResponse;
}

export type BoundedJsonBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; reason: 'payload-too-large'; maxBytes: number }
  | { ok: false; reason: 'invalid-json'; maxBytes: number };

/**
 * Optional fast rejection based on the declared length. This is only a preflight:
 * request handlers must still use readJsonBodyWithLimit to count actual bytes.
 */
export function checkRequestBodySize(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): BodySizeCheckResult {
  const rawHeader = req.headers.get('content-length');
  if (!rawHeader || !/^\d+$/.test(rawHeader.trim())) {
    return { ok: true, contentLength: 0 };
  }

  let exceedsLimit = false;
  try {
    exceedsLimit = BigInt(rawHeader.trim()) > BigInt(maxBytes);
  } catch {
    // Invalid length declarations are handled by counting the stream itself.
  }
  if (exceedsLimit) {
    return {
      ok: false,
      contentLength: Number(rawHeader),
      response: NextResponse.json(
        { error: 'payload-too-large', maxBytes, receivedBytes: Number(rawHeader) },
        { status: 413, headers: { 'Retry-After': '5' } }
      ),
    };
  }

  const contentLength = Number(rawHeader);
  return { ok: true, contentLength: Number.isFinite(contentLength) ? contentLength : 0 };
}

/**
 * Read and parse JSON while enforcing the byte ceiling on the actual stream,
 * independently of Content-Length. The body is one-shot and must not be read
 * again after calling this function.
 */
export async function readJsonBodyWithLimit(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): Promise<BoundedJsonBodyResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBytes must be a non-negative safe integer');
  }

  const declared = checkRequestBodySize(req, maxBytes);
  if (!declared.ok) {
    try {
      void req.body?.cancel().catch(() => {});
    } catch {
      // Cancellation is best-effort; the size decision must not wait on it.
    }
    return { ok: false, reason: 'payload-too-large', maxBytes };
  }
  if (!req.body) return { ok: false, reason: 'invalid-json', maxBytes };

  const reader = req.body.getReader();
  const initialCapacity = Math.min(maxBytes, 16 * 1024);
  let bytes = new Uint8Array(initialCapacity);
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength === 0) continue;
      const requiredBytes = totalBytes + value.byteLength;
      if (requiredBytes > maxBytes) {
        try {
          void reader.cancel().catch(() => {});
        } catch {
          // Cancellation is best-effort; return the 413 decision immediately.
        }
        return { ok: false, reason: 'payload-too-large', maxBytes };
      }

      if (requiredBytes > bytes.byteLength) {
        const nextCapacity = Math.min(
          maxBytes,
          Math.max(requiredBytes, bytes.byteLength === 0 ? 1 : bytes.byteLength * 2)
        );
        const expanded = new Uint8Array(nextCapacity);
        expanded.set(bytes.subarray(0, totalBytes));
        bytes = expanded;
      }
      bytes.set(value, totalBytes);
      totalBytes = requiredBytes;
    }
  } catch {
    return { ok: false, reason: 'invalid-json', maxBytes };
  } finally {
    reader.releaseLock();
  }

  try {
    // Match Request.json() UTF-8 decoding: malformed sequences are replaced, not fatal.
    const text = new TextDecoder('utf-8').decode(bytes.subarray(0, totalBytes));
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: 'invalid-json', maxBytes };
  }
}

export function payloadTooLargeResponse(maxBytes: number): NextResponse {
  return NextResponse.json(
    { ok: false, error: 'payload-too-large', maxBytes },
    { status: 413, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '5' } }
  );
}
