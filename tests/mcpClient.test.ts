import { describe, expect, it } from 'vitest';

import {
  createMcpClient,
  isMcpClientEnabled,
  McpClient,
  McpDisabledError,
  McpNotAllowedError,
  McpProtocolError,
  McpSsrfError,
  McpTimeoutError,
  McpTransportError,
  type McpClientConfig,
  type StdioProcessLike,
} from '@/lib/cells/mcpClient';

/**
 * عميل MCP الحقيقي: JSON-RPC 2.0 فوق HTTP/SSE وstdio، علم مغلق
 * افتراضيًا، قائمة بيضاء فاشلة-الإغلاق قبل أي إدخال/إخراج، مهلات
 * بـ AbortController، وحماية SSRF عبر حارس المستودع القائم.
 * كل النقل هنا وهمي محقون — صفر شبكة وصفر عمليات حقيقية.
 */

const ON = { FF_MCP_CLIENT: 'on' };
const PUBLIC_URL = 'https://93.184.216.34/mcp';

type FetchCall = { url: string; init: RequestInit };
type MethodHandler = (message: { id?: number; method?: string; params?: unknown }) => Response;

function mockFetch(handler: MethodHandler): { fetchFn: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchFn = (async (input: unknown, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    const body = JSON.parse(String(init?.body ?? '{}')) as { id?: number; method?: string; params?: unknown };
    return handler(body);
  }) as typeof fetch;
  return { fetchFn, calls };
}

function jsonResponse(message: { id?: number; method?: string }, result: unknown, session = false): Response {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id: message.id, result }),
    {
      status: 200,
      headers: {
        'content-type': 'application/json',
        ...(session ? { 'mcp-session-id': 'sess-1' } : {}),
      },
    }
  );
}

function standardHandler(message: { id?: number; method?: string }): Response {
  switch (message.method) {
    case 'initialize':
      return jsonResponse(
        message,
        {
          protocolVersion: '2025-03-26',
          serverInfo: { name: 'mock-mcp', version: '1.2.3' },
          capabilities: { tools: {} },
        },
        true
      );
    case 'notifications/initialized':
      return new Response(null, { status: 202 });
    case 'tools/list':
      return jsonResponse(message, {
        tools: [
          { name: 'allowed_tool', description: 'ok', inputSchema: { type: 'object' } },
          { name: 'secret_tool', description: 'must be filtered' },
        ],
      });
    case 'tools/call':
      return jsonResponse(message, { content: [{ type: 'text', text: 'done' }] });
    default:
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'method not found' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
  }
}

const httpConfig = (overrides: Partial<McpClientConfig> = {}): McpClientConfig => ({
  server: { kind: 'http', url: PUBLIC_URL },
  allowlist: ['allowed_tool'],
  ...overrides,
});

describe('علم التفعيل FF_MCP_CLIENT', () => {
  it('on وحده يفعّل بعد التقليم وانخفاض الحالة', () => {
    expect(isMcpClientEnabled({})).toBe(false);
    expect(isMcpClientEnabled({ FF_MCP_CLIENT: 'on' })).toBe(true);
    expect(isMcpClientEnabled({ FF_MCP_CLIENT: ' ON ' })).toBe(true);
    expect(isMcpClientEnabled({ FF_MCP_CLIENT: 'true' })).toBe(false);
  });

  it('المصنع يعيد null عند الإطفاء، والعميل المباشر يرفض قبل أي إدخال/إخراج', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    expect(createMcpClient(httpConfig({ fetchFn }), {})).toBeNull();
    const client = new McpClient(httpConfig({ fetchFn }), {});
    await expect(client.initialize()).rejects.toBeInstanceOf(McpDisabledError);
    await expect(client.listTools()).rejects.toBeInstanceOf(McpDisabledError);
    expect(calls).toHaveLength(0);
  });
});

