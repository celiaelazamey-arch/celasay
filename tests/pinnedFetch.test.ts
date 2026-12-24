import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  buildPinnedRequestOptions,
  createPinnedLookup,
  isPinnedAddressBlocked,
  nodeRequestToResponse,
  resolvePublicAddressesOnce,
  type PinnedAddress,
} from '../src/lib/ssrfGuard';

/**
 * G6 — IP-pinning transport proofs, fully offline:
 * (a) private/local/mapped answers are blocked;
 * (b) DNS is consulted exactly once — a record swapped after validation
 *     (rebinding) is never used, the pinned set answers every lookup;
 * (c) SNI/Host keep the original hostname;
 * plus socket-level adapter behavior over a real local HTTP server
 * (body round-trip, streaming, redirect:'error', abort).
 */

describe('isPinnedAddressBlocked — حظر الخاص والمحلي والمُحوَّل', () => {
  it('يحظر IPv4 الخاص والحلقي وlink-local وCGNAT والبث والتجريبي', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.5',
      '192.168.1.1',
      '172.16.0.1',
      '172.31.255.255',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '198.18.0.1',
      '2130706433',
      '0x7f000001',
      'not-an-ip',
    ];
    for (const ip of blocked) expect(isPinnedAddressBlocked(ip), ip).toBe(true);
  });

  it('يحظر IPv6 الحلقي والخاص وlink-local والبث والتوثيق وNAT64', () => {
    const blocked = ['::1', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1', '64:ff9b::a9fe:a9fe'];
    for (const ip of blocked) expect(isPinnedAddressBlocked(ip), ip).toBe(true);
  });

  it('يحظر صيغ IPv4-mapped/compatible إحكامًا في المسار المثبت', () => {
    expect(isPinnedAddressBlocked('::ffff:127.0.0.1')).toBe(true);
    expect(isPinnedAddressBlocked('::ffff:8.8.8.8')).toBe(true);
    expect(isPinnedAddressBlocked('::ffff:808:808')).toBe(true);
    expect(isPinnedAddressBlocked('::8.8.8.8')).toBe(true);
  });

  it('يسمح بالعناوين العامة الحقيقية', () => {
    const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111', '2001:4860:4860::8888'];
    for (const ip of allowed) expect(isPinnedAddressBlocked(ip), ip).toBe(false);
  });
});

describe('resolvePublicAddressesOnce + createPinnedLookup — تثبيت بلا إعادة حلّ', () => {
  it('يستشير DNS مرة واحدة ويرفض أي مجموعة فيها عنوان محظور', async () => {
    let calls = 0;
    const ok = await resolvePublicAddressesOnce('api.example.com', async () => {
      calls += 1;
      return [{ address: '93.184.216.34', family: 4 }];
    });
    expect(ok).toEqual([{ address: '93.184.216.34', family: 4 }]);
    expect(calls).toBe(1);

    await expect(
      resolvePublicAddressesOnce('sneaky.example.com', async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '169.254.169.254', family: 4 },
      ])
    ).rejects.toThrow('non-public');
  });

  it('سيناريو Rebinding: السجل المبدَّل بعد الفحص لا يُستشار أبدًا', async () => {
    let calls = 0;
    const flippingResolver = async () => {
      calls += 1;
      // First (validation-time) answer is public; any later answer is metadata.
      return calls === 1
        ? [{ address: '93.184.216.34', family: 4 }]
        : [{ address: '169.254.169.254', family: 4 }];
    };
    const pinned = await resolvePublicAddressesOnce('rebind.example.com', flippingResolver);
    const lookup = createPinnedLookup(pinned);

    // Simulate the socket layer asking repeatedly (retries, new connections):
    for (let i = 0; i < 3; i += 1) {
      const answer = await new Promise<{ address: string; family: number }>((resolve, reject) => {
        lookup('rebind.example.com', { all: true }, (err: NodeJS.ErrnoException | null, addresses?: unknown) => {
          if (err) reject(err);
          else resolve({ address: (addresses as { address: string }[])[0].address, family: 4 });
        });
      });
      expect(answer.address).toBe('93.184.216.34');
    }
    expect(calls).toBe(1);
  });

  it('lookup المثبت يصفّي حسب العائلة ويخطئ بلا مرشح', async () => {
    const addresses: PinnedAddress[] = [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ];
    const lookup = createPinnedLookup(addresses);
    const v6 = await new Promise<string>((resolve, reject) => {
      lookup('example.com', { family: 6 }, (err: NodeJS.ErrnoException | null, address?: unknown) =>
        err ? reject(err) : resolve(String(address))
      );
    });
    expect(v6).toBe('2606:4700:4700::1111');

    const err = await new Promise<Error | null>((resolve) => {
      const v6Only = createPinnedLookup([{ address: '2606:4700:4700::1111', family: 6 }]);
      v6Only('example.com', { family: 4 }, (e: NodeJS.ErrnoException | null) => resolve(e));
    });
    expect(err?.message).toContain('ENOTFOUND');
  });
});

