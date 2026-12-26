import { describe, expect, it } from 'vitest';
import {
  PCP_MODULES,
  PCP_NEVER_OPERATIONS,
  grantableModuleIds,
  getPcpModule,
} from '@/lib/pcp/catalog';
import {
  PCP_TOKEN_RE,
  createMemoryPcpGrantStore,
  isPcpEnabled,
  listUserGrants,
  mintGrant,
  normalizeGrantModules,
  revokeUserGrant,
  verifyPcpGrant,
} from '@/lib/pcp/grants';

const NOW = Date.parse('2026-12-26T12:00:00Z');

describe('PCP catalog honesty', () => {
  it('grants only available modules of phases 1–2 (agent.ask is the one quota-bound write)', () => {
    for (const id of grantableModuleIds()) {
      const mod = getPcpModule(id)!;
      expect(mod.available, id).toBe(true);
      expect(mod.phase, id).toBeLessThanOrEqual(2);
      // الاستثناء الوحيد المقصود: agent.ask يكتب أثرًا واحدًا محكومًا بالحصة (لا أدوات).
      if (id !== 'agent.ask') expect(mod.kind, id).toBe('read');
    }
    expect(grantableModuleIds()).toContain('core.read');
    // المرحلة 2 (2026-12-26): قراءات الموصلات + الجلسات أصبحت قابلة للمنح.
    expect(grantableModuleIds()).toContain('github.repo.read');
    expect(grantableModuleIds()).toContain('workspace.sessions.read');
    expect(grantableModuleIds()).toContain('agent.ask');
    expect(grantableModuleIds()).not.toContain('core.write');
  });

  it('keeps every owner-exclusive operation outside the grantable set forever', () => {
    const grantable = new Set(grantableModuleIds());
    for (const never of PCP_NEVER_OPERATIONS) {
      expect(grantable.has(never.id)).toBe(false);
      expect(getPcpModule(never.id)).toBeNull();
    }
    // future modules are spelled out, not silently absent
    expect(getPcpModule('core.write')?.phase).toBe(3);
    expect(getPcpModule('agent.ask')?.available).toBe(true); // delivered quota-bound in phase 2 extension
    expect(PCP_MODULES.some((m) => m.phase === 4)).toBe(true);
  });

  it('rejects unknown and not-yet-available modules by name', () => {
    expect(normalizeGrantModules(['nope']).ok).toBe(false);
    const write = normalizeGrantModules(['core.write']);
    expect(write.ok).toBe(false);
    if (!write.ok) expect(write.error).toBe('pcp-module-unavailable');
  });

  it('always adds core.read and dedupes', () => {
    const res = normalizeGrantModules(['health.read', 'health.read']);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.modules).toEqual(['core.read', 'health.read']);
  });
});

describe('PCP grants', () => {
  it('mints a spec-shaped token and stores only its hash', async () => {
    const store = createMemoryPcpGrantStore();
    const minted = await mintGrant(store, {
      userId: 'user-1',
      modules: ['health.read'],
      ttlMinutes: 60,
      now: NOW,
    });
    expect(minted.ok).toBe(true);
    if (!minted.ok) return;
    expect(minted.token).toMatch(PCP_TOKEN_RE);
    expect(minted.grant.modules).toContain('core.read');
    expect(minted.urlPath).toBe(`/api/pcp/0.5/${minted.token}`);
    // raw token appears nowhere in the store: keys are hashes only
    expect(store.dumpHashes()).not.toContain(minted.token);
    for (const hash of store.dumpHashes()) expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('verifies until expiry, then fails closed', async () => {
    const store = createMemoryPcpGrantStore();
    const minted = await mintGrant(store, { userId: 'u', modules: [], ttlMinutes: 5, now: NOW });
    expect(minted.ok).toBe(true);
    if (!minted.ok) return;
    expect((await verifyPcpGrant(store, minted.token, NOW)).ok).toBe(true);
    const later = NOW + 6 * 60_000;
    const expired = await verifyPcpGrant(store, minted.token, later);
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.reason).toBe('expired');
    expect((await verifyPcpGrant(store, 'x'.repeat(22), NOW)).ok).toBe(false);
    expect((await verifyPcpGrant(store, 'short', NOW)).ok).toBe(false);
  });

  it('revokes only the owner’s own grant and lists it no more', async () => {
    const store = createMemoryPcpGrantStore();
    const minted = await mintGrant(store, { userId: 'owner', modules: ['learn.read'], now: NOW });
    expect(minted.ok).toBe(true);
    if (!minted.ok) return;
    expect(await revokeUserGrant(store, 'someone-else', minted.grant.id)).toBe(false);
    expect((await verifyPcpGrant(store, minted.token, NOW)).ok).toBe(true);
    expect(await revokeUserGrant(store, 'owner', minted.grant.id)).toBe(true);
    expect((await verifyPcpGrant(store, minted.token, NOW)).ok).toBe(false);
    expect(await listUserGrants(store, 'owner', NOW)).toHaveLength(0);
  });

  it('enforces the per-user grant ceiling', async () => {
    const store = createMemoryPcpGrantStore();
    for (let i = 0; i < 20; i += 1) {
      const res = await mintGrant(store, { userId: 'u', modules: [], now: NOW });
      expect(res.ok).toBe(true);
    }
    const over = await mintGrant(store, { userId: 'u', modules: [], now: NOW });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error).toBe('pcp-grant-limit');
  });

  it('is disabled unless PCP_ENABLED is exactly true', () => {
    expect(isPcpEnabled({})).toBe(false);
    expect(isPcpEnabled({ PCP_ENABLED: 'false' })).toBe(false);
    expect(isPcpEnabled({ PCP_ENABLED: '1' })).toBe(false);
    expect(isPcpEnabled({ PCP_ENABLED: ' true ' })).toBe(true);
  });
});
