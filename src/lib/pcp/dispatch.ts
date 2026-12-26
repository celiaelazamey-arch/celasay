/**
 * موزّع طلبات وكيل PCP — قلب المسار الواحد `GET /api/pcp/0.5/{cap}/...`.
 *
 * لا يعرف HTTP: يتلقى الرمز والمسار والاستعلام والاعتماديات، ويعيد حالة
 * ومحتوى. المسار الخارجي (Route Handler) يضيف فقط: علم التفعيل، حد
 * المعدل، الترويسات. كل قرار صلاحية هنا بترتيب واحد لا استثناء فيه:
 * تحقق المنح ← عدّاد القراءة ← فحص وحدة العملية ← التنفيذ المحدود.
 * أي مسار غير معروف 404، وأي وحدة غير ممنوحة 403 — بلا تسريب لوجود
 * غيرها (نفس نصي الخطأ في الصيغتين).
 */
import { callTool as callArabicTool } from '@/lib/cells/mcp';
import {
  PCP_CONNECTOR_PROVIDERS,
  PCP_LEARN_PATHS,
  PCP_MAX_RANK_ITEMS,
  PCP_MAX_TEXT_CHARS,
} from './catalog';
import { verifyPcpGrant, type PcpGrantStore } from './grants';
import { buildEntryJson, buildEntryText, buildHelpJson, buildHelpText, type PcpRenderContext } from './render';

export interface PcpConnectorStatusEntry {
  provider: string;
  connected: boolean;
}

export interface PcpDispatchDeps {
  store: PcpGrantStore;
  now?: number;
  commit?: string | null;
  branch?: string | null;
  /** ملخص خريطة النظام الجاهز للعرض (تُمرره الطبقة الخارجية من nexusMap). */
  nexusSummary?: () => unknown;
  /** حالة الموصلات للمستخدم مالك المنح — بلا أي معرف حساب. */
  connectorStatus?: (userId: string) => Promise<PcpConnectorStatusEntry[]>;
  /** حقنة اختبار لنداء الخلايا العربية؛ الافتراضي أداة MCP الشكلية القائمة. */
  arabicCallTool?: typeof callArabicTool;
}

export interface PcpDispatchRequest {
  token: string;
  /** مقاطع المسار بعد `{cap}`، مثل ['arabic','normalize'] أو []. */
  segments: string[];
  query: URLSearchParams;
  /** قاعدة الرابط المطلقة بلا شرطة ختامية. */
  baseUrl: string;
}

export interface PcpDispatchResult {
  status: number;
  contentType: string;
  body: string;
}

const TEXT = 'text/plain; charset=utf-8';
const JSON_TYPE = 'application/json; charset=utf-8';

function jsonResult(status: number, value: unknown): PcpDispatchResult {
  return { status, contentType: JSON_TYPE, body: JSON.stringify(value) };
}

function textResult(status: number, body: string): PcpDispatchResult {
  return { status, contentType: TEXT, body: body.endsWith('\n') ? body : `${body}\n` };
}

function errorResult(
  status: number,
  code: string,
  wantJson: boolean,
  detailAr?: string
): PcpDispatchResult {
  if (wantJson) return jsonResult(status, { ok: false, error: code, ...(detailAr ? { detailAr } : {}) });
  return textResult(status, `PCP: 0.5\nERROR: ${code}${detailAr ? `\n${detailAr}` : ''}`);
}

