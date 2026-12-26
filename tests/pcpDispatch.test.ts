import { describe, expect, it } from 'vitest';
import { handlePcpGet } from '@/lib/pcp/dispatch';
import { createMemoryPcpGrantStore, mintGrant } from '@/lib/pcp/grants';

const NOW = Date.parse('2026-12-26T12:00:00Z');

async function setup(modules: string[]) {
  const store = createMemoryPcpGrantStore();
  const minted = await mintGrant(store, { userId: 'owner-1', modules, ttlMinutes: 60, now: NOW });
  if (!minted.ok) throw new Error('mint failed in test setup');
  return {
    store,
    token: minted.token,
    baseUrl: `https://celasay.example/api/pcp/0.5/${minted.token}`,
  };
}

describe('PCP dispatch — entry and discovery', () => {
  it('serves a spec-shaped first page listing only granted actions', async () => {
    const { store, token, baseUrl } = await setup(['health.read', 'learn.read']);
    const res = await handlePcpGet({ store, now: NOW, commit: 'abc1234', branch: 'main' }, {
      token,
      segments: [],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(res.status).toBe(200);
    expect(res.body).toContain('PCP: 0.5');
    expect(res.body).toContain('MODULES: core.read health.read learn.read');
    expect(res.body).toContain('NEXT health');
    expect(res.body).toContain('NEXT learn');
    expect(res.body).not.toContain('nexus');
    expect(res.body).toContain('COMMIT: abc1234');
  });

  it('help advertises granted operations and never future or never modules', async () => {
    const { store, token, baseUrl } = await setup(['arabic.cell']);
    const res = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['help'],
      query: new URLSearchParams('format=json'),
      baseUrl,
    });
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body) as { actions: { op: string }[] };
    const ops = parsed.actions.map((a) => a.op);
    expect(ops).toContain('arabic');
    expect(ops).not.toContain('agent-ask');
    expect(ops).not.toContain('pcp-batch');
    expect(ops).not.toContain('data-purge');
  });

  it('rejects expired and forged links with one generic 401', async () => {
    const { store, token, baseUrl } = await setup([]);
    const forged = await handlePcpGet({ store, now: NOW }, {
      token: 'A'.repeat(22),
      segments: [],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(forged.status).toBe(401);

    const later = await handlePcpGet({ store, now: NOW + 61 * 60_000 }, {
      token,
      segments: [],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(later.status).toBe(401);
    expect(later.body).toContain('invalid-or-expired-link');
  });
});

describe('PCP dispatch — scoped operations', () => {
  it('denies a module the grant does not hold (403) and unknowns (404)', async () => {
    const { store, token, baseUrl } = await setup(['health.read']);
    const denied = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['nexus'],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(denied.status).toBe(403);
    expect(denied.body).toContain('SCOPE_DENIED');

    const unknown = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['made-up-route'],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(unknown.status).toBe(404);
    // future write surface is indistinguishable from invented routes
    const future = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['n', 'AbCdEfGh12345678', 'batch', 'x'],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(future.status).toBe(404);
  });

  it('runs the Arabic cells and bounds rank input', async () => {
    const { store, token, baseUrl } = await setup(['arabic.cell']);
    const normalized = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['arabic', 'normalize'],
      query: new URLSearchParams({ text: 'أحمد' }),
      baseUrl,
    });
    expect(normalized.status).toBe(200);
    expect(normalized.body).toContain('احمد');

    const ranked = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['arabic', 'rank'],
      query: new URLSearchParams('items=برمجة بايثون&items=طبخ منزلي&q=بايثون'),
      baseUrl,
    });
    expect(ranked.status).toBe(200);

    const missing = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['arabic', 'intent'],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(missing.status).toBe(400);
  });

  it('reports connector booleans only — never accounts or scopes', async () => {
    const { store, token, baseUrl } = await setup(['connectors.status']);
    const res = await handlePcpGet(
      {
        store,
        now: NOW,
        connectorStatus: async () => [
          { provider: 'github', connected: true },
          { provider: 'notion', connected: false },
        ],
      },
      { token, segments: ['connectors', 'status'], query: new URLSearchParams(), baseUrl }
    );
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body) as { connectors: { provider: string; connected: boolean }[] };
    expect(parsed.connectors.find((c) => c.provider === 'github')?.connected).toBe(true);
    expect(parsed.connectors.find((c) => c.provider === 'linear')?.connected).toBe(false);
    expect(res.body).not.toContain('account');
    expect(res.body).not.toContain('scope');
    expect(res.body).not.toContain('owner-1');
  });

  it('serves health and learn summaries inside their scopes', async () => {
    const { store, token, baseUrl } = await setup(['health.read', 'learn.read', 'nexus.read']);
    const health = await handlePcpGet({ store, now: NOW, commit: 'def5678' }, {
      token,
      segments: ['health'],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(health.status).toBe(200);
    expect(health.body).toContain('def5678');
    expect(health.body).toContain('"readonly":true');

    const learn = await handlePcpGet({ store, now: NOW }, {
      token,
      segments: ['learn'],
      query: new URLSearchParams(),
      baseUrl,
    });
    expect(learn.status).toBe(200);
    expect(learn.body).toContain('/learn/ai-history');
    expect(learn.body).toContain('/learn/elzero-journey');
  });
});
