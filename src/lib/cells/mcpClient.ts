/**
 * عميل MCP حقيقي (JSON-RPC 2.0) — المرحلة التالية بعد موجات DeepGraph.
 *
 * يكمل لا يستبدل: سطح الخادم المحلي في `./mcp.ts` (أدوات `arabic_*`
 * التي تنفذها `arabicCell` داخل العملية ويعتمد عليها المحرك وPCP)
 * يبقى حرفيًا كما هو؛ هذا العميل هو الاتجاه المعاكس — celasay
 * مستهلكًا لخوادم MCP خارجية (محلية عبر stdio أو بعيدة عبر
 * Streamable HTTP/SSE) بقواعد صارمة:
 *
 * - **علم مغلق افتراضيًا:** `FF_MCP_CLIENT=on` حرفيًا وحده يفعّل؛
 *   `createMcpClient` يعيد `null` عند الإطفاء، وأي استعمال مباشر
 *   للعميل عند الإطفاء يرفض بـ`McpDisabledError` قبل أي إدخال/إخراج.
 * - **قائمة بيضاء صارمة فاشلة-الإغلاق:** قائمة فارغة = لا أداة
 *   مسموحة. النداء لأداة غير مدرجة يُرفض قبل أي كتابة على الناقل،
 *   و`tools/list` يُصفّى على القائمة دائمًا.
 * - **مهلات إلزامية:** كل طلب بمهلة (`timeoutMs`، افتراضي 10s)
 *   عبر `AbortController`؛ الانتهاء = `McpTimeoutError` مع إلغاء
 *   فعلي على الناقلين معًا.
 * - **SSRF بالحارس القائم:** الروابط البعيدة تمر بـ
 *   `assertPublicHttpsBaseUrl` من `ssrfGuard` (HTTPS وحده، بلا
 *   بيانات اعتماد مضمنة، DNS كله عمومي) وتُنفَّذ عبر
 *   `pinnedHttpsFetch` المثبِّت للعناوين، مع `redirect: 'error'`.
 *   تجاوز الحارس (`allowPrivateHosts`) خيار تطوير صريح موثق ولا
 *   يُفعَّل في الإنتاج.
 * - **خادم-فقط:** الوحدة تستورد حارسًا عقديًا عبر `node:*` ضمنيًا
 *   (العميل بطبيعته عملية خادم؛ stdio مستحيل في المتصفح أصلًا)،
 *   لذا لا تُعاد تصديرها من برميل `cells/index.ts`. وناقل stdio
 *   يعمل بمُنشئ عملية محقون حصرًا: لا مُنشئ افتراضيًا داخل التطبيق
 *   احترامًا لحارس الأنماط الخطرة في المستودع (يبقى صفرَ استيرادٍ
 *   لعمليات النظام في `src/`)؛ غياب المُنشئ رفضٌ صريح لا صامت.
 *
 * حدود معلنة: ناقل HTTP يتبع Streamable HTTP بطلبات POST
 * (ردٌّ JSON أو بث SSE على الطلب نفسه) مع تتبع `Mcp-Session-Id`؛
 * قناة GET المستقلة للإشعارات الخادمية غير مدعومة بعد.
 */

import { assertPublicHttpsBaseUrl, pinnedHttpsFetch } from '@/lib/ssrfGuard';

export const MCP_CLIENT_FLAG_ENV = 'FF_MCP_CLIENT';
export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const DEFAULT_MCP_TIMEOUT_MS = 10_000;
const MAX_MCP_TIMEOUT_MS = 120_000;

/** مفعّل فقط بالقيمة الحرفية `on` — مطفأ افتراضيًا (نمط أعلام FF_). */
export function isMcpClientEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return (env.FF_MCP_CLIENT || '').trim().toLowerCase() === 'on';
}

export class McpClientError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}
export class McpDisabledError extends McpClientError {
  constructor() {
    super('mcp-disabled', 'MCP client is disabled (FF_MCP_CLIENT is not "on")');
  }
}
export class McpNotAllowedError extends McpClientError {
  constructor(tool: string) {
    super('mcp-tool-not-allowlisted', `MCP tool "${tool}" is not in the allowlist`);
  }
}
export class McpTimeoutError extends McpClientError {
  constructor(timeoutMs: number) {
    super('mcp-timeout', `MCP request timed out after ${timeoutMs}ms`);
  }
}
export class McpProtocolError extends McpClientError {
  constructor(message: string) {
    super('mcp-protocol-error', message);
  }
}
export class McpTransportError extends McpClientError {
  constructor(message: string) {
    super('mcp-transport-error', message);
  }
}
export class McpSsrfError extends McpClientError {
  constructor(message: string) {
    super('mcp-ssrf-rejected', message);
  }
}

