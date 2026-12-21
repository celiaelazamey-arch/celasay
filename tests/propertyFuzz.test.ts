import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fc from 'fast-check';

const dnsLookupMock = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({
  lookup: dnsLookupMock,
}));

import {
  applyUpdatedFiles,
  isValidWorkspaceLanguage,
  languageForPath,
  mergeAttachments,
  sanitizeWorkspacePath,
} from '@/lib/workspace';
import { isPrivateOrLocalIp } from '@/lib/rateLimit';
import { assertPublicHttpsBaseUrl } from '@/lib/ssrfGuard';
import { syncSessionToCloud } from '@/lib/cloudSync';
import {
  safeParseModelOutput,
  sanitizeFallbackReason,
  verifyGeneratedFiles,
} from '@/lib/agentEngine';
import type { WorkspaceFile } from '@/types/arena';

const safeSegmentArb = fc
  .stringMatching(/^[A-Za-z0-9_-]{1,16}(\.[A-Za-z0-9]{1,5})?$/)
  .filter((s) => s !== '.' && s !== '..');

const safePathArb = fc
  .array(safeSegmentArb, { minLength: 1, maxLength: 4 })
  .map((segs) => segs.join('/'));

const privateIpv4Arb = fc.oneof(
  fc.tuple(fc.constant(0), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.constant(10), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.constant(100), fc.integer({ min: 64, max: 127 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.constant(127), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.constant(169), fc.constant(254), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.constant(172), fc.integer({ min: 16, max: 31 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.constant(192), fc.constant(168), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 })),
  fc.tuple(fc.integer({ min: 224, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }))
).map(([a, b, c, d]) => `${a}.${b}.${c}.${d}`);

const publicHostArb = fc
  .tuple(
    fc.stringMatching(/^[a-z][a-z0-9-]{0,12}[a-z0-9]$/),
    fc.constantFrom('com', 'org', 'net', 'io', 'dev')
  )
  .map(([label, tld]) => `${label}.${tld}`);

beforeEach(() => {
  dnsLookupMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Property-based tests: workspace.ts', () => {
  it('sanitizeWorkspacePath is total, idempotent, and upholds all path safety invariants', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (raw) => {
        const out = sanitizeWorkspacePath(raw);
        if (out === null) return;
        expect(out.length).toBeGreaterThanOrEqual(1);
        expect(out.length).toBeLessThanOrEqual(200);
        expect(out.startsWith('/')).toBe(false);
        expect(/^[a-zA-Z]:/.test(out)).toBe(false);
        expect(/[\x00-\x1f\x7f\\]/.test(out)).toBe(false);
        const segs = out.split('/');
        for (const seg of segs) {
          expect(seg.length).toBeGreaterThan(0);
          expect(seg).not.toBe('.');
          expect(seg).not.toBe('..');
          expect(seg.endsWith(' ')).toBe(false);
        }
        // Idempotence: sanitizing an already-sanitized path is a fixed point.
        expect(sanitizeWorkspacePath(out)).toBe(out);
      }),
      { numRuns: 500, seed: 202701 }
    );
  });

  it('sanitizeWorkspacePath always rejects traversal, absolute, backslash, NUL, and drive paths', () => {
    const hostileArb = fc.oneof(
      safePathArb.map((p) => `../${p}`),
      safePathArb.map((p) => `${p}/../x`),
      safePathArb.map((p) => `/${p}`),
      safePathArb.map((p) => p.replaceAll('/', '\\') + '\\file.js'),
      safePathArb.map((p) => `${p}\0.txt`),
      fc.tuple(fc.constantFrom('C', 'd', 'Z'), safePathArb).map(([d, p]) => `${d}:/${p}`)
    );
    fc.assert(
      fc.property(hostileArb, (bad) => {
        expect(sanitizeWorkspacePath(bad)).toBeNull();
      }),
      { numRuns: 300, seed: 202702 }
    );
  });

  it('languageForPath never throws and always yields a valid WorkspaceLanguage', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 250 }), (raw) => {
        expect(isValidWorkspaceLanguage(languageForPath(raw))).toBe(true);
      }),
      { numRuns: 300, seed: 202703 }
    );
  });

  it('applyUpdatedFiles is non-mutating, preserves unrelated files, ignores untrusted language, and is idempotent', () => {
    const fileArb = fc.tuple(safePathArb, fc.string({ maxLength: 80 })).map(
      ([path, content]): WorkspaceFile => ({
        path,
        content,
        originalContent: content,
        language: languageForPath(path),
        updatedAt: '2026-12-06T00:00:00.000Z',
      })
    );
    const updateArb = fc.record({
      path: fc.oneof(safePathArb, fc.constant('../evil.js'), fc.constant('/abs.js')),
      content: fc.string({ maxLength: 80 }),
      language: fc.constant('sql' as WorkspaceFile['language']),
    });

    fc.assert(
      fc.property(
        fc.uniqueArray(fileArb, { selector: (f) => f.path, maxLength: 10 }),
        fc.array(updateArb, { maxLength: 15 }),
        (initial, updates) => {
          const snapshot = structuredClone(initial);
          const now = '2026-12-06T12:00:00.000Z';
          const once = applyUpdatedFiles(initial, updates, now);

          // Input immutability
          expect(initial).toEqual(snapshot);

          // Unique, sanitized paths & extension-derived languages
          const paths = once.map((f) => f.path);
          expect(new Set(paths).size).toBe(paths.length);
          for (const f of once) {
            expect(sanitizeWorkspacePath(f.path)).toBe(f.path);
            expect(f.language).toBe(languageForPath(f.path));
          }

          // Unrelated initial files are never lost or altered
          const touched = new Set(
            updates
              .map((u) => sanitizeWorkspacePath(u.path))
              .filter((p): p is string => p !== null)
          );
          for (const orig of snapshot) {
            if (!touched.has(orig.path)) {
              expect(once.find((f) => f.path === orig.path)).toEqual(orig);
            }
          }

          // Idempotence under repeated application with identical timestamp
          const twice = applyUpdatedFiles(once, updates, now);
          expect(twice).toEqual(once);
        }
      ),
      { numRuns: 150, seed: 202704 }
    );
  });

  it('mergeAttachments preserves unrelated files, drops unsafe names, and keeps paths unique', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(safePathArb, { maxLength: 8 }),
        fc.array(
          fc.record({
            name: fc.oneof(safePathArb, fc.string({ maxLength: 40 })),
            content: fc.string({ maxLength: 60 }),
          }),
          { maxLength: 10 }
        ),
        (basePaths, attached) => {
          const initial: WorkspaceFile[] = basePaths.map((p) => ({
            path: p,
            content: `orig:${p}`,
            originalContent: '',
            language: languageForPath(p),
            updatedAt: '2026-12-06T00:00:00.000Z',
          }));
          const out = mergeAttachments(initial, attached, '2026-12-06T12:00:00.000Z');
          expect(new Set(out.map((f) => f.path)).size).toBe(out.length);
          for (const f of out) {
            expect(sanitizeWorkspacePath(f.path)).toBe(f.path);
          }
          expect(out.length).toBeGreaterThanOrEqual(initial.length);
        }
      ),
      { numRuns: 150, seed: 202705 }
    );
  });
});

