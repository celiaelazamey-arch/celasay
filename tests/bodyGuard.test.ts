import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  checkRequestBodySize,
  DEFAULT_MAX_BODY_BYTES,
  WORKSPACE_MAX_BODY_BYTES,
  readJsonBodyWithLimit,
} from '@/lib/bodyGuard';

describe('Edge Request Body Size Guard (DoS & Resource Exhaustion Protection)', () => {
  it('allows requests within normal limits', () => {
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      headers: {
        'content-length': '5000',
      },
    });
    const result = checkRequestBodySize(req, DEFAULT_MAX_BODY_BYTES);
    expect(result.ok).toBe(true);
    expect(result.contentLength).toBe(5000);
    expect(result.response).toBeUndefined();
  });

  it('allows workspace uploads within extended 10MB limit', () => {
    const fiveMb = 5 * 1024 * 1024;
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      headers: {
        'content-length': String(fiveMb),
      },
    });
    const result = checkRequestBodySize(req, WORKSPACE_MAX_BODY_BYTES);
    expect(result.ok).toBe(true);
    expect(result.contentLength).toBe(fiveMb);
  });

  it('rejects oversized payloads with 413 Payload Too Large and Retry-After header', async () => {
    const twelveMb = 12 * 1024 * 1024;
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      headers: {
        'content-length': String(twelveMb),
      },
    });
    const result = checkRequestBodySize(req, WORKSPACE_MAX_BODY_BYTES);
    expect(result.ok).toBe(false);
    expect(result.response).toBeDefined();
    expect(result.response?.status).toBe(413);
    expect(result.response?.headers.get('Retry-After')).toBe('5');
    const body = await result.response?.json();
    expect(body?.error).toBe('payload-too-large');
    expect(body?.maxBytes).toBe(WORKSPACE_MAX_BODY_BYTES);
    expect(body?.receivedBytes).toBe(twelveMb);
  });

  it('treats missing Content-Length as unknown at preflight, not as proof of a small body', () => {
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
    });
    const result = checkRequestBodySize(req);
    expect(result.ok).toBe(true);
  });

  it('rejects an oversized actual body when Content-Length is absent', async () => {
    const body = JSON.stringify({ value: 'x'.repeat(100) });
    const req = new NextRequest('http://localhost/api/agent', { method: 'POST', body });
    expect(req.headers.has('content-length')).toBe(false);

    const result = await readJsonBodyWithLimit(req, 32);
    expect(result).toEqual({ ok: false, reason: 'payload-too-large', maxBytes: 32 });
  });

  it('counts actual bytes when Content-Length understates the body', async () => {
    const body = JSON.stringify({ value: 'y'.repeat(80) });
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      headers: { 'content-length': '1' },
      body,
    });

    const result = await readJsonBodyWithLimit(req, 24);
    expect(result).toEqual({ ok: false, reason: 'payload-too-large', maxBytes: 24 });
  });

  it('counts split stream chunks and accepts a valid body exactly at the byte limit', async () => {
    const bytes = new TextEncoder().encode('{"ok":true}');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 4));
        controller.enqueue(new Uint8Array());
        controller.enqueue(bytes.slice(4));
        controller.close();
      },
    });
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);

    const result = await readJsonBodyWithLimit(req, bytes.byteLength);
    expect(result).toEqual({ ok: true, body: { ok: true } });
  });

  it('decodes valid UTF-8 correctly when a multibyte character is split across chunks', async () => {
    const bytes = new TextEncoder().encode('{"text":"مرحبا 🌙"}');
    const splitAt = bytes.indexOf(0xd9) + 1;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, splitAt));
        controller.enqueue(bytes.slice(splitAt));
        controller.close();
      },
    });
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);

    const result = await readJsonBodyWithLimit(req, bytes.byteLength);
    expect(result).toEqual({ ok: true, body: { text: 'مرحبا 🌙' } });
  });

  it('preserves Request.json() replacement behavior for malformed UTF-8 inside JSON strings', async () => {
    const prefix = new TextEncoder().encode('{"text":"');
    const suffix = new TextEncoder().encode('"}');
    const raw = new Uint8Array(prefix.byteLength + 2 + suffix.byteLength);
    raw.set(prefix);
    raw.set([0xc3, 0x28], prefix.byteLength);
    raw.set(suffix, prefix.byteLength + 2);
    const reference = await new Request('http://localhost/api/agent', {
      method: 'POST',
      body: new Uint8Array(raw),
    }).json();
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      body: new Uint8Array(raw),
    });

    const result = await readJsonBodyWithLimit(req, raw.byteLength);
    expect(reference).toEqual({ text: '�(' });
    expect(result).toEqual({ ok: true, body: reference });
  });

  it('rejects a multi-chunk body as soon as actual bytes cross the cap', async () => {
    const bytes = new TextEncoder().encode('{"ok":true}');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 5));
        controller.enqueue(bytes.slice(5));
        controller.close();
      },
    });
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);

    const result = await readJsonBodyWithLimit(req, bytes.byteLength - 1);
    expect(result).toEqual({ ok: false, reason: 'payload-too-large', maxBytes: bytes.byteLength - 1 });
  });

  it('returns the size rejection even when stream cancellation never settles', async () => {
    let cancelCalled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([123, 125, 32, 32]));
      },
      cancel() {
        cancelCalled = true;
        return new Promise<void>(() => {});
      },
    });
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        readJsonBodyWithLimit(req, 2),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('cancel blocked the 413 response')), 200);
        }),
      ]);
      expect(result).toEqual({ ok: false, reason: 'payload-too-large', maxBytes: 2 });
      expect(cancelCalled).toBe(true);
    } finally {
      if (timer) clearTimeout(timer);
    }
  });

  it('returns a parse error for invalid JSON after enforcing the byte cap', async () => {
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      body: '{invalid}',
    });

    const result = await readJsonBodyWithLimit(req, 32);
    expect(result).toEqual({ ok: false, reason: 'invalid-json', maxBytes: 32 });
  });
});