export type McpServerConfig =
  | { kind: 'http'; url: string; headers?: Record<string, string> }
  | { kind: 'stdio'; command: string; args?: string[] };

/** عملية stdio مجردة (حقن للاختبار أو مصنع العقدة الافتراضي). */
export interface StdioProcessLike {
  write(data: string): void;
  onLine(callback: (line: string) => void): void;
  close(): void;
}
export type StdioSpawner = (command: string, args: string[]) => StdioProcessLike;

export interface McpClientConfig {
  server: McpServerConfig;
  /** قائمة الأدوات المسموحة — فارغة تعني رفض الكل (فاشل-الإغلاق). */
  allowlist: string[];
  timeoutMs?: number;
  /**
   * تجاوز حارس SSRF للعناوين الخاصة (تطوير محلي فقط، موثق).
   * الافتراضي `false`: HTTPS عمومي فقط عبر الحارس القائم.
   */
  allowPrivateHosts?: boolean;
  /** حقن جلب للاختبار؛ عند غيابه يُستخدم الناقل المثبَّت الافتراضي. */
  fetchFn?: typeof fetch;
  /** مخصص تحقق من العنوان للاختبار؛ الافتراضي حارس `ssrfGuard`. */
  validateUrl?: (url: string) => Promise<void>;
  /** مُنشئ عملية stdio — إلزامي لنوع stdio (لا افتراضي مدمج). */
  stdioSpawner?: StdioSpawner;
  clientInfo?: { name: string; version: string };
}

export interface McpRemoteTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface McpInitializeResult {
  protocolVersion: string;
  serverInfo?: { name: string; version: string };
  capabilities?: unknown;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: unknown;
}
interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}
interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

interface McpTransport {
  send(message: JsonRpcRequest): Promise<JsonRpcResponse>;
  notify(message: JsonRpcNotification): Promise<void>;
  cancel(id: number): void;
  close(): Promise<void> | void;
}

function parseSseDataMessages(text: string): JsonRpcResponse[] {
  const messages: JsonRpcResponse[] = [];
  let dataLines: string[] = [];
  const flush = () => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n');
    dataLines = [];
    try {
      messages.push(JSON.parse(payload) as JsonRpcResponse);
    } catch {
      // حدث SSE غير JSON (تعليقات/keep-alive) يُتجاوز صراحةً.
    }
  };
  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine === '') flush();
    else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim());
  }
  flush();
  return messages;
}

class HttpSseTransport implements McpTransport {
  private sessionId: string | null = null;
  private readonly inflight = new Map<number, AbortController>();

  constructor(private readonly config: McpClientConfig & { timeoutMs: number }) {}