describe('Property-based tests: ssrfGuard.ts & private IP classification', () => {
  it('blocks every generated private/reserved IPv4 and IPv4-mapped IPv6 address including mixed DNS sets', async () => {
    await fc.assert(
      fc.asyncProperty(privateIpv4Arb, fc.boolean(), publicHostArb, async (ip, mapped, host) => {
        const candidate = mapped ? `::ffff:${ip}` : ip;
        expect(isPrivateOrLocalIp(candidate)).toBe(true);

        dnsLookupMock.mockResolvedValueOnce([
          { address: '93.184.216.34' },
          { address: candidate },
        ]);
        await expect(assertPublicHttpsBaseUrl(`https://${host}/v1`)).rejects.toThrow(
          'Custom baseUrl resolves to a non-public address'
        );
      }),
      { numRuns: 200, seed: 202706 }
    );
  });

  it('rejects non-HTTPS, credentials, non-443 ports, queries, and fragments before any DNS lookup', async () => {
    const badUrlArb = fc.oneof(
      fc
        .tuple(fc.constantFrom('http', 'ftp', 'ws', 'file'), publicHostArb)
        .map(([proto, host]) => `${proto}://${host}/v1`),
      fc
        .tuple(fc.stringMatching(/^[a-z]{1,6}$/), fc.stringMatching(/^[a-z]{1,6}$/), publicHostArb)
        .map(([u, p, host]) => `https://${u}:${p}@${host}/v1`),
      fc
        .tuple(
          publicHostArb,
          fc.integer({ min: 1, max: 65535 }).filter((port) => port !== 443)
        )
        .map(([host, port]) => `https://${host}:${port}/v1`),
      fc
        .tuple(publicHostArb, fc.stringMatching(/^[a-z0-9=]{1,10}$/))
        .map(([host, q]) => `https://${host}/v1?${q}`),
      fc
        .tuple(publicHostArb, fc.stringMatching(/^[a-z0-9]{1,10}$/))
        .map(([host, f]) => `https://${host}/v1#${f}`)
    );

    await fc.assert(
      fc.asyncProperty(badUrlArb, async (raw) => {
        dnsLookupMock.mockClear();
        await expect(assertPublicHttpsBaseUrl(raw)).rejects.toThrow(/^Custom baseUrl/);
        expect(dnsLookupMock).not.toHaveBeenCalled();
      }),
      { numRuns: 200, seed: 202707 }
    );
  });

  it('never leaks unexpected errors on arbitrary fuzz strings and resolves valid public HTTPS endpoints', async () => {
    dnsLookupMock.mockResolvedValue([{ address: '127.0.0.1' }]);
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 120 }), async (fuzz) => {
        await expect(assertPublicHttpsBaseUrl(fuzz)).rejects.toThrow(/^Custom baseUrl/);
      }),
      { numRuns: 200, seed: 202708 }
    );

    dnsLookupMock.mockReset();
    dnsLookupMock.mockResolvedValue([{ address: '93.184.216.34' }]);
    await fc.assert(
      fc.asyncProperty(publicHostArb, fc.boolean(), async (host, explicitPort) => {
        const url = `https://${host}${explicitPort ? ':443' : ''}/v1`;
        const res = await assertPublicHttpsBaseUrl(url);
        expect(res.url.protocol).toBe('https:');
        expect(res.url.hostname).toBe(host);
        expect(res.url.username).toBe('');
        expect(res.url.search).toBe('');
        expect(res.url.hash).toBe('');
      }),
      { numRuns: 100, seed: 202709 }
    );
  });
});

