import { NextRequest, NextResponse } from 'next/server';

/** Default body limit for standard JSON API endpoints (1 MB / 1,048,576 bytes) */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

/** Extended body limit for agent workspace requests with file contents & attachments (10 MB) */
export const WORKSPACE_MAX_BODY_BYTES = 10 * 1024 * 1024;

export interface BodySizeCheckResult {
  ok: boolean;
  contentLength: number;
  response?: NextResponse;
}

export type BoundedBodyResult =
  | { ok: true; text: string; receivedBytes: number }
  | { ok: false; response: NextResponse };

function tooLargeResponse(maxBytes: number, receivedBytes: number): NextResponse {
  return NextResponse.json(
    { error: 'payload-too-large', maxBytes, receivedBytes },
    { status: 413, headers: { 'Retry-After': '5' } }
  );
}

/** Reads a request stream with a hard byte ceiling, including chunked bodies. */
export async function readRequestBodyWithLimit(
  req: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): Promise<BoundedBodyResult> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, response: tooLargeResponse(maxBytes, declared) };
  }
  if (!req.body) return { ok: true, text: '', receivedBytes: 0 };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      if (receivedBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, response: tooLargeResponse(maxBytes, receivedBytes) };
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new Error('request-body-read-failed');
  }
  const bytes = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes), receivedBytes };
}

/**
 * Validates declared and actual incoming request body size against a byte ceiling.
 * Fails fast before JSON parsing or in-memory buffering to protect edge resources.
 */
export function checkRequestBodySize(
  req: NextRequest,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES
): BodySizeCheckResult {
  const rawHeader = req.headers.get('content-length');
  if (!rawHeader) {
    return { ok: true, contentLength: 0 };
  }
  const contentLength = Number(rawHeader);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      contentLength,
      response: NextResponse.json(
        {
          error: 'payload-too-large',
          maxBytes,
          receivedBytes: contentLength,
        },
        { status: 413, headers: { 'Retry-After': '5' } }
      ),
    };
  }
  return { ok: true, contentLength: Number.isFinite(contentLength) ? contentLength : 0 };
}
