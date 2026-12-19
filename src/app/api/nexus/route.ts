import { NextResponse, type NextRequest } from 'next/server';
import nexusMap from '@/data/nexusMap.json';
import { SYSTEM_ARCHITECTURE } from '@/data/systemArchitecture';
import { SYSTEM_ARCHITECTURE_EVIDENCE } from '@/data/architectureEvidence';
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { getBuildIdentity } from '@/lib/buildIdentity';

/**
 * The system's own answer to "what am I, right now, and where do I live?"
 *
 * Every surface speaks one name per file: git speaks `docs/x.md`, Drive speaks
 * `20 · x.md`, Vercel speaks a commit. Nothing tied them together, so a change
 * in one could quietly break another. `src/data/nexusMap.json` is that tie,
 * generated from the tree by `tools/nexus_map.py` and verified by
 * `tools/nexus_check.py` before every commit.
 *
 * Signed-in only. The map is not secret, but it is a complete inventory of the
 * repository's paths — the shape of the system — and this codebase does not
 * publish its internals to anonymous callers. Deploy identity remains public on
 * `/api/health`, which is what the post-deploy contract reads.
 *
 * The live identity (commit, branch) is **not** stored in the map. The map is a
 * pure function of the tree; the commit is read per request from
 * `src/lib/buildIdentity.ts`, the same module `/api/health` uses, so the two
 * endpoints cannot disagree about which build is answering.
 */

const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const limit = await enforceRateLimit(`nexus-read:${auth.user.id}`, 60, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const applyCookies = <T extends Response>(res: T): T =>
    auth.applyCookies ? auth.applyCookies(res) : res;

  const identity = nexusMap.identity;
  const build = getBuildIdentity();
  const repo = REPO_RE.test(identity.repo) ? identity.repo : null;

  return applyCookies(
    NextResponse.json(
      {
        ok: true,
        generated: nexusMap._generated,
        identity: {
          repo,
          repoFiles: identity.repoFiles,
          driveManifestAt: identity.driveManifestAt,
          branch: build.branch,
          branchSource: build.branch ? 'deployment' : 'unknown',
          // Null means "the platform did not tell this build which commit it is".
          // We say so instead of substituting a plausible SHA: the map holds no
          // SHA at all, and inventing one would be the exact failure this
          // endpoint exists to prevent.
          commit: build.commit,
          commitSource: build.commitSource,
          productionUrl: identity.productionUrl,
          healthPath: identity.healthPath,
        },
        counts: nexusMap.counts,
        rule: nexusMap.rule,
        surfaces: {
          github: {
            files: nexusMap.counts.github,
            repoUrl: repo ? `https://github.com/${repo}` : null,
          },
          drive: {
            files: nexusMap.counts.drive,
            folder: 'celasay',
            naming: nexusMap.rule.driveNumbering,
          },
          vercel: {
            home: nexusMap.rule.vercelScope,
          },
        },
        // Architectural contract: REST routes, UI surfaces, data model, flows,
        // integrations, and security/operations anchors. This is a curated map
        // checked against the route tree and migrations by tests.
        architecture: SYSTEM_ARCHITECTURE,
        // Evidence metadata is deliberately Unknown until a matching CI artifact
        // or a live catalog observation is attached to the commit being viewed.
        evidence: SYSTEM_ARCHITECTURE_EVIDENCE,
        // The file inventory itself, so a caller can resolve any single path
        // across systems without a second request. Paths only; never file bodies.
        entries: nexusMap.entries,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    )
  );
}
