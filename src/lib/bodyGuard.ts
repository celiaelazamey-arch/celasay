import { NextResponse } from 'next/server';

/** Default body limit for standard JSON API endpoints (1 MB / 1,048,576 bytes). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

/** Extended body limit for agent workspace requests with file contents & attachments (10 MB). */
export const WORKSPACE_MAX_BODY_BYTES = 10 * 1024 * 1024;

/** Google Drive's browser-side multi-file sync carries project contents in JSON (10 MiB). */
export const GOOGLE_DRIVE_SYNC_MAX_BODY_BYTES = 10 * 1024 * 1024;

/** Maximum time allowed to receive a complete JSON body. */
export const DEFAULT_BODY_READ_TIMEOUT_MS = 15_000;

export interface BodySizeCheckResult {
  ok: boolean;
  /** Declared length hint, or zero when Content-Length is absent (capped at MAX_SAFE_INTEGER). */
  contentLength: number;
  /** Exact parsed header value; only the stream reader decides whether actual bytes exceed the limit. */
  declaredContentLength: bigint | null;
  response?: NextResponse;
}

export type BoundedBodyReadResult =
  | { ok: true; bytes: Uint8Array; bytesRead: number }
  | { ok: false; response: NextResponse };

export interface ReadJsonBodyOptions {
  timeoutMs?: number;
  /** Preserve the legacy Vercel status endpoint's empty-object fallback for invalid JSON. */
  invalidJson?: 'reject' | 'empty-object';
}

export type ReadJsonBodyResult =
  | { ok: true; value: unknown; bytesRead: number }
  | { ok: false; response: NextResponse };

function badRequest(error: 'invalid-content-length' | 'content-length-mismatch' | 'invalid-body'): NextResponse {
  return NextResponse.json({ error }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
}

function tooLarge(maxBytes: number, receivedBytes?: number | string): NextResponse {
  return NextResponse.json(
    {
      error: 'payload-too-large',
      maxBytes,
      ...(receivedBytes === undefined ? {} : { receivedBytes }),
    },
    { status: 413, headers: { 'Retry-After': '5', 'Cache-Control': 'private, no-store' } }
  );
}

function validateMaxBytes(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBytes must be a non-negative safe integer');
  }
}

/**
 * Validates request framing and parses Content-Length as a hint only.
 * It deliberately does not reject based on a large declared value: the
 * streaming reader is the authority for the actual byte limit and rejects
 * mismatches after EOF (or as soon as actual bytes cross the ceiling).
 */
export function checkRequestBodySize(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): BodySizeCheckResult {
  validateMaxBytes(maxBytes);

  const rawHeader = req.headers.get('content-length');
  const transferEncoding = req.headers.get('transfer-encoding');
  if (rawHeader !== null && transferEncoding !== null) {
    return { ok: false, contentLength: 0, declaredContentLength: null, response: badRequest('invalid-content-length') };
  }

  if (rawHeader === null) return { ok: true, contentLength: 0, declaredContentLength: null };

  const normalized = rawHeader.trim();
  // A comma-joined value can represent duplicate, conflicting Content-Length
  // headers. Reject it instead of allowing a proxy/parser differential.
  if (!/^\d+$/.test(normalized)) {
    return { ok: false, contentLength: 0, declaredContentLength: null, response: badRequest('invalid-content-length') };
  }

  let declared: bigint;
  try {
    declared = BigInt(normalized);
  } catch {
    return { ok: false, contentLength: 0, declaredContentLength: null, response: badRequest('invalid-content-length') };
  }

  const contentLength = declared <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(declared)
    : Number.MAX_SAFE_INTEGER;
  return { ok: true, contentLength, declaredContentLength: declared };
}

function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>, reason: string): void {
  try {
    // Do not await cancellation: some platform streams settle it only after the
    // peer observes the closed connection. The oversized request must return now.
    void reader.cancel(reason).catch(() => {});
  } catch {
    // A stream may already have errored or been cancelled by its runtime.
  }
}

