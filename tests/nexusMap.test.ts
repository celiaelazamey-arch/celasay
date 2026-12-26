import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as nexusGet } from '@/app/api/nexus/route';
import nexusMap from '@/data/nexusMap.json';
import { SYSTEM_ARCHITECTURE } from '@/data/systemArchitecture';
import * as requireAuth from '@/lib/requireAuth';
import * as rateLimit from '@/lib/rateLimit';
import { TEST_ACCESS_TOKEN } from './helpers/authStub';

function authedRequest(): NextRequest {
  return new NextRequest('http://localhost/api/nexus', {
    headers: {
      Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      cookie: `sb-access-token=${TEST_ACCESS_TOKEN}`,
    },
  });
}

function anonRequest(): NextRequest {
  return new NextRequest('http://localhost/api/nexus');
}

/**
 * These tests protect the one contract that nothing else covered: a file's name
 * differs in every system, and nothing used to tie them together.
 */

const NUMBERED = /^\d{2,3} · /;

describe('nexus map — the single source of truth across systems', () => {
  it('opens every path with an established transport of its own', () => {
    expect(nexusMap.entries.length).toBeGreaterThan(500);
    const withNoSurface = nexusMap.entries.filter((e) => e.surfaces.length === 0);
    expect(withNoSurface).toEqual([]);
  });

  it('names every Drive file the way the sync code names it', () => {
    const drive = nexusMap.entries.filter((e) => e.surfaces.includes('drive'));
    expect(drive.length).toBe(nexusMap.counts.drive);
    for (const entry of drive) {
      expect(entry.driveName, `${entry.path} must carry a numbered name`).toMatch(NUMBERED);
    }
  });

  /**
   * Numbers are anchored to files, not to positions. The old assertion here
   * demanded `[1..n]` in list order — which is exactly the rule that caused the
   * bug, since inserting one document mid-list renumbered everything after it.
   * What must hold instead: the numbers already in Drive never move, new files
   * take a fresh number after the highest one, and no two files share a number.
   */
  it('keeps numbers unique and keeps every already-backed-up file on its number', () => {
    const drive = nexusMap.entries.filter((e) => e.surfaces.includes('drive'));
    const numbers = drive.map((e) => Number(e.driveName!.split(' · ')[0]));

    expect(new Set(numbers).size).toBe(numbers.length); // no two files, one number

    const present = drive.filter((e) => e.driveState === 'present');
    const pending = drive.filter((e) => e.driveState === 'pending');
    expect(present.length).toBe(nexusMap.identity.drivePresent);
    expect(pending.length).toBe(nexusMap.identity.drivePending);

    // A new file must never take a number below the highest one already in use,
    // because that slot belongs to a document that already exists.
    const highestPresent = Math.max(
      ...present.map((e) => Number(e.driveName!.split(' · ')[0])),
      0
    );
    for (const entry of pending) {
      expect(Number(entry.driveName!.split(' · ')[0])).toBeGreaterThan(highestPresent);
    }
  });

  it('does not renumber when a document is inserted in the middle', () => {
    // ONE-PAGER sits at 37 in the real folder and must stay there, even though
    // NEXUS-MAP-AR.md sorts before it alphabetically.
    const onePager = nexusMap.entries.find((e) => e.path === 'docs/ONE-PAGER.md');
    expect(onePager?.driveName).toBe('37 · ONE-PAGER.md');
    const nexus = nexusMap.entries.find((e) => e.path === 'docs/NEXUS-MAP-AR.md');
    // Appended after the highest real number, not inserted at 37.
    expect(Number(nexus?.driveName!.split(' · ')[0])).toBeGreaterThan(64);
  });

  it('keeps Drive scope at docs/ so source never silently forks into a second copy', () => {
    const outside = nexusMap.entries.filter(
      (e) => e.surfaces.includes('drive') && !e.path.startsWith('docs/')
    );
    expect(outside).toEqual([]);
  });

  it('maps the README to the deployed home, not to an invented path', () => {
    const readme = nexusMap.entries.find((e) => e.path === 'README.md');
    expect(readme?.vercelPath).toBe('/');
  });

  /**
   * The regression that broke CI: the map baked in HEAD, the branch, and a
   * `git log` hash per doc. A generated file containing a commit can is never
   * "current" — `precommit --check` rewrote it on every run, shifting the line
   * census that the state dossier asserts, which failed the next CI gate.
   */
  it('carries no commit history — a generated file with a SHA can never be current', () => {
    const identity = nexusMap.identity as Record<string, unknown>;
    expect(identity).not.toHaveProperty('commit');
    expect(identity).not.toHaveProperty('commitSubject');
    expect(identity).not.toHaveProperty('branch');
    expect(nexusMap).not.toHaveProperty('drift');
    // No 40-hex SHA anywhere in the generated artefact.
    expect(JSON.stringify(nexusMap)).not.toMatch(/\b[0-9a-f]{40}\b/i);
  });
});

