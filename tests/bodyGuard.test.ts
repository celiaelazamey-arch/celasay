import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkRequestBodySize,
  readBoundedRequestBody,
  readJsonRequestBody,
  DEFAULT_BODY_READ_TIMEOUT_MS,
  DEFAULT_MAX_BODY_BYTES,
  WORKSPACE_MAX_BODY_BYTES,
} from '@/lib/bodyGuard';

const API_ROOT = resolve(process.cwd(), 'src/app/api');

type StreamState = { pulls: number; cancelled: boolean };

function streamingRequest(
  chunks: Uint8Array[],
  headers: HeadersInit = {},
  close = true
): { request: Request; state: StreamState } {
  const state: StreamState = { pulls: 0, cancelled: false };
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulls += 1;
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else if (close) controller.close();
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return {
    request: new Request('https://example.test/api/body', {
      method: 'POST',
      headers,
      body,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' }),
    state,
  };
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? routeFiles(path) : entry.name === 'route.ts' ? [path] : [];
  });
}

describe('bounded request-body reader', () => {
  it('accepts a body exactly at the byte ceiling with or without Content-Length', async () => {
    const exact = bytes('{}  ');
    const noLength = streamingRequest([exact]);
    const noLengthResult = await readJsonRequestBody(noLength.request, exact.byteLength);
    expect(noLengthResult).toMatchObject({ ok: true, value: {}, bytesRead: exact.byteLength });

    const declared = streamingRequest([exact], { 'Content-Length': String(exact.byteLength) });
    const declaredResult = await readJsonRequestBody(declared.request, exact.byteLength);
    expect(declaredResult).toMatchObject({ ok: true, value: {}, bytesRead: exact.byteLength });
  });

  it('counts UTF-8 bytes rather than JavaScript characters', async () => {
    const payload = bytes('{"text":"مصر"}');
    const result = await readJsonRequestBody(streamingRequest([payload]).request, payload.byteLength);
    expect(result).toMatchObject({ ok: true, value: { text: 'مصر' }, bytesRead: payload.byteLength });
    expect(payload.byteLength).toBeGreaterThan('{"text":"مصر"}'.length);
  });

  it('accepts a chunked body without Content-Length when the total is within the ceiling', async () => {
    const result = await readBoundedRequestBody(
      streamingRequest([bytes('{'), bytes('"ok":'), bytes('true}')]).request,
      11
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(new TextDecoder().decode(result.bytes)).toBe('{"ok":true}');
  });

  it('returns 413 as soon as streamed bytes cross the ceiling and cancels the stream', async () => {
    const body = streamingRequest([bytes('123'), bytes('45'), bytes('67890')]);
    const result = await readBoundedRequestBody(body.request, 4);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(413);
      expect(result.response.headers.get('Retry-After')).toBe('5');
      await expect(result.response.json()).resolves.toMatchObject({
        error: 'payload-too-large',
        maxBytes: 4,
        receivedBytes: 5,
      });
    }
    expect(body.state.cancelled).toBe(true);
    expect(body.state.pulls).toBeLessThan(4);
  });

  it('uses streamed bytes, not an oversized Content-Length claim, as the size authority', async () => {
    const shortBody = streamingRequest([bytes('small')], { 'Content-Length': '1048577' });
    const shortResult = await readBoundedRequestBody(shortBody.request, DEFAULT_MAX_BODY_BYTES);
    expect(shortResult.ok).toBe(false);
    if (!shortResult.ok) {
      expect(shortResult.response.status).toBe(400);
      await expect(shortResult.response.json()).resolves.toMatchObject({ error: 'content-length-mismatch' });
    }
    expect(shortBody.state.pulls).toBeGreaterThan(0);

    const actualOverflow = streamingRequest([bytes('123'), bytes('45'), bytes('678')], {
      'Content-Length': '8',
    });
    const overflowResult = await readBoundedRequestBody(actualOverflow.request, 4);
    expect(overflowResult.ok).toBe(false);
    if (!overflowResult.ok) {
      expect(overflowResult.response.status).toBe(413);
      await expect(overflowResult.response.json()).resolves.toMatchObject({
        error: 'payload-too-large',
        maxBytes: 4,
        receivedBytes: 5,
      });
    }
    expect(actualOverflow.state.cancelled).toBe(true);
  });

  it('rejects a declared length smaller than the bytes actually streamed', async () => {
    const result = await readBoundedRequestBody(
      streamingRequest([bytes('12345')], { 'Content-Length': '4' }).request,
      10
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      await expect(result.response.json()).resolves.toMatchObject({ error: 'content-length-mismatch' });
    }
  });

  it('rejects a declared length larger than the completed body instead of waiting indefinitely', async () => {
    const result = await readBoundedRequestBody(
      streamingRequest([bytes('12')], { 'Content-Length': '3' }).request,
      10
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      await expect(result.response.json()).resolves.toMatchObject({ error: 'content-length-mismatch' });
    }
  });

  it.each(['-1', 'abc', '1, 1', '1, 2', '+1'])('rejects malformed Content-Length %s', async (contentLength) => {
    const body = streamingRequest([bytes('{}')], { 'Content-Length': contentLength });
    const result = await readBoundedRequestBody(body.request, 10);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      await expect(result.response.json()).resolves.toMatchObject({ error: 'invalid-content-length' });
    }
    expect(body.state.cancelled).toBe(true);
  });

  it('rejects simultaneous Transfer-Encoding and Content-Length framing', async () => {
    const body = streamingRequest([bytes('{}')], {
      'Content-Length': '2',
      'Transfer-Encoding': 'chunked',
    });
    const result = await readBoundedRequestBody(body.request, 10);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      await expect(result.response.json()).resolves.toMatchObject({ error: 'invalid-content-length' });
    }
    expect(body.state.cancelled).toBe(true);
  });

  it('returns 408 and cancels a body stream that never completes', async () => {
    const body = streamingRequest([bytes('{')], {}, false);
    const result = await readBoundedRequestBody(body.request, 10, 15);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(408);
      await expect(result.response.json()).resolves.toMatchObject({ error: 'request-body-timeout' });
    }
    expect(body.state.cancelled).toBe(true);
  });

  it('rejects a body stream error without passing partial content onward', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes('{'));
        controller.error(new Error('stream-reset'));
      },
    });
    const request = new Request('https://example.test/api/body', {
      method: 'POST', body, duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    const result = await readBoundedRequestBody(request, 10);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      await expect(result.response.json()).resolves.toMatchObject({ error: 'invalid-body' });
    }
  });

  it('treats bodyless GET and HEAD requests as zero bytes and accepts explicit zero length', async () => {
    const getNoHeader = await readBoundedRequestBody(new Request('https://example.test/api/body'), 10);
    expect(getNoHeader).toMatchObject({ ok: true, bytesRead: 0 });
    const headNoHeader = await readBoundedRequestBody(
      new Request('https://example.test/api/body', { method: 'HEAD' }),
      10
    );
    expect(headNoHeader).toMatchObject({ ok: true, bytesRead: 0 });
    const zeroHeader = await readBoundedRequestBody(
      new Request('https://example.test/api/body', { headers: { 'Content-Length': '0' } }),
      10
    );
    expect(zeroHeader).toMatchObject({ ok: true, bytesRead: 0 });
  });

  it('retains the legacy Vercel empty-object fallback only when explicitly selected', async () => {
    const result = await readJsonRequestBody(streamingRequest([bytes('{bad')]).request, 10, {
      invalidJson: 'empty-object',
    });
    expect(result).toMatchObject({ ok: true, value: {} });
  });

  it('uses the documented bounded-read timeout by default', () => {
    expect(DEFAULT_BODY_READ_TIMEOUT_MS).toBe(15_000);
    expect(WORKSPACE_MAX_BODY_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe('body reader integration guard', () => {
  it('does not leave unbounded request-body readers in API route files', () => {
    const directRequestReaders = routeFiles(API_ROOT).flatMap((path) => {
      const text = readFileSync(path, 'utf8');
      return /\b(?:req|request)\s*\.\s*(?:json|text|formData|arrayBuffer|blob)\s*\(/.test(text)
        ? [path]
        : [];
    });
    expect(directRequestReaders).toEqual([]);
  });

  it('rejects an invalid configured limit rather than silently disabling the guard', () => {
    const req = new Request('https://example.test/api/body');
    expect(() => checkRequestBodySize(req, -1)).toThrow(/maxBytes/);
    expect(() => checkRequestBodySize(req, Number.MAX_SAFE_INTEGER + 1)).toThrow(/maxBytes/);
  });
});