function cancelUnreadBody(req: Request, reason: string): void {
  if (!req.body || req.body.locked) return;
  try {
    const reader = req.body.getReader();
    cancelReader(reader, reason);
    try {
      reader.releaseLock();
    } catch {
      // Cancellation is best effort; no route work continues with this body.
    }
  } catch {
    // Best effort only; the response decision must not be delayed.
  }
}

/**
 * Reads at most `maxBytes` from a request stream. It does not buffer the body
 * until the stream has ended and both its actual and declared lengths agree.
 * On overflow, framing mismatch, stream failure, or timeout it cancels the
 * reader and never passes partial bytes to a parser or route handler.
 */
export async function readBoundedRequestBody(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
  timeoutMs: number = DEFAULT_BODY_READ_TIMEOUT_MS
): Promise<BoundedBodyReadResult> {
  validateMaxBytes(maxBytes);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new RangeError('timeoutMs must be a positive safe integer');
  }

  const preflight = checkRequestBodySize(req, maxBytes);
  if (!preflight.ok) {
    cancelUnreadBody(req, 'request-body-rejected');
    return { ok: false, response: preflight.response! };
  }

  const declaredLength = preflight.declaredContentLength;
  if (!req.body) {
    if (declaredLength !== null && declaredLength !== 0n) {
      return { ok: false, response: badRequest('content-length-mismatch') };
    }
    return { ok: true, bytes: new Uint8Array(0), bytesRead: 0 };
  }

  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = req.body.getReader();
  } catch {
    return { ok: false, response: badRequest('invalid-body') };
  }

  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      reject(new Error('request-body-timeout'));
    }, timeoutMs);
  });

  try {
    while (true) {
      let part: ReadableStreamReadResult<Uint8Array>;
      try {
        part = await Promise.race([reader.read(), timeout]);
      } catch {
        cancelReader(reader, timedOut ? 'request-body-timeout' : 'request-body-read-failed');
        return {
          ok: false,
          response: timedOut
            ? NextResponse.json({ error: 'request-body-timeout' }, { status: 408, headers: { 'Cache-Control': 'private, no-store' } })
            : badRequest('invalid-body'),
        };
      }

      if (part.done) break;
      // Cross-realm Uint8Arrays (for example NextRequest streams in jsdom)
      // do not pass `instanceof Uint8Array`; use the intrinsic view tag.
      if (!ArrayBuffer.isView(part.value) || Object.prototype.toString.call(part.value) !== '[object Uint8Array]') {
        cancelReader(reader, 'invalid-request-body-chunk');
        return { ok: false, response: badRequest('invalid-body') };
      }
      const chunk = new Uint8Array(part.value.buffer, part.value.byteOffset, part.value.byteLength);

      bytesRead += chunk.byteLength;
      if (bytesRead > maxBytes) {
        cancelReader(reader, 'request-body-too-large');
        return { ok: false, response: tooLarge(maxBytes, bytesRead) };
      }
      if (declaredLength !== null && BigInt(bytesRead) > declaredLength) {
        cancelReader(reader, 'content-length-mismatch');
        return { ok: false, response: badRequest('content-length-mismatch') };
      }
      // The chunk that crosses a bound is never retained.
      chunks.push(chunk);
    }

    if (declaredLength !== null && BigInt(bytesRead) !== declaredLength) {
      return { ok: false, response: badRequest('content-length-mismatch') };
    }

    const bytes = new Uint8Array(bytesRead);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, bytes, bytesRead };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    try {
      reader.releaseLock();
    } catch {
      // A timed-out read may still be resolving as cancellation propagates.
    }
  }
}

/** Bounded JSON parser shared by every API route that consumes inbound JSON. */
export async function readJsonRequestBody(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
  options: ReadJsonBodyOptions = {}
): Promise<ReadJsonBodyResult> {
  const result = await readBoundedRequestBody(req, maxBytes, options.timeoutMs);
  if (!result.ok) return result;

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(result.bytes);
    const value = JSON.parse(text) as unknown;
    return { ok: true, value, bytesRead: result.bytesRead };
  } catch {
    if (options.invalidJson === 'empty-object') {
      return { ok: true, value: {}, bytesRead: result.bytesRead };
    }
    return {
      ok: false,
      response: NextResponse.json({ error: 'invalid-json' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } }),
    };
  }
}
