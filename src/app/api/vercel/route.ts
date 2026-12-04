import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_REPO } from '@/data/arenaData';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';

// GitHub numeric repository id of celiaelazamey-arch/celasay (used for the
// Vercel deploy API gitSource). Update if the project is moved/renamed.
const GITHUB_REPO_ID = 1482187308;

const UPSTREAM_TIMEOUT_MS = 8000;

function isAdminUser(userId: string): boolean {
  const raw = (process.env.ADMIN_USER_IDS || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId);
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const key = auth.user.id;
  const limit = await enforceRateLimit(`vercel:${key}`, 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  // A token may come from the user's own request body (transient, never
  // stored/logged) or from the server env VERCEL_TOKEN (admin users only).
  const userToken = typeof body?.token === 'string' ? body.token.trim() : '';
  const serverToken = (process.env.VERCEL_TOKEN || '').trim();
  const action = body?.action === 'deploy' ? 'deploy' : 'status';

  const importUrl = `https://vercel.com/new/import?s=${encodeURIComponent(
    `https://github.com/${DEFAULT_REPO}`
  )}&project-name=celasay&framework=nextjs`;

  if (!userToken && serverToken && !isAdminUser(auth.user.id)) {
    return NextResponse.json(
      {
        ok: false,
        connected: false,
        configured: false,
        error: 'forbidden',
        detail: 'Admin privileges (ADMIN_USER_IDS) are required to use the server VERCEL_TOKEN.',
        importUrl,
      },
      { status: 403 }
    );
  }

  const token = userToken || serverToken;

  if (!token) {
    // Honest state: the API is NOT connected without a token. We surface the
    // one-click import link instead of pretending to be linked.
    return NextResponse.json({
      connected: false,
      configured: false,
      mode: 'github-link',
      repo: DEFAULT_REPO,
      repoId: GITHUB_REPO_ID,
      branch: 'main',
      importUrl,
      projects: [],
      deployments: [],
      message:
        'Not connected to the Vercel API. Use the one-click GitHub import link, or add a Vercel token (server env VERCEL_TOKEN for admins, or request body) for direct API deployments.',
    });
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (action === 'deploy') {
    // Extra strict limit for state-changing production deploys.
    const deployLimit = await enforceRateLimit(`vercel-deploy:${key}`, 3, 60 * 60_000);
    if (!deployLimit.ok) {
      return NextResponse.json(
        { error: 'deploy-rate-limited', retryAfterSec: deployLimit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(deployLimit.retryAfterSec) } }
      );
    }

    try {
      const deployRes = await fetch('https://api.vercel.com/v13/deployments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'celasay',
          target: 'production',
          gitSource: {
            type: 'github',
            repoId: GITHUB_REPO_ID,
            ref: 'main',
          },
          projectSettings: {
            framework: 'nextjs',
            buildCommand: 'next build',
            installCommand: 'npm install',
          },
        }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      });

      const deployData = await deployRes.json().catch(() => ({}));
      if (!deployRes.ok) {
        return NextResponse.json(
          {
            error:
              deployData?.error?.message || `Vercel API returned ${deployRes.status}`,
            importUrl,
          },
          { status: deployRes.status >= 400 && deployRes.status < 600 ? deployRes.status : 502 }
        );
      }

      return NextResponse.json({
        deployed: true,
        id: deployData.id,
        url: deployData.url ? `https://${deployData.url}` : '',
        readyState: deployData.readyState || 'QUEUED',
        importUrl,
      });
    } catch {
      return NextResponse.json(
        { error: 'vercel-unreachable', detail: 'Network error or timeout.' },
        { status: 502 }
      );
    }
  }

  try {
    const [userRes, projRes, depRes] = await Promise.all([
      fetch('https://api.vercel.com/v2/user', {
        headers,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }),
      fetch('https://api.vercel.com/v9/projects?limit=10', {
        headers,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }),
      fetch('https://api.vercel.com/v6/deployments?limit=5', {
        headers,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      }),
    ]);

    if (!userRes.ok) {
      // Do not claim "connected" when the token was rejected.
      const errData = await userRes.json().catch(() => ({}));
      return NextResponse.json(
        {
          connected: false,
          configured: false,
          error: errData?.error?.message || `Vercel API returned ${userRes.status}`,
          importUrl,
        },
        { status: userRes.status === 401 ? 401 : 502 }
      );
    }

    const userData = await userRes.json();
    const projData = projRes.ok ? await projRes.json().catch(() => ({ projects: [] })) : { projects: [] };
    const depData = depRes.ok ? await depRes.json().catch(() => ({ deployments: [] })) : { deployments: [] };
    const deployments = (depData.deployments || [])
      .filter((d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null)
      .map((d: Record<string, unknown>) => ({
        uid: d.uid,
        name: d.name,
        url: d.url ? `https://${d.url}` : '',
        state: typeof d.state === 'string' ? d.state : '',
        created: d.created,
      }));
    const latest = deployments[0];

    return (auth.applyCookies ?? ((r) => r))(
      NextResponse.json({
        connected: true,
        configured: true,
        state: latest?.state || '',
        url: latest?.url || '',
        mode: 'live-api',
        account: userData?.user?.username || '',
        repo: DEFAULT_REPO,
        repoId: GITHUB_REPO_ID,
        branch: 'main',
        importUrl,
        projects: (projData.projects || [])
          .filter((p: unknown) => typeof p === 'object' && p !== null)
          .map((p: Record<string, unknown>) => ({
            id: p.id,
            name: p.name,
            framework: p.framework,
          })),
        deployments,
      })
    );
  } catch {
    return NextResponse.json(
      { error: 'vercel-unreachable', detail: 'Network error or timeout.' },
      { status: 502 }
    );
  }
}