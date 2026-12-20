import { NextResponse } from 'next/server';

/** Default body limit for ordinary JSON API endpoints (1 MiB). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;
export const AUTH_MAX_BODY_BYTES = 16 * 1024;
/** Workspace agent payload ceiling (10 MiB). */
export const WORKSPACE_MAX_BODY_BYTES = 10 * 1024 * 1024;
/** Session sync includes files and recent messages; keep a larger but finite cap. */
export const SUPABASE_SYNC_MAX_BODY_BYTES = 16 * 1024 * 1024;
/** Google Drive's browser-side multi-file sync carries project contents in JSON (10 MiB). */
export const GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES = 10 * 1024 * 1024;
/** Maximum time allowed to receive a complete JSON body (streaming reader). */
export const DEFAULT_BODY_READ_TIMEOUT_MS = 15_000;

export interface BodySizeCheckResult {
  ok: boolean;
  contentLength: number;
  /** Exact declared length as written by the client (null when the header is absent). */
  declaredContentLength: bigint | null;
  response?: NextResponse;
}

export type BoundedJsonBodyResult =
  | { ok: true; body: unknown; bytesRead: number }
  | { ok: false; reason: 'payload-too-large'; maxBytes: number }
  | { ok: false; reason: 'timeout'; maxBytes: number }
  | { ok: false; reason: 'invalid-json'; maxBytes: number };

export interface ReadJsonBodyOptions {
  /** Per-read deadline for the whole body stream (defaults to DEFAULT_BODY_READ_TIMEOUT_MS). */
  timeoutMs?: number;
}

function validateMaxBytes(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBytes must be a non-negative safe integer');
  }
}

function invalidContentLengthResponse(): NextResponse {
  return NextResponse.json(
    { error: 'invalid-content-length' },
    { status: 400, headers: { 'Cache-Control': 'private, no-store' } }
  );
}

/**
 * Validates request framing and parses Content-Length.
 *
 * Hardened with the protections proven in the superseded PR #251:
 *  - Transfer-Encoding together with Content-Length is rejected (400):
 *    proxies and parsers disagreeing on framing is a request-smuggling shape.
 *  - A malformed Content-Length (non-digits, comma-joined duplicates, signs)
 *    is rejected (400) instead of being silently waved through.
 *  - A declared length above the ceiling is rejected early (413) as a cheap
 *    hint; the streaming reader in readJsonBodyWithLimit remains the
 *    authority for actual bytes and for declared-vs-actual mismatches.
 */
export function checkRequestBodySize(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): BodySizeCheckResult {
  validateMaxBytes(maxBytes);

  const rawHeader = req.headers.get('content-length');
  const transferEncoding = req.headers.get('transfer-encoding');
  if (rawHeader !== null && transferEncoding !== null) {
    return {
      ok: false,
      contentLength: 0,
      declaredContentLength: null,
      response: invalidContentLengthResponse(),
    };
  }
  if (rawHeader === null) {
    return { ok: true, contentLength: 0, declaredContentLength: null };
  }

  const normalized = rawHeader.trim();
  if (!/^\d+$/.test(normalized)) {
    return {
      ok: false,
      contentLength: 0,
      declaredContentLength: null,
      response: invalidContentLengthResponse(),
    };
  }

  let declared: bigint;
  try {
    declared = BigInt(normalized);
  } catch {
    return {
      ok: false,
      contentLength: 0,
      declaredContentLength: null,
      response: invalidContentLengthResponse(),
    };
  }
  const contentLength =
    declared <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(declared)
      : Number.MAX_SAFE_INTEGER;

  if (declared > BigInt(maxBytes)) {
    return {
      ok: false,
      contentLength,
      declaredContentLength: declared,
      response: NextResponse.json(
        { error: 'payload-too-large', maxBytes, receivedBytes: contentLength },
        { status: 413, headers: { 'Retry-After': '5', 'Cache-Control': 'private, no-store' } }
      ),
    };
  }

  return { ok: true, contentLength, declaredContentLength: declared };
}

function cancelReaderBestEffort(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    // Do not await cancellation: some platform streams settle it only after
    // the peer observes the closed connection. The decision must return now.
    void reader.cancel().catch(() => {});
  } catch {
    // Cancellation is best-effort; the rejection decision must not wait on it.
  }
}

