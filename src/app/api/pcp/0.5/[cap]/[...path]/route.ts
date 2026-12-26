import { NextRequest, NextResponse } from 'next/server';
import nexusMap from '@/data/nexusMap.json';
import { getBuildIdentity } from '@/lib/buildIdentity';
import { enforceRateLimit } from '@/lib/rateLimit';
import { logStructuredEvent } from '@/lib/structuredLog';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import { getConnectorRecord } from '@/lib/userConnectorsStore';
import { PCP_CONNECTOR_PROVIDERS } from '@/lib/pcp/catalog';
import { askViaPcpLink } from '@/lib/pcp/agentAsk';
import { pcpConnectorReads } from '@/lib/pcp/connectorReads';
import { handlePcpGet } from '@/lib/pcp/dispatch';
import { getPcpGrantStore, isPcpEnabled, verifyPcpGrant } from '@/lib/pcp/grants';

export const dynamic = 'force-dynamic';

/**
 * نقطة دخول وكيل PCP: `GET /api/pcp/0.5/{cap}/...` — الرابط وحده هو
 * التفويض (لا جلسة Supabase ولا كوكيز: عميل الويب الخارجي لا يملكهما).
 * لذلك فحص المنح هنا بديلٌ كامل عن `requireUser` لهذا المسار وحده، وهو
 * معلنٌ بهذا الاسم في كتالوج المعمارية (`capability-link`) ويفحصه
 * `tests/apiAccessMatrix.test.ts` باسمه الصريح.
 *
 * الطبقة الرقيقة هنا تضيف: علم التفعيل، حد المعدل ببصمة الرابط (لا
 * بمحتواه)، وترويسات no-store وno-referrer حتى لا يسافر الرمز في
 * سجلات الوكلاء أو ترويسات الإحالة. كل القرارات داخل `handlePcpGet`.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ cap: string; path?: string[] }> }
) {
  const { cap, path } = await context.params;
  const segments = path ?? [];

  if (!isPcpEnabled()) {
    logStructuredEvent('pcp-agent-read', 'disabled', {});
    return NextResponse.json(
      { ok: false, error: 'pcp-disabled' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  const store = getPcpGrantStore();
  if (!store) {
    logStructuredEvent('pcp-agent-read', 'store-unconfigured', {});
    return NextResponse.json(
      { ok: false, error: 'pcp-store-not-configured' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const verified = await verifyPcpGrant(store, cap);
  if (!verified.ok) {
    logStructuredEvent('pcp-agent-read', 'denied', { reason: verified.reason });
    return NextResponse.json(
      { ok: false, error: 'invalid-or-expired-link' },
      { status: 401, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } }
    );
  }

  const limit = await enforceRateLimit(`pcp-agent:${verified.tokenHash}`, 120, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      {
        status: 429,
        headers: {
          'Retry-After': String(limit.retryAfterSec),
          'Cache-Control': 'private, no-store',
          'Referrer-Policy': 'no-referrer',
        },
      }
    );
  }

  const build = getBuildIdentity();
  const result = await handlePcpGet(
    {
      store,
      commit: build.commit,
      branch: build.branch,
      connectorReads: pcpConnectorReads,
      agentAsk: (input) => askViaPcpLink({ ...input, signal: req.signal }),
      nexusSummary: () => ({
        identity: {
          repo: nexusMap.identity.repo,
          productionUrl: nexusMap.identity.productionUrl,
          commit: build.commit,
          commitSource: build.commitSource,
          branch: build.branch,
        },
        counts: nexusMap.counts,
      }),
      connectorStatus: async (userId) => {
        const env = {
          supabaseUrl: (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, ''),
          serviceKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
        };
        if (!env.serviceKey) return [];
        const entries: { provider: string; connected: boolean }[] = [];
        for (const provider of PCP_CONNECTOR_PROVIDERS) {
          try {
            const record = await getConnectorRecord(env, userId, provider);
            entries.push({ provider, connected: Boolean(record) });
          } catch {
            entries.push({ provider, connected: false });
          }
        }
        return entries;
      },
    },
    {
      token: cap,
      segments,
      query: req.nextUrl.searchParams,
      baseUrl: `${req.nextUrl.origin}/api/pcp/0.5/${cap}`,
    }
  );

  logStructuredEvent('pcp-agent-read', result.status < 400 ? 'succeeded' : 'denied', {
    status: result.status,
  });
  return new NextResponse(result.body, {
    status: result.status,
    headers: {
      'Content-Type': result.contentType,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