describe('GET /api/nexus — the system answering what it is', () => {
  beforeEach(() => {
    // The map is a full inventory of the repo's shape; it is not anonymous.
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://yqzhgogmtscoqejuxplv.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    rateLimit.resetRateLimits();
  });

  it('refuses an anonymous caller instead of publishing the repo inventory', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false }, { status: 401 })));
    const res = await nexusGet(anonRequest());
    expect(res.status).toBe(401);
  });

  it('rejects the 61st authenticated request within the Nexus one-minute window', async () => {
    rateLimit.resetRateLimits();
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
      ok: true,
      user: { id: 'nexus-rate-limit-test-user' },
    } as never);
    const enforceSpy = vi.spyOn(rateLimit, 'enforceRateLimit').mockImplementation(
      async (key, limit, windowMs) => rateLimit.rateLimit(key, limit, windowMs)
    );

    for (let requestNumber = 1; requestNumber <= 60; requestNumber += 1) {
      const allowed = await nexusGet(anonRequest());
      expect(allowed.status, `request ${requestNumber}`).toBe(200);
    }
    const blocked = await nexusGet(anonRequest());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(await blocked.json()).toMatchObject({ ok: false, error: 'rate-limited' });
    expect(enforceSpy).toHaveBeenCalledTimes(61);
    expect(enforceSpy).toHaveBeenLastCalledWith('nexus-read:nexus-rate-limit-test-user', 60, 60_000);
  });

  it('reports the deployment commit when the platform supplies one', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234def5678abc1234def5678abc1234def5');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u', email: 'owner@celasay.pro' })));
    const res = await nexusGet(authedRequest());
    const data = await res.json();
    expect(data.identity.commit).toBe('abc1234def5678abc1234def5678abc1234def5');
    expect(data.identity.commitSource).toBe('deployment');
  });

  it('says "unknown" instead of inventing a commit when the platform is silent', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('NEXT_PUBLIC_COMMIT_SHA', '');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u', email: 'owner@celasay.pro' })));
    const res = await nexusGet(authedRequest());
    const data = await res.json();
    // The map holds no SHA by design (a generated file with a baked SHA can
    // never be current). So the honest answer is null, not a stale hash.
    expect(data.identity.commit).toBeNull();
    expect(data.identity.commitSource).toBe('unknown');
  });

  it('rejects a malformed commit instead of echoing it', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'not-a-sha<script>');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u', email: 'owner@celasay.pro' })));
    const res = await nexusGet(authedRequest());
    const data = await res.json();
    expect(data.identity.commit).toBeNull();
    expect(data.identity.commitSource).toBe('unknown');
  });

  it('exposes the architecture contract and file paths, never file contents', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u', email: 'owner@celasay.pro' })));
    const res = await nexusGet(authedRequest());
    const data = await res.json();
    expect(data.architecture).toEqual(SYSTEM_ARCHITECTURE);
    expect(data.architecture.apiGroups.flatMap((group: { routes: unknown[] }) => group.routes)).toHaveLength(42);
    expect(data.architecture.database.tables).toHaveLength(13);
    expect(data.architecture.database.views.map((view: { name: string }) => view.name)).toContain('semantic_probe_daily');
    expect(data.identity.repoFiles).toBe(nexusMap.identity.repoFiles);
    expect(data.identity.driveManifestAt).toBe('2026-12-12');
    expect(data.counts).toEqual(nexusMap.counts);
    expect(data.evidence.some((item: { id: string; status: string }) => item.id === 'gate:ci-same-commit-node-matrix' && item.status === 'Unknown')).toBe(true);
    const raw = JSON.stringify(data);
    expect(raw).not.toContain('DATABASE_URL');
    expect(raw).not.toContain('sb_secret');
    expect(raw).not.toContain('refresh_token');
    // An entry carries a path and a mapping — never a body.
    expect(raw).not.toContain('"content":');
  });

  it('is never cached, because it carries a per-user authenticated answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u', email: 'owner@celasay.pro' })));
    const res = await nexusGet(authedRequest());
    const cc = res.headers.get('cache-control') || '';
    expect(cc).toContain('no-store');
  });
});
