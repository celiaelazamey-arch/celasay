import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const quotaMocks = vi.hoisted(() => ({
  beginAgentQuota: vi.fn(),
  settleAgentQuota: vi.fn(),
}));

vi.mock('@/lib/agentQuota', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agentQuota')>();
  return {
    ...actual,
    beginAgentQuota: quotaMocks.beginAgentQuota,
    settleAgentQuota: quotaMocks.settleAgentQuota,
  };
});

import { POST as agentPost } from '@/app/api/agent/route';
import * as requireAuth from '@/lib/requireAuth';

const USER = '00000000-0000-4000-8000-000000000001';
let ipSequence = 1;

function request(signal?: AbortSignal, overrides: Record<string, unknown> = {}): NextRequest {
  const ip = `10.120.${Math.floor(ipSequence / 250)}.${(ipSequence++ % 250) + 1}`;
  return new NextRequest('https://celasay.vercel.app/api/agent', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
    signal,
    body: JSON.stringify({
      prompt: 'build a page with several words so the stream remains active',
      lang: 'en',
      mode: 'direct',
      stream: true,
      apiSettings: { provider: 'builtin', apiKey: '', baseUrl: '', customModel: '' },
      files: [],
      ...overrides,
    }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  quotaMocks.beginAgentQuota.mockResolvedValue({
    ok: true,
    pending: { userId: USER, requestId: 'quota-request-1' },
  });
  quotaMocks.settleAgentQuota.mockResolvedValue('kept');
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: USER },
    applyCookies: <T extends Response>(res: T): T => res,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('agent SSE quota settlement', () => {
  it('does not emit a stale retry hint for a cumulative quota denial', async () => {
    quotaMocks.beginAgentQuota.mockResolvedValue({
      ok: false,
      denial: { status: 429, error: 'quota_exceeded', retryAfterSec: 3600 },
    });

    const response = await agentPost(request());

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBeNull();
    expect(await response.json()).toEqual({ ok: false, error: 'quota_exceeded' });
  });

  it('does not settle the reservation when the initial 200 response is created', async () => {
    const response = await agentPost(request());

    expect(quotaMocks.settleAgentQuota).not.toHaveBeenCalled();

    await response.text();
    expect(quotaMocks.settleAgentQuota).toHaveBeenCalledTimes(1);
    expect(quotaMocks.settleAgentQuota.mock.calls[0]?.[1]).toBe(200);
  });

  it('releases the reservation when the stream is aborted', async () => {
    const controller = new AbortController();
    const response = await agentPost(request(controller.signal));
    controller.abort();
    await response.text().catch(() => undefined);

    expect(quotaMocks.settleAgentQuota).toHaveBeenCalledTimes(1);
    expect(quotaMocks.settleAgentQuota.mock.calls[0]?.[1]).toBe(500);
  });

  it('refunds when the provider fails and the stream falls back to builtin', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('provider unavailable'))
    );
    const response = await agentPost(
      request(undefined, {
        mode: 'agent',
        apiSettings: { provider: 'openai', apiKey: 'sk-test', baseUrl: '', customModel: '' },
      })
    );
    await response.text();

    expect(quotaMocks.settleAgentQuota).toHaveBeenCalledTimes(1);
    expect(quotaMocks.settleAgentQuota.mock.calls[0]?.[1]).toBe(500);
  });

  it('keeps the charge when the client aborts after provider tokens', async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    let upstreamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(streamController) {
            upstreamController = streamController;
            streamController.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: 'provider token' } }] })}\n\n`
              )
            );
          },
        });
        init?.signal?.addEventListener(
          'abort',
          () => {
            try {
              upstreamController?.close();
            } catch {
              // The upstream stream may already be closed.
            }
          },
          { once: true }
        );
        return Promise.resolve(new Response(body, { status: 200 }));
      })
    );

    const response = await agentPost(
      request(controller.signal, {
        mode: 'direct',
        apiSettings: { provider: 'openai', apiKey: 'sk-test', baseUrl: '', customModel: '' },
      })
    );
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let received = '';
    while (!received.includes('event: chunk')) {
      const { done, value } = await reader.read();
      if (done) throw new Error('stream ended before the provider token arrived');
      received += decoder.decode(value, { stream: true });
    }
    expect(received).toContain('provider token');

    controller.abort();
    while (!(await reader.read()).done) {
      // Drain the closed client stream.
    }
    await vi.waitFor(() => expect(quotaMocks.settleAgentQuota).toHaveBeenCalledTimes(1));
    expect(quotaMocks.settleAgentQuota.mock.calls[0]?.[1]).toBe(200);
  });
});