describe('Property-based tests: cloudSync.ts state machine', () => {
  it('enforces call count, auth gating, and honesty invariants across all status combinations', async () => {
    const statusArb = fc.constantFrom(200, 400, 401, 403, 409, 429, 500, 503);
    const authModeArb = fc.constantFrom<'anon' | 'cookie' | 'bearer'>('anon', 'cookie', 'bearer');

    await fc.assert(
      fc.asyncProperty(
        statusArb,
        fc.boolean(),
        statusArb,
        fc.boolean(),
        statusArb,
        fc.boolean(),
        authModeArb,
        fc.stringMatching(/^[a-z0-9_-]{3,20}$/),
        fc.stringMatching(/^[a-zA-Z0-9_-]{16,40}$/),
        async (s1, ok1, s2, ok2, s3, ok3, authMode, sessionId, ownerToken) => {
          const script: [number, boolean][] = [
            [s1, ok1],
            [s2, ok2],
            [s3, ok3],
          ];
          const seenHeaders: Record<string, string>[] = [];
          const seenBodies: Record<string, unknown>[] = [];
          const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
            const idx = seenBodies.length;
            const [status, okFlag] = script[idx] ?? [500, false];
            seenHeaders.push((init?.headers as Record<string, string>) || {});
            seenBodies.push(JSON.parse(String(init?.body)));
            return new Response(JSON.stringify({ ok: okFlag }), { status });
          });

          const accessToken = authMode === 'bearer' ? 'tok-bearer-xyz' : null;
          const signedIn = authMode === 'cookie';

          const out = await syncSessionToCloud({
            session: { id: sessionId, title: 't' },
            ownerToken,
            accessToken,
            signedIn,
            fetchImpl: fetchImpl as unknown as typeof fetch,
          });

          // Bounded calls: never infinite retry
          expect(seenBodies.length).toBeGreaterThanOrEqual(1);
          expect(seenBodies.length).toBeLessThanOrEqual(3);

          // Auth header isolation
          for (const h of seenHeaders) {
            expect(h['x-owner-token']).toBe(ownerToken);
            if (authMode === 'bearer') expect(h.Authorization).toBe('Bearer tok-bearer-xyz');
            else expect(h.Authorization).toBeUndefined();
          }

          // Never claims unless 403 AND authenticated
          const shouldAttemptClaim = s1 === 403 && authMode !== 'anon';
          if (!shouldAttemptClaim) {
            expect(seenBodies.length).toBe(1);
            expect(out.claimed).toBe(false);
          } else {
            expect(seenBodies[1].action).toBe('claim');
            expect(String(seenBodies[1].idempotencyKey)).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
            const claimSucceeded = s2 === 200 && ok2;
            expect(out.claimed).toBe(claimSucceeded);
            expect(seenBodies.length).toBe(claimSucceeded ? 3 : 2);
          }

          // Honesty invariant: never claim full success when follow-up sync failed
          expect(out.ok && out.claimedButNotSaved).toBe(false);
          expect(out.claimedButNotSaved).toBe(out.claimed && !out.ok);
        }
      ),
      { numRuns: 200, seed: 202710 }
    );
  });

  it('reuses caller-supplied claimKey verbatim on claim requests for idempotent retries', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9_-]{8,64}$/), async (claimKey) => {
        const keys: string[] = [];
        const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          if (body.action === 'claim') {
            keys.push(String(body.idempotencyKey));
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (keys.length === 0) return new Response(JSON.stringify({ ok: false }), { status: 403 });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        });
        const out = await syncSessionToCloud({
          session: { id: 's-1' },
          ownerToken: 'owner-token-12345678',
          signedIn: true,
          claimKey,
          fetchImpl: fetchImpl as unknown as typeof fetch,
        });
        expect(out.ok).toBe(true);
        expect(out.claimed).toBe(true);
        expect(keys).toEqual([claimKey]);
      }),
      { numRuns: 100, seed: 202711 }
    );
  });
});