  private async assertUrlAllowed(): Promise<void> {
    const server = this.config.server;
    if (server.kind !== 'http') return;
    let parsed: URL;
    try {
      parsed = new URL(server.url);
    } catch {
      throw new McpSsrfError('MCP server URL is not a valid URL');
    }
    if (parsed.username || parsed.password) {
      throw new McpSsrfError('MCP server URL must not contain credentials');
    }
    if (this.config.allowPrivateHosts) {
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new McpSsrfError('MCP server URL must use http(s)');
      }
      return;
    }
    if (parsed.protocol !== 'https:') {
      throw new McpSsrfError('MCP server URL must use HTTPS (or set allowPrivateHosts for local development)');
    }
    const validate =
      this.config.validateUrl ??
      (async (url: string) => {
        await assertPublicHttpsBaseUrl(url);
      });
    try {
      await validate(server.url);
    } catch (error) {
      if (error instanceof McpSsrfError) throw error;
      throw new McpSsrfError(
        `MCP server URL rejected by SSRF guard: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  private async post(message: JsonRpcRequest | JsonRpcNotification): Promise<Response> {
    const server = this.config.server;
    if (server.kind !== 'http') throw new McpTransportError('HTTP transport used for a stdio server');
    await this.assertUrlAllowed();
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(server.headers ?? {}),
    };
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;
    const init: RequestInit = {
      method: 'POST',
      headers,
      body: JSON.stringify(message),
      redirect: 'error',
    };
    const isRequest = 'id' in message;
    const controller = isRequest ? new AbortController() : null;
    if (controller && isRequest) {
      this.inflight.set(message.id, controller);
      init.signal = controller.signal;
    }
    try {
      if (this.config.fetchFn) return await this.config.fetchFn(server.url, init);
      if (this.config.allowPrivateHosts) return await fetch(server.url, init);
      return await pinnedHttpsFetch(server.url, {
        method: 'POST',
        headers,
        body: init.body as string,
        redirect: 'error',
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (controller && isRequest) this.inflight.delete(message.id);
    }
  }

  async send(message: JsonRpcRequest): Promise<JsonRpcResponse> {
    const res = await this.post(message);
    const session = res.headers.get('mcp-session-id');
    if (session) this.sessionId = session;
    if (!res.ok) throw new McpTransportError(`MCP HTTP transport failed with status ${res.status}`);
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('text/event-stream')) {
      const text = await res.text();
      const found = parseSseDataMessages(text).find((m) => m.id === message.id);
      if (!found) throw new McpProtocolError('MCP SSE response did not contain the request id');
      return found;
    }
    const parsed = (await res.json()) as JsonRpcResponse;
    if (parsed.id !== message.id) {
      throw new McpProtocolError('MCP response id does not match the request id');
    }
    return parsed;
  }

  async notify(message: JsonRpcNotification): Promise<void> {
    const res = await this.post(message);
    if (!res.ok && res.status !== 202) {
      throw new McpTransportError(`MCP HTTP notification failed with status ${res.status}`);
    }
  }

  cancel(id: number): void {
    this.inflight.get(id)?.abort();
  }

  async close(): Promise<void> {
    for (const controller of this.inflight.values()) controller.abort();
    this.inflight.clear();
  }
}

class StdioTransport implements McpTransport {
  private readonly pending = new Map<number, { resolve: (r: JsonRpcResponse) => void; reject: (e: Error) => void }>();

  constructor(private readonly proc: StdioProcessLike) {
    proc.onLine((line) => {
      let parsed: JsonRpcResponse;
      try {
        parsed = JSON.parse(line) as JsonRpcResponse;
      } catch {
        return;
      }
      if (typeof parsed.id === 'number') {
        const waiter = this.pending.get(parsed.id);
        if (waiter) {
          this.pending.delete(parsed.id);
          waiter.resolve(parsed);
        }
      }
    });
  }

  async send(message: JsonRpcRequest): Promise<JsonRpcResponse> {
    return new Promise<JsonRpcResponse>((resolve, reject) => {
      this.pending.set(message.id, { resolve, reject });
      try {
        this.proc.write(`${JSON.stringify(message)}\n`);
      } catch (error) {
        this.pending.delete(message.id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  async notify(message: JsonRpcNotification): Promise<void> {
    this.proc.write(`${JSON.stringify(message)}\n`);
  }

  cancel(id: number): void {
    const waiter = this.pending.get(id);
    if (waiter) {
      this.pending.delete(id);
      waiter.reject(new McpTimeoutError(0));
    }
  }

  async close(): Promise<void> {
    for (const waiter of this.pending.values()) {
      waiter.reject(new McpTransportError('MCP stdio transport closed'));
    }
    this.pending.clear();
    this.proc.close();
  }
}

/**
 * عميل MCP واحد لخادم واحد. البناء لا يقوم بأي إدخال/إخراج؛
 * المصافحة (`initialize`) كسولة عند أول استعمال فعلي.
 */
export class McpClient {
  private transport: McpTransport | null = null;
  private transportPromise: Promise<McpTransport> | null = null;
  private initPromise: Promise<McpInitializeResult> | null = null;
  private nextId = 1;
  private readonly allowlist: Set<string>;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: McpClientConfig,
    private readonly env: Record<string, string | undefined> = process.env
  ) {
    const timeout = config.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout > MAX_MCP_TIMEOUT_MS) {
      throw new RangeError(`MCP timeoutMs must be in (0, ${MAX_MCP_TIMEOUT_MS}] (got ${String(config.timeoutMs)})`);
    }
    this.timeoutMs = timeout;
    this.allowlist = new Set(config.allowlist);
  }

  private assertEnabled(): void {
    if (!isMcpClientEnabled(this.env)) throw new McpDisabledError();
  }

  private async ensureTransport(): Promise<McpTransport> {
    if (this.transport) return this.transport;
    if (!this.transportPromise) {
      this.transportPromise = (async () => {
        const server = this.config.server;
        if (server.kind === 'http') {
          return new HttpSseTransport({ ...this.config, timeoutMs: this.timeoutMs });
        }
        if (!this.config.stdioSpawner) {
          throw new McpTransportError(
            'MCP stdio transport requires an injected spawner (none is bundled by design)'
          );
        }
        const proc = this.config.stdioSpawner(server.command, server.args ?? []);
        return new StdioTransport(proc);
      })();
    }
    this.transport = await this.transportPromise;
    return this.transport;
  }

  private async request<T>(method: string, params?: unknown): Promise<T> {
    const transport = await this.ensureTransport();
    const id = this.nextId;
    this.nextId += 1;
    const message: JsonRpcRequest = { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        transport.cancel(id);
        reject(new McpTimeoutError(this.timeoutMs));
      }, this.timeoutMs);
    });
    let response: JsonRpcResponse;
    try {
      response = await Promise.race([transport.send(message), timeout]);
    } catch (error) {
      if (error instanceof McpClientError) throw error;
      if (error instanceof Error && (error.name === 'AbortError' || /aborted/i.test(error.message))) {
        throw new McpTimeoutError(this.timeoutMs);
      }
      throw new McpTransportError(
        `MCP transport failed: ${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (response.error) {
      const code = response.error.code ?? 'unknown';
      throw new McpProtocolError(`MCP server error ${String(code)}: ${response.error.message ?? 'unknown error'}`);
    }
    return response.result as T;
  }

  async initialize(): Promise<McpInitializeResult> {
    this.assertEnabled();
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const result = await this.request<Record<string, unknown>>('initialize', {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: this.config.clientInfo ?? { name: 'celasay', version: '0.1.0' },
        });
        const transport = await this.ensureTransport();
        await transport.notify({ jsonrpc: '2.0', method: 'notifications/initialized' });
        const serverInfo = result.serverInfo as { name?: unknown; version?: unknown } | undefined;
        return {
          protocolVersion:
            typeof result.protocolVersion === 'string' ? result.protocolVersion : MCP_PROTOCOL_VERSION,
          ...(serverInfo && typeof serverInfo.name === 'string'
            ? {
                serverInfo: {
                  name: serverInfo.name,
                  version: typeof serverInfo.version === 'string' ? serverInfo.version : '',
                },
              }
            : {}),
          ...(result.capabilities !== undefined ? { capabilities: result.capabilities } : {}),
        };
      })();
    }
    return this.initPromise;
  }

  async listTools(): Promise<McpRemoteTool[]> {
    this.assertEnabled();
    await this.initialize();
    const result = await this.request<{ tools?: unknown }>('tools/list');
    const raw = Array.isArray(result.tools) ? result.tools : [];
    const tools: McpRemoteTool[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as { name?: unknown; description?: unknown; inputSchema?: unknown };
      if (typeof candidate.name !== 'string') continue;
      if (!this.allowlist.has(candidate.name)) continue;
      tools.push({
        name: candidate.name,
        ...(typeof candidate.description === 'string' ? { description: candidate.description } : {}),
        ...(candidate.inputSchema !== undefined ? { inputSchema: candidate.inputSchema } : {}),
      });
    }
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    this.assertEnabled();
    // فاشل-الإغلاق قبل أي مصافحة أو كتابة على الناقل.
    if (!this.allowlist.has(name)) throw new McpNotAllowedError(name);
    await this.initialize();
    return this.request('tools/call', { name, arguments: args });
  }

  async close(): Promise<void> {
    if (this.transport) await this.transport.close();
    this.transport = null;
    this.transportPromise = null;
    this.initPromise = null;
  }
}

/**
 * مصنع العلم: يعيد `null` عند الإطفاء (لا عميل أصلًا)، وعميلًا
 * جاهزًا عند `FF_MCP_CLIENT=on` في البيئة المعطاة.
 */
export function createMcpClient(
  config: McpClientConfig,
  env: Record<string, string | undefined> = process.env
): McpClient | null {
  if (!isMcpClientEnabled(env)) return null;
  return new McpClient(config, env);
}