/**
 * Read and parse JSON while enforcing the byte ceiling on the actual stream,
 * independently of Content-Length. The body is one-shot and must not be read
 * again after calling this function.
 *
 * Protections (merged from PR #251 onto this contract):
 *  - framing preflight above (TE+CL, malformed CL, early 413);
 *  - a whole-body read deadline (`options.timeoutMs`, default 15s) so a
 *    slow-drip stream cannot pin the handler — reported as reason 'timeout';
 *  - declared-vs-actual Content-Length mismatches are rejected
 *    (reason 'invalid-json') mid-stream and at EOF;
 *  - cross-realm chunks (e.g. jsdom realms) are normalized through an
 *    intrinsic view check instead of `instanceof`.
 */
export async function readJsonBodyWithLimit(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
  options: ReadJsonBodyOptions = {}
): Promise<BoundedJsonBodyResult> {
  validateMaxBytes(maxBytes);
  const timeoutMs = options.timeoutMs ?? DEFAULT_BODY_READ_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new RangeError('timeoutMs must be a positive safe integer');
  }

  const declared = checkRequestBodySize(req, maxBytes);
  if (!declared.ok) {
    try {
      void req.body?.cancel().catch(() => {});
    } catch {
      // Cancellation is best-effort; the size decision must not wait on it.
    }
    return declared.response?.status === 413
      ? { ok: false, reason: 'payload-too-large', maxBytes }
      : { ok: false, reason: 'invalid-json', maxBytes };
  }
  if (!req.body) return { ok: false, reason: 'invalid-json', maxBytes };

  const declaredLength = declared.declaredContentLength;
  const reader = req.body.getReader();
  const initialCapacity = Math.min(maxBytes, 16 * 1024);
  let bytes = new Uint8Array(initialCapacity);
  let totalBytes = 0;

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const deadline = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      reject(new Error('request-body-timeout'));
    }, timeoutMs);
  });

  try {
    while (true) {
      let part: ReadableStreamReadResult<Uint8Array>;
      try {
        part = await Promise.race([reader.read(), deadline]);
      } catch {
        cancelReaderBestEffort(reader);
        return timedOut
          ? { ok: false, reason: 'timeout', maxBytes }
          : { ok: false, reason: 'invalid-json', maxBytes };
      }
      if (part.done) break;

      // Cross-realm Uint8Arrays (e.g. NextRequest streams under jsdom) fail
      // `instanceof`; verify via the intrinsic view tag and re-view locally.
      if (
        !ArrayBuffer.isView(part.value) ||
        Object.prototype.toString.call(part.value) !== '[object Uint8Array]'
      ) {
        cancelReaderBestEffort(reader);
        return { ok: false, reason: 'invalid-json', maxBytes };
      }
      const value = new Uint8Array(
        part.value.buffer,
        part.value.byteOffset,
        part.value.byteLength
      );
      if (value.byteLength === 0) continue;

      const requiredBytes = totalBytes + value.byteLength;
      if (requiredBytes > maxBytes) {
        cancelReaderBestEffort(reader);
        return { ok: false, reason: 'payload-too-large', maxBytes };
      }
      if (declaredLength !== null && BigInt(requiredBytes) > declaredLength) {
        cancelReaderBestEffort(reader);
        return { ok: false, reason: 'invalid-json', maxBytes };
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
    if (timeoutHandle) clearTimeout(timeoutHandle);
    try {
      reader.releaseLock();
    } catch {
      // A timed-out read may still be resolving as cancellation propagates.
    }
  }

  if (declaredLength !== null && BigInt(totalBytes) !== declaredLength) {
    return { ok: false, reason: 'invalid-json', maxBytes };
  }

  try {
    // Match Request.json() UTF-8 decoding: malformed sequences are replaced, not fatal.
    const text = new TextDecoder('utf-8').decode(bytes.subarray(0, totalBytes));
    return { ok: true, body: JSON.parse(text) as unknown, bytesRead: totalBytes };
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

export function requestBodyTimeoutResponse(): NextResponse {
  return NextResponse.json(
    { ok: false, error: 'request-body-timeout' },
    { status: 408, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '5' } }
  );
}