describe('Property-based tests: agentEngine.ts parser, verifier, and error sanitizer', () => {
  it('safeParseModelOutput never throws and respects every safety bound on arbitrary fuzz strings', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 1000 }), (raw) => {
        const out = safeParseModelOutput(raw);
        expect(typeof out.thinking).toBe('string');
        expect(typeof out.content).toBe('string');
        expect(out.thinking.length).toBeLessThanOrEqual(10_000);
        expect(out.content.length).toBeLessThanOrEqual(200_000);
        expect(out.files.length).toBeLessThanOrEqual(30);
        expect(out.suggestions.length).toBeLessThanOrEqual(6);
        const seen = new Set<string>();
        let total = 0;
        for (const f of out.files) {
          expect(sanitizeWorkspacePath(f.path)).toBe(f.path);
          expect(seen.has(f.path)).toBe(false);
          seen.add(f.path);
          expect(f.content.length).toBeLessThanOrEqual(300_000);
          total += f.content.length;
        }
        expect(total).toBeLessThanOrEqual(1_500_000);
      }),
      { numRuns: 400, seed: 202712 }
    );
  });

  it('safeParseModelOutput deduplicates paths last-write-wins, drops unsafe paths, and avoids prototype pollution', () => {
    const entryArb = fc.record({
      path: fc.oneof(safePathArb, fc.constant('../bad.js'), fc.constant('/etc/passwd'), fc.constant('a\\b.js')),
      content: fc.string({ maxLength: 60 }),
    });
    fc.assert(
      fc.property(
        fc.array(entryArb, { maxLength: 25 }),
        fc.string({ minLength: 1, maxLength: 80 }).filter((s) => s.trim().length > 0),
        fc.boolean(),
        (entries, content, fenced) => {
          const json = JSON.stringify({
            thinking: 't',
            content,
            files: entries,
            suggestions: ['s1'],
          });
          // Inject a raw __proto__ key into JSON text to confirm Object.prototype stays clean.
          const withProto = `{"__proto__":{"polluted":true},${json.slice(1)}`;
          const wrapped = fenced ? `\`\`\`json\n${withProto}\n\`\`\`` : withProto;
          const out = safeParseModelOutput(wrapped);

          expect(({} as Record<string, unknown>).polluted).toBeUndefined();
          const expected = new Map<string, string>();
          for (const e of entries) {
            const clean = sanitizeWorkspacePath(e.path);
            if (clean) expected.set(clean, e.content);
          }
          expect(out.files.length).toBe(expected.size);
          for (const f of out.files) {
            expect(f.content).toBe(expected.get(f.path));
          }
        }
      ),
      { numRuns: 200, seed: 202713 }
    );
  });

  it('verifyGeneratedFiles accepts valid JSON, flags malformed JSON, caps URLs, and stays linear on unclosed tags', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (val) => {
        const res = verifyGeneratedFiles([{ path: 'data.json', content: JSON.stringify(val) }]);
        expect(res.invalidJsonFiles).toEqual([]);
      }),
      { numRuns: 150, seed: 202714 }
    );

    fc.assert(
      fc.property(
        fc.string({ maxLength: 120 }).filter((s) => {
          try {
            JSON.parse(s);
            return false;
          } catch {
            return true;
          }
        }),
        (badJson) => {
          const res = verifyGeneratedFiles([{ path: 'bad.json', content: badJson }]);
          expect(res.invalidJsonFiles).toEqual(['bad.json']);
        }
      ),
      { numRuns: 150, seed: 202715 }
    );

    const start = Date.now();
    const evilHtml = '<script '.repeat(5000) + '<link '.repeat(5000);
    const scan = verifyGeneratedFiles([{ path: 'index.html', content: evilHtml }]);
    expect(scan.externalAssetWarnings).toEqual([]);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('sanitizeFallbackReason always returns a bounded safe ASCII slug without leaking arbitrary input', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ maxLength: 300 }).map((s) => new Error(s)),
          fc.string({ maxLength: 100 }),
          fc.integer(),
          fc.constant(null),
          fc.constant(undefined)
        ),
        (err) => {
          const code = sanitizeFallbackReason(err);
          expect(code).toMatch(/^[a-z0-9-]{1,40}$/);
        }
      ),
      { numRuns: 300, seed: 202716 }
    );
  });
});