describe('buildPinnedRequestOptions — حفظ SNI والـHost', () => {
  it('يُبقي اسم النطاق الأصلي لـSNI وHost والمسار والمنفذ', () => {
    const url = new URL('https://api.example.com:443/v1/chat/completions?x=1');
    const options = buildPinnedRequestOptions(url, [{ address: '93.184.216.34', family: 4 }]);
    expect(options.servername).toBe('api.example.com');
    expect(options.hostname).toBe('api.example.com');
    expect(options.port).toBe(443);
    expect(options.path).toBe('/v1/chat/completions?x=1');
    expect(options.headers).toMatchObject({ host: 'api.example.com' });
    expect(typeof options.lookup).toBe('function');
  });
});

describe('nodeRequestToResponse — محول المقبس فوق خادم محلي حقيقي', () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = undefined;
    }
  });

  async function start(handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void) {
    server = createServer(handler);
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const { port } = (server.address() as AddressInfo);
    return port;
  }

  it('GET: الحالة والنص يعبران كما هما', async () => {
    const port = await start((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('hello-pinned');
    });
    const res = await nodeRequestToResponse('http', { hostname: '127.0.0.1', port, path: '/' });
    expect(res.status).toBe(200);
    await expect(res.text()).resolves.toBe('hello-pinned');
  });

  it('POST: الجسم يُرسل حرفيًا والرد يُقرأ', async () => {
    const port = await start((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ echoed: Buffer.concat(chunks).toString('utf8') }));
      });
    });
    const payload = JSON.stringify({ model: 'm', messages: [] });
    const res = await nodeRequestToResponse(
      'http',
      { hostname: '127.0.0.1', port, path: '/v1/chat/completions', method: 'POST', headers: { 'content-type': 'application/json' } },
      Buffer.from(payload)
    );
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({ echoed: payload });
  });

  it("redirect: 'error' يرفض الاستجابات 3xx مع Location", async () => {
    const port = await start((_req, res) => {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    });
    await expect(
      nodeRequestToResponse('http', { hostname: '127.0.0.1', port, path: '/' }, undefined, {
        redirectError: true,
      })
    ).rejects.toThrow(TypeError);
  });

  it('البث: جسم القطع يُقرأ عبر getReader كما في مسار SSE', async () => {
    const port = await start((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: first\n\n');
      setTimeout(() => res.end('data: [DONE]\n\n'), 20);
    });
    const res = await nodeRequestToResponse('http', { hostname: '127.0.0.1', port, path: '/' });
    const reader = res.body?.getReader();
    expect(reader).toBeDefined();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader!.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    expect(text).toContain('data: first');
    expect(text).toContain('[DONE]');
  });

  it('الإجهاض: signal يُجهض الطلب المعلق', async () => {
    const port = await start(() => {
      // never respond
    });
    const controller = new AbortController();
    const pending = nodeRequestToResponse(
      'http',
      { hostname: '127.0.0.1', port, path: '/' },
      undefined,
      { signal: controller.signal }
    );
    setTimeout(() => controller.abort(), 30);
    await expect(pending).rejects.toBeTruthy();
  });
});
