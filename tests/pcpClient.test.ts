import { describe, expect, it, vi } from 'vitest';
import { fetchPcpEntry, parsePcpEntryText, type FetchPcpEntryOptions } from '@/lib/pcp/client';

const ENTRY = [
  'PCP: 0.5 | NBL: 0.1',
  'MODULES: core.read core.next std.note',
  'MODULES: std.note lp.discovery',
  'LIMITS: max_url_bytes=2000 max_batch_ops=10',
  'STATE: v42 | UTC: 2026-12-20T09:00:00Z',
  'NEXT std.note: https://node.example/pcp/0.5/xxx/list/notes',
].join('\n');

const passThrough = async (raw: string) => ({ url: new URL(raw) });

describe('PCP entry parsing (spec §3)', () => {
  it('merges MODULES across lines and dedupes', () => {
    const parsed = parsePcpEntryText(ENTRY);
    expect(parsed.version).toBe('0.5');
    expect(parsed.modules).toEqual(['core.read', 'core.next', 'std.note', 'lp.discovery']);
    expect(parsed.limits).toEqual({ max_url_bytes: '2000', max_batch_ops: '10' });
    expect(parsed.stateLine).toContain('v42');
    expect(parsed.nextLines).toHaveLength(1);
  });
});

describe('PCP client fetch guard', () => {
  it('fetches a public HTTPS entry once, following no redirects', async () => {
    const fetchImpl = vi.fn(async () => new Response(ENTRY, { status: 200 }));
    const { entry } = await fetchPcpEntry('https://node.example/pcp/0.5/abc', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      validateUrl: passThrough,
    });
    expect(entry.version).toBe('0.5');
    expect(entry.modules).toContain('lp.discovery');
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe('error');
    expect(init.method).toBe('GET');
  });

  it('refuses plain HTTP and metadata addresses before any fetch (real guard)', async () => {
    const fetchImpl = vi.fn(async () => new Response(ENTRY, { status: 200 }));
    await expect(
      fetchPcpEntry('http://node.example/pcp/0.5/abc', { fetchImpl: fetchImpl as unknown as typeof fetch })
    ).rejects.toThrow(/HTTPS/);
    await expect(
      fetchPcpEntry('https://169.254.169.254/pcp/0.5/abc', { fetchImpl: fetchImpl as unknown as typeof fetch })
    ).rejects.toThrow();
    await expect(
      fetchPcpEntry('https://10.0.0.5/pcp/0.5/abc', { fetchImpl: fetchImpl as unknown as typeof fetch })
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects a non-PCP page instead of trusting it', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>hello</html>', { status: 200 }));
    await expect(
      fetchPcpEntry('https://node.example/pcp/0.5/abc', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        validateUrl: passThrough,
      })
    ).rejects.toThrow(/not-a-pcp-entry/);
  });

  it('routes through the injected pinned transport with redirect refused by default', async () => {
    const transport = vi.fn(async () => new Response(ENTRY, { status: 200 }));
    const fetchImpl = vi.fn(async () => new Response('must-not-be-used', { status: 200 }));
    const { entry } = await fetchPcpEntry('https://node.example/pcp/0.5/abc', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      transport: transport as unknown as NonNullable<FetchPcpEntryOptions['transport']>,
      validateUrl: passThrough,
    });
    expect(entry.version).toBe('0.5');
    expect(transport).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
    const init = (transport.mock.calls[0] as unknown as [URL, { redirect?: string; method?: string }])[1];
    expect(init.redirect).toBe('error');
    expect(init.method).toBe('GET');
  });

  it('fails on upstream errors and oversized bodies', async () => {
    const failing = vi.fn(async () => new Response('nope', { status: 503 }));
    await expect(
      fetchPcpEntry('https://node.example/pcp/0.5/abc', {
        fetchImpl: failing as unknown as typeof fetch,
        validateUrl: passThrough,
      })
    ).rejects.toThrow(/upstream-503/);

    const huge = vi.fn(async () => new Response('x'.repeat(5000), { status: 200 }));
    await expect(
      fetchPcpEntry('https://node.example/pcp/0.5/abc', {
        fetchImpl: huge as unknown as typeof fetch,
        validateUrl: passThrough,
        maxBytes: 100,
      })
    ).rejects.toThrow(/too-large/);
  });
});
