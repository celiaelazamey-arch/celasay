import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as nexusGet } from '@/app/api/nexus/route';
import nexusMap from '@/data/nexusMap.json';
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

  it('numbers consecutively with no gaps or repeats — a gap means a lost backup', () => {
    const drive = nexusMap.entries.filter((e) => e.surfaces.includes('drive'));
    const numbers = drive.map((e) => Number(e.driveName!.split(' · ')[0]));
    expect(numbers).toEqual(Array.from({ length: drive.length }, (_, i) => i + 1));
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
  });

  it('refuses an anonymous caller instead of publishing the repo inventory', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false }, { status: 401 })));
    const res = await nexusGet(anonRequest());
    expect(res.status).toBe(401);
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

  it('exposes identity and counts, never file contents', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u', email: 'owner@celasay.pro' })));
    const res = await nexusGet(authedRequest());
    const raw = JSON.stringify(await res.json());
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