describe('ناقل HTTP — مصافحة وقائمة ونداء وجلسة', () => {
  it('initialize ثم initialized ثم tools/list مصفّاة بالقائمة البيضاء', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    const client = new McpClient(httpConfig({ fetchFn }), ON);
    const init = await client.initialize();
    expect(init.protocolVersion).toBe('2025-03-26');
    expect(init.serverInfo).toEqual({ name: 'mock-mcp', version: '1.2.3' });
    const tools = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['allowed_tool']);
    const methods = calls.map((c) => (JSON.parse(String(c.init.body)) as { method: string }).method);
    expect(methods).toEqual(['initialize', 'notifications/initialized', 'tools/list']);
    // redirect حظر صريح على كل طلب.
    for (const call of calls) expect(call.init.redirect).toBe('error');
  });

  it('نداء مسموح يمر مع ترويسة الجلسة الملتقطة من المصافحة', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    const client = new McpClient(httpConfig({ fetchFn }), ON);
    const result = await client.callTool('allowed_tool', { q: 'x' });
    expect(result).toEqual({ content: [{ type: 'text', text: 'done' }] });
    const callInit = calls[calls.length - 1]?.init;
    expect((callInit?.headers as Record<string, string>)['mcp-session-id']).toBe('sess-1');
    const sentBody = JSON.parse(String(callInit?.body)) as { params: unknown };
    expect(sentBody.params).toEqual({ name: 'allowed_tool', arguments: { q: 'x' } });
  });

  it('أداة خارج القائمة تُرفض قبل أي إدخال/إخراج (حتى قبل المصافحة)', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    const client = new McpClient(httpConfig({ fetchFn }), ON);
    await expect(client.callTool('secret_tool')).rejects.toBeInstanceOf(McpNotAllowedError);
    expect(calls).toHaveLength(0);
  });

  it('قائمة فارغة = رفض الكل فاشل-الإغلاق', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    const client = new McpClient(httpConfig({ fetchFn, allowlist: [] }), ON);
    await expect(client.callTool('allowed_tool')).rejects.toBeInstanceOf(McpNotAllowedError);
    expect(calls).toHaveLength(0);
    await expect(client.listTools()).resolves.toEqual([]);
  });

  it('رد SSE يلتقط الرسالة المطابقة للمعرف ويتجاوز الإشعارات', async () => {
    const { fetchFn } = mockFetch((message) => {
      if (message.method === 'tools/call') {
        const body = [
          ': keepalive',
          'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
          '',
          `data: ${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { via: 'sse' } })}`,
          '',
        ].join('\n');
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return standardHandler(message);
    });
    const client = new McpClient(httpConfig({ fetchFn }), ON);
    await expect(client.callTool('allowed_tool')).resolves.toEqual({ via: 'sse' });
  });

  it('خطأ JSON-RPC من الخادم يظهر كـ McpProtocolError برمزه ورسالته', async () => {
    const { fetchFn } = mockFetch((message) => {
      if (message.method === 'tools/call') {
        return new Response(
          JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'bad params' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return standardHandler(message);
    });
    const client = new McpClient(httpConfig({ fetchFn }), ON);
    await expect(client.callTool('allowed_tool')).rejects.toThrowError(/-32602: bad params/);
  });

  it('مهلة الطلب تُجهض فعليًا وتتحول إلى McpTimeoutError', async () => {
    const hangingFetch = (async (_input: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string };
      if (body.method === 'tools/call') {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      }
      return standardHandler(body as { id?: number; method?: string });
    }) as typeof fetch;
    const client = new McpClient(httpConfig({ fetchFn: hangingFetch, timeoutMs: 25 }), ON);
    await expect(client.callTool('allowed_tool')).rejects.toBeInstanceOf(McpTimeoutError);
  });

  it('مهلة خارج النطاق المسموح تُرفض عند البناء', () => {
    expect(() => new McpClient(httpConfig({ timeoutMs: 999_999 }), ON)).toThrow(RangeError);
    expect(() => new McpClient(httpConfig({ timeoutMs: 0 }), ON)).toThrow(RangeError);
  });
});

