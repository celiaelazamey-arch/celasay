import { allowanceReport } from '@/lib/agentAllowance';
import { projectStatus, provisioningEnabled, provisioningState } from '@/lib/tenantPolicy';
import { probeWorkspaceRead } from '@/lib/postgrestProbe';
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getBuildIdentity } from '@/lib/buildIdentity';
import { enforceRateLimit, isDistributedRateLimitConfigured } from '@/lib/rateLimit';
import { getGoogleDriveConfig, isGoogleDriveConfigured } from '@/lib/googleDriveConnector';
import { getNotionConfig } from '@/lib/notionConnector';
import { isGitHubConfigured } from '@/lib/connectors/github';
import { isLinearConfigured } from '@/lib/connectors/linear';
import { isDropboxConfigured } from '@/lib/connectors/dropbox';
import { requireUser } from '@/lib/requireAuth';
import { getRedis, isRedisConfigured } from '@/lib/redis';
import {
  isTokenEncryptionConfigured,
  isTokenEncryptionPreviousKeyConfigured,
} from '@/lib/tokenEncryption';
import { getSubsystemReport, getSubsystemStates } from '@/lib/subsystemStatus';
import {
  isBattleReceiptConfigured,
  isBattleReceiptPreviousSecretConfigured,
} from '@/lib/battleReceipt';

export const dynamic = 'force-dynamic';

const DEEP_PROBE_TIMEOUT_MS = 2500;

/**
 * A short, irreversible fingerprint of the pinned folder id.
 *
 * `/api/health` is public, so the id itself never belongs in it — a folder id
 * is a capability: with it, anyone holding folder access can address the
 * folder. A truncated SHA-256 of the id is enough to answer "is the production
 * build pointed at the folder I chose?" and useless for anything else.
 */
function pinnedFolderDigest(): string | null {
  const pinned = getGoogleDriveConfig().pinnedFolderId;
  if (!pinned) return null;
  return createHash('sha256').update(pinned).digest('hex').slice(0, 12);
}

/**
 * Public build SHA injected by Vercel (or CI). Strict hex allowlist — never
 * arbitrary strings. The rule lives in `src/lib/buildIdentity.ts` so this
 * endpoint and `/api/nexus` read one contract instead of two copies that drift.
 */
function getPublicCommitSha(): string | null {
  return getBuildIdentity().commit;
}

function isAdminUser(userId: string): boolean {
  const raw = (process.env.ADMIN_USER_IDS || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId);
}

