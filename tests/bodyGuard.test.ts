import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  checkRequestBodySize,
  DEFAULT_MAX_BODY_BYTES,
  WORKSPACE_MAX_BODY_BYTES,
  readRequestBodyWithLimit,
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

  it('enforces the actual size of chunked bodies without Content-Length', async () => {
    const req = new Request('http://localhost/api/agent', {
      method: 'POST',
      body: JSON.stringify({ prompt: 'x'.repeat(64) }),
    });
    const result = await readRequestBodyWithLimit(req, 32);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(413);
      expect(await result.response.json()).toMatchObject({
        error: 'payload-too-large', maxBytes: 32,
      });
    }
  });

  it('returns streamed content within the byte ceiling', async () => {
    const text = '{"prompt":"hello"}';
    const req = new Request('http://localhost/api/agent', { method: 'POST', body: text });
    const result = await readRequestBodyWithLimit(req, 64);
    expect(result).toMatchObject({ ok: true, text, receivedBytes: Buffer.byteLength(text) });
  });

  it('safely handles missing or empty content-length header', () => {
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
    });
    const result = checkRequestBodySize(req);
    expect(result.ok).toBe(true);
  });
});
