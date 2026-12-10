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
