import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_REPO } from '@/data/arenaData';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const token = (body?.token || process.env.VERCEL_TOKEN || '').trim();
    const action = body?.action || 'status';

    const importUrl = `https://vercel.com/new/import?s=${encodeURIComponent(
      `https://github.com/${DEFAULT_REPO}`
    )}&project-name=celasay&framework=nextjs`;

    if (!token) {
      return NextResponse.json({
        connected: true,
        mode: 'github-link',
        account: 'celiaelazamey-7132',
        repo: DEFAULT_REPO,
        repoId: 1482187308,
        branch: 'main',
        importUrl,
        projects: [],
        deployments: [],
        message:
          'Ready for 1-click GitHub import on Vercel or add a Personal Vercel Token for direct API deployments.',
      });
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    if (action === 'deploy') {
      const deployRes = await fetch('https://api.vercel.com/v13/deployments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'celasay',
          target: 'production',
          gitSource: {
            type: 'github',
            repoId: 1482187308,
            ref: 'main',
          },
          projectSettings: {
            framework: 'nextjs',
            buildCommand: 'next build',
            installCommand: 'npm install',
          },
        }),
      });

      const deployData = await deployRes.json();
      if (!deployRes.ok) {
        return NextResponse.json(
          {
            error:
              deployData?.error?.message ||
              `Vercel API returned ${deployRes.status}`,
            importUrl,
          },
          { status: deployRes.status }
        );
      }

      return NextResponse.json({
        deployed: true,
        id: deployData.id,
        url: `https://${deployData.url}`,
        readyState: deployData.readyState || 'QUEUED',
        importUrl,
      });
    }

    const [userRes, projRes, depRes] = await Promise.all([
      fetch('https://api.vercel.com/v2/user', { headers }),
      fetch('https://api.vercel.com/v9/projects?limit=10', { headers }),
      fetch('https://api.vercel.com/v6/deployments?limit=5', { headers }),
    ]);

    const userData = userRes.ok ? await userRes.json() : null;
    const projData = projRes.ok ? await projRes.json() : { projects: [] };
    const depData = depRes.ok ? await depRes.json() : { deployments: [] };

    return NextResponse.json({
      connected: userRes.ok,
      mode: 'live-api',
      account: userData?.user?.username || 'celiaelazamey-7132',
      email: userData?.user?.email || '',
      repo: DEFAULT_REPO,
      repoId: 1482187308,
      branch: 'main',
      importUrl,
      projects: (projData.projects || []).map((p: Record<string, unknown>) => ({
        id: p.id,
        name: p.name,
        framework: p.framework,
      })),
      deployments: (depData.deployments || []).map((d: Record<string, unknown>) => ({
        uid: d.uid,
        name: d.name,
        url: d.url ? `https://${d.url}` : '',
        state: d.state,
        created: d.created,
      })),
    });
  } catch (err) {
    console.error('Vercel API route error:', err);
    return NextResponse.json(
      { error: 'Failed to communicate with Vercel API' },
      { status: 500 }
    );
  }
}
