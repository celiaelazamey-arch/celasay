import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_REPO } from '@/data/arenaData';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';

const REPO_PARAM_RE = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

function isValidRepoSlug(slug: string): boolean {
  if (!REPO_PARAM_RE.test(slug)) return false;
  const [owner, name] = slug.split('/');
  return (
    Boolean(owner) &&
    Boolean(name) &&
    owner !== '.' &&
    owner !== '..' &&
    name !== '.' &&
    name !== '..'
  );
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const limit = await enforceRateLimit(`github:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { synced: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const requested = req.nextUrl.searchParams.get('repo') || DEFAULT_REPO;
  // Guard: only accept "owner/name" slugs (and reject "." / ".." segments) so
  // this route cannot be used to probe arbitrary GitHub paths.
  if (!isValidRepoSlug(requested)) {
    return NextResponse.json(
      { synced: false, error: 'invalid-repo-param' },
      { status: 400 }
    );
  }
  const repo = requested;

  try {
    const [repoRes, commitsRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}`, {
        headers: { Accept: 'application/vnd.github+json' },
        next: { revalidate: 60 },
        signal: AbortSignal.timeout(6000),
        redirect: 'error',
      }),
      fetch(`https://api.github.com/repos/${repo}/commits?per_page=5`, {
        headers: { Accept: 'application/vnd.github+json' },
        next: { revalidate: 60 },
        signal: AbortSignal.timeout(6000),
        redirect: 'error',
      }),
    ]);

    if (!repoRes.ok) {
      // Honest failure: no fabricated commits, no synced:true on error.
      return NextResponse.json(
        {
          synced: false,
          error: repoRes.status === 404 ? 'repo-not-found' : `github-${repoRes.status}`,
          fullName: repo,
          htmlUrl: `https://github.com/${repo}`,
        },
        { status: repoRes.status === 404 ? 404 : 502 }
      );
    }

    const repoData = await repoRes.json();
    const commitsData = commitsRes.ok ? await commitsRes.json() : [];

    return (auth.applyCookies ?? ((r) => r))(
      NextResponse.json({
        synced: true,
        fullName: repoData.full_name || repo,
        htmlUrl: repoData.html_url || `https://github.com/${repo}`,
        defaultBranch: repoData.default_branch || 'main',
        visibility: repoData.private ? 'private' : 'public',
        updatedAt: repoData.updated_at,
        commits: Array.isArray(commitsData)
          ? commitsData
              .filter((c: Record<string, unknown>) => c && typeof c === 'object')
              .slice(0, 5)
              .map((c: Record<string, unknown>) => {
                const commitObj = (c.commit || {}) as Record<string, unknown>;
                const authorObj = (commitObj.author || {}) as Record<string, unknown>;
                return {
                  sha: String(c.sha || '').slice(0, 7),
                  message: String(commitObj.message || 'Commit'),
                  author: String(authorObj.name || 'Developer'),
                  date: String(authorObj.date || new Date().toISOString()),
                };
              })
          : [],
      })
    );
  } catch {
    return NextResponse.json(
      {
        synced: false,
        error: 'github-unreachable',
        detail: 'Network error or timeout while contacting the GitHub API.',
        fullName: repo,
        htmlUrl: `https://github.com/${repo}`,
      },
      { status: 502 }
    );
  }
}