export async function handlePcpGet(
  deps: PcpDispatchDeps,
  req: PcpDispatchRequest
): Promise<PcpDispatchResult> {
  const now = deps.now ?? Date.now();
  const wantJson = req.query.get('format') === 'json';

  const verified = await verifyPcpGrant(deps.store, req.token, now);
  if (!verified.ok) {
    return errorResult(401, 'invalid-or-expired-link', wantJson, 'الرابط غير صالح أو منتهٍ أو ملغى. اطلب رابطًا جديدًا من مالك مساحة العمل.');
  }
  const { grant, tokenHash } = verified;

  // عدّاد رصد فقط: فشله لا يمنع القراءة ولا يغيّر أي قرار.
  const ttlSec = Math.max(1, Math.ceil((Date.parse(grant.expiresAt) - now) / 1000));
  const readsUsed = await deps.store.incrementReads(tokenHash, ttlSec).catch(() => null);

  const ctx: PcpRenderContext = {
    baseUrl: req.baseUrl,
    grant,
    now,
    readsUsed,
    commit: deps.commit ?? null,
    branch: deps.branch ?? null,
  };

  const granted = new Set(grant.modules);
  const requireModule = (moduleId: string): PcpDispatchResult | null => {
    if (granted.has(moduleId)) return null;
    return errorResult(403, 'SCOPE_DENIED', wantJson, `هذا المنح لا يشمل الوحدة «${moduleId}».`);
  };

  const [head, second] = req.segments;

  // الصفحة الأولى (بلا مقاطع أو `next`): core.read ضمني دائمًا في أي منح.
  if (req.segments.length === 0 || (req.segments.length === 1 && head === 'next')) {
    if (head === 'next') {
      const denied = requireModule('core.next');
      if (denied) return denied;
    }
    return wantJson ? jsonResult(200, buildEntryJson(ctx)) : textResult(200, buildEntryText(ctx));
  }

  if (req.segments.length === 1 && (head === 'help' || head === 'commands')) {
    return wantJson ? jsonResult(200, buildHelpJson(ctx)) : textResult(200, buildHelpText(ctx));
  }

  if (req.segments.length === 1 && head === 'health') {
    const denied = requireModule('health.read');
    if (denied) return denied;
    return jsonResult(200, {
      ok: true,
      commit: ctx.commit,
      commitSource: ctx.commit ? 'deployment' : 'unknown',
      branch: ctx.branch,
      utc: new Date(now).toISOString(),
      pcp: { enabled: true, readonly: true, modules: grant.modules },
    });
  }

  if (req.segments.length === 1 && head === 'nexus') {
    const denied = requireModule('nexus.read');
    if (denied) return denied;
    if (!deps.nexusSummary) return errorResult(503, 'nexus-unavailable', wantJson);
    return jsonResult(200, { ok: true, summary: deps.nexusSummary() });
  }

  if (req.segments.length === 1 && head === 'learn') {
    const denied = requireModule('learn.read');
    if (denied) return denied;
    return jsonResult(200, {
      ok: true,
      modules: PCP_LEARN_PATHS.map((m) => ({ id: m.id, path: m.path, sourcePath: m.sourcePath })),
      siteNoteAr: 'محتوى المسارات يُقرأ من صفحات الموقع نفسها بعد تسجيل دخول المالك؛ هذا الرابط يعلن الفهرس فقط.',
    });
  }

  if (req.segments[0] === 'arabic') {
    const denied = requireModule('arabic.cell');
    if (denied) return denied;
    const callTool = deps.arabicCallTool ?? callArabicTool;
    const op = second ?? '';
    if (op === 'rank') {
      const items = req.query.getAll('items').slice(0, PCP_MAX_RANK_ITEMS);
      const rankQuery = req.query.get('q') ?? '';
      if (!items.length || !rankQuery || items.some((i) => i.length > 500)) {
        return errorResult(400, 'INVALID_REQUEST', wantJson, 'rank يحتاج ?items=... مكررًا (حد 50 عنصرًا) و?q=... غير فارغ.');
      }
      const res = await callTool('arabic_rank', { items, query: rankQuery });
      return jsonResult(200, { ok: !res.isError, result: res.content[0]?.text ?? null });
    }
    const toolByOp: Record<string, string> = {
      normalize: 'arabic_normalize',
      intent: 'arabic_intent',
      number: 'arabic_number',
      amount: 'arabic_amount',
    };
    const tool = toolByOp[op];
    if (!tool) return errorResult(404, 'NOT_FOUND', wantJson);
    const text = req.query.get('text') ?? '';
    if (!text || text.length > PCP_MAX_TEXT_CHARS) {
      return errorResult(400, 'INVALID_REQUEST', wantJson, `النص إلزامي وبحدّ ${PCP_MAX_TEXT_CHARS} حرف عبر GET.`);
    }
    const res = await callTool(tool, { text });
    return jsonResult(200, { ok: !res.isError, result: res.content[0]?.text ?? null });
  }

  if (req.segments[0] === 'connectors' && second === 'status' && req.segments.length === 2) {
    const denied = requireModule('connectors.status');
    if (denied) return denied;
    if (!deps.connectorStatus) return errorResult(503, 'connectors-unavailable', wantJson);
    const statuses = await deps.connectorStatus(grant.userId);
    const byProvider = new Map(statuses.map((s) => [s.provider, s.connected]));
    return jsonResult(200, {
      ok: true,
      connectors: PCP_CONNECTOR_PROVIDERS.map((provider) => ({
        provider,
        connected: byProvider.get(provider) ?? false,
      })),
    });
  }

  // عمليات مسجّلة لمرحلة لاحقة أو مسارات مخترعة: 404 صادق واحد للجميع —
  // لا نكشف أيّهما أصلًا (الـ403 محجوز لما هو متاح وغير ممنوح لهذا الرابط).
  return errorResult(404, 'NOT_FOUND', wantJson);
}