describe('حماية SSRF على العناوين البعيدة', () => {
  it('عنوان خاص ونفق HTTP صريح مرفوضان قبل أي جلب (الافتراضي)', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    const privateClient = new McpClient(
      httpConfig({ fetchFn, server: { kind: 'http', url: 'http://192.168.1.10:8080/mcp' } }),
      ON
    );
    await expect(privateClient.initialize()).rejects.toBeInstanceOf(McpSsrfError);
    const credentialClient = new McpClient(
      httpConfig({ fetchFn, server: { kind: 'http', url: 'https://user:pass@93.184.216.34/mcp' } }),
      ON
    );
    await expect(credentialClient.initialize()).rejects.toBeInstanceOf(McpSsrfError);
    expect(calls).toHaveLength(0);
  });

  it('allowPrivateHosts يفتح التطوير المحلي صراحةً فقط', async () => {
    const { fetchFn, calls } = mockFetch(standardHandler);
    const client = new McpClient(
      httpConfig({
        fetchFn,
        allowPrivateHosts: true,
        server: { kind: 'http', url: 'http://127.0.0.1:8080/mcp' },
      }),
      ON
    );
    await expect(client.initialize()).resolves.toMatchObject({ protocolVersion: '2025-03-26' });
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe('ناقل stdio — عملية وهمية محقونة', () => {
  function fakeStdio(): { spawner: (cmd: string, args: string[]) => StdioProcessLike; writes: string[] } {
    const writes: string[] = [];
    const callbacks = new Set<(line: string) => void>();
    const proc: StdioProcessLike = {
      write: (data) => {
        writes.push(data);
        const message = JSON.parse(data) as { id?: number; method?: string };
        if (typeof message.id !== 'number') return;
        let result: unknown;
        if (message.method === 'initialize') result = { protocolVersion: '2025-03-26', serverInfo: { name: 'stdio-mock', version: '0' } };
        else if (message.method === 'tools/list') result = { tools: [{ name: 'allowed_tool' }, { name: 'nope' }] };
        else result = { via: 'stdio' };
        queueMicrotask(() => {
          const line = JSON.stringify({ jsonrpc: '2.0', id: message.id, result });
          for (const cb of callbacks) cb(line);
        });
      },
      onLine: (callback) => {
        callbacks.add(callback);
      },
      close: () => {},
    };
    return { spawner: () => proc, writes };
  }

  it('مصافحة وقائمة مصفّاة ونداء عبر خطوط stdio', async () => {
    const { spawner } = fakeStdio();
    const client = new McpClient(
      {
        server: { kind: 'stdio', command: 'mock-mcp-server', args: ['--x'] },
        allowlist: ['allowed_tool'],
        stdioSpawner: spawner,
      },
      ON
    );
    await expect(client.listTools()).resolves.toEqual([{ name: 'allowed_tool' }]);
    await expect(client.callTool('allowed_tool', { a: 1 })).resolves.toEqual({ via: 'stdio' });
  });

  it('حظر الأداة يحدث قبل أي كتابة على stdio', async () => {
    const { spawner, writes } = fakeStdio();
    const client = new McpClient(
      {
        server: { kind: 'stdio', command: 'mock-mcp-server' },
        allowlist: ['allowed_tool'],
        stdioSpawner: spawner,
      },
      ON
    );
    await expect(client.callTool('nope')).rejects.toBeInstanceOf(McpNotAllowedError);
    expect(writes).toHaveLength(0);
    // stdio بلا مُنشئ محقون = رفض صريح (لا مُنشئ افتراضي داخل التطبيق).
    const unspawned = new McpClient(
      { server: { kind: 'stdio', command: 'mock-mcp-server' }, allowlist: ['allowed_tool'] },
      ON
    );
    await expect(unspawned.listTools()).rejects.toBeInstanceOf(McpTransportError);
  });
});