/** Timed Supabase connectivity probe. Returns state only — never URLs or keys. */
async function probeSupabase(): Promise<'ok' | 'error' | 'unconfigured'> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key) return 'unconfigured';
  try {
    const res = await fetch(`${url}/auth/v1/health`, {
      method: 'GET',
      headers: { apikey: key },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(DEEP_PROBE_TIMEOUT_MS),
    });
    return res.ok ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

/** Timed Redis (Upstash REST) connectivity probe. State only. */
async function probeRedis(): Promise<'ok' | 'error' | 'disabled'> {
  if (!isRedisConfigured()) return 'disabled';
  const redis = getRedis();
  if (!redis) return 'disabled';
  try {
    const pong = await Promise.race([
      redis.ping(),
      new Promise<'timeout'>((resolve) =>
        setTimeout(() => resolve('timeout'), DEEP_PROBE_TIMEOUT_MS)
      ),
    ]);
    return pong === 'timeout' ? 'error' : 'ok';
  } catch {
    return 'error';
  }
}

/**
 * `?deep=true` — admin-only connectivity probe (ADMIN_USER_IDS gate):
 * Supabase + Redis reachability and total latency. Booleans / short states
 * ONLY — never env values, hostnames, or keys. The plain (unauthenticated)
 * liveness probe below stays unchanged for uptime monitors.
 */
export async function GET(req: NextRequest) {
  const started = Date.now();
  const deep = new URL(req.url).searchParams.get('deep') === 'true';

  if (deep) {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;
    const limit = await enforceRateLimit(`health:deep:${auth.user.id}`, 30, 60_000);
    if (!limit.ok) {
      return NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      );
    }
    if (!isAdminUser(auth.user.id)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'forbidden',
          detail: 'Admin privileges (ADMIN_USER_IDS) are required for ?deep=true.',
        },
        { status: 403 }
      );
    }
    const [supabase, redis, report, workspaceRead] = await Promise.all([
      probeSupabase(),
      probeRedis(),
      getSubsystemReport(),
      probeWorkspaceRead(),
    ]);
    const driveCfg = getGoogleDriveConfig();
    const notionCfg = getNotionConfig();
    return NextResponse.json(
      {
        ok: true,
        deep: true,
        tenant: {
          project: projectStatus(), workspaceRead, rollout: provisioningState(),
          provisioning: provisioningEnabled(), resources: await allowanceReport(),
        },
        latencyMs: Date.now() - started,
        checks: {
          supabase,
          redis,
          // Presence-only diagnostics: booleans, NEVER values, lengths, or hosts.
          config: {
            googleClientId: Boolean(driveCfg.clientId),
            googleClientSecret: Boolean(driveCfg.clientSecret),
            supabaseServiceKey: Boolean(driveCfg.serviceKey),
            tokenEncryption: isTokenEncryptionConfigured(),
            tokenEncryptionPreviousKey: isTokenEncryptionPreviousKeyConfigured(),
            driveConfigured: driveCfg.configured,
            drivePinnedFolder: Boolean(driveCfg.pinnedFolderId),
            notionClientId: Boolean(notionCfg.clientId),
            notionClientSecret: Boolean(notionCfg.clientSecret),
            githubConfigured: isGitHubConfigured(),
            linearConfigured: isLinearConfigured(),
            dropboxConfigured: isDropboxConfigured(),
            battleReceiptSigning: isBattleReceiptConfigured(),
            battleReceiptPreviousKey: isBattleReceiptPreviousSecretConfigured(),
          },
        },
        // لوحة الأنظمة الفرعية: حالات + مقاييس + تنبيهات. أعداد فقط — لا نصوص
        // أخطاء ولا معرّفات، والمسار كله محصور بالمسؤول (ADMIN_USER_IDS).
        subsystems: report.states,
        metrics: {
          cache: report.cache,
          queue: report.queue,
          connectors: report.connectors,
        },
        alerts: report.alerts,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const providers: string[] = [];
  if ((process.env.OPENAI_API_KEY || '').trim()) providers.push('openai');
  if ((process.env.GEMINI_API_KEY || '').trim()) providers.push('gemini');
  if ((process.env.OPENROUTER_API_KEY || '').trim()) providers.push('openrouter');

  // حالات فقط (بلا أعداد): الفحص العام يبقى بلا تسريب، والذاكرة 60 ثانية في
  // getSubsystemStates تُبقيه رخيصاً أمام مراقبي الجاهزية.
  const subsystems = await getSubsystemStates();

  return NextResponse.json(
    {
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      commitSha: getPublicCommitSha(),
      checks: {
        authConfigured: Boolean(
          (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
            '').trim()
        ),
        // هوية مشروع Supabase بحالة فقط (`approved`/`mismatch`/`unapproved` من
        // `tenantPolicy.projectStatus`) — لا مرجع ولا رابط في الرد العام،
        // بنفس قاعدة «حضور بلا قيم» لبقية الحقول. الظهور هنا مقصود: مراقب
        // خارجي (Sentinel / بوابة ما بعد النشر) يجب أن يرى انحراف الهوية
        // قبل أن يراه المستخدمون، لأن المسارات المحمية تحجب الحركة عند
        // `mismatch` أصلًا (`blockProjectTraffic`) فيبدو العطل كأعطال عامة.
        supabaseProjectIdentity: projectStatus(),
        supabaseSyncConfigured: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
        distributedRateLimit: isDistributedRateLimitConfigured(),
        vercelApiConfigured: Boolean((process.env.VERCEL_TOKEN || '').trim()),
        googleDriveConnectorConfigured: isGoogleDriveConfigured(),
        // A boolean, never the id: health output must not expose folder identity.
        googleDrivePinnedFolder: Boolean(getGoogleDriveConfig().pinnedFolderId),
        // …but "it is set" is not "it is the right folder". A one-way digest lets
        // the owner (and the post-deploy gate) prove WHICH folder without
        // publishing it: you can confirm a value you already know, and you
        // cannot recover one you do not. Checking only the boolean would pass
        // on any folder id, which is the failure this field exists to catch.
        googleDrivePinnedFolderDigest: pinnedFolderDigest(),
        googleWorkspaceConnectorConfigured: isGoogleDriveConfigured(),
        githubConnectorConfigured: isGitHubConfigured(),
        notionConnectorConfigured: getNotionConfig().configured,
        linearConnectorConfigured: isLinearConfigured(),
        dropboxConnectorConfigured: isDropboxConfigured(),
        liveLlmProviders: providers,
        battleLeaderboardSigningConfigured: isBattleReceiptConfigured(),
        // المرحلة 2 (§10): حالة علم بطاقة الخطة — presence-only كسائر الحقول؛
        // العميل يعرف منه أن وضع agent يمر ببطاقة اعتماد قبل التنفيذ.
        planCardEnabled: process.env.CELASAY_PLAN_CARD?.trim().toLowerCase() === 'on',
        // G2a: حالة بوابة Maker–Checker — presence-only كسائر الحقول.
        makerCheckerEnabled:
          process.env.CELASAY_MAKER_CHECKER?.trim().toLowerCase() !== 'off',
      },
      subsystems,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
