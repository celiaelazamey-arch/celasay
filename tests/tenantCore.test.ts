import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/supabase/route';
import { POST as agent } from '@/app/api/agent/route';
import { DEFAULT_SUPABASE_PROJECT_REF, DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import { admitAgent, allowanceReport } from '@/lib/agentAllowance';
import { blockProjectTraffic, canProvision, projectStatus, provisioningEnabled, provisioningState } from '@/lib/tenantPolicy';
import { TEST_USER, TEST_ACCESS_TOKEN } from './helpers/authStub';

const redis = vi.hoisted(() => ({ exec: vi.fn(), createScript: () => ({ exec: redis.exec }), mget: vi.fn() }));
vi.mock('@/lib/redis', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/redis')>(), getRedis: () => redis }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks(); });
function prepare() {
  vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', DEFAULT_SUPABASE_PROJECT_REF);
  vi.stubEnv('CELASAY_PROVISIONING', 'true');
  vi.stubEnv('CELASAY_PROVISIONING_USER_IDS', TEST_USER.id);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', DEFAULT_SUPABASE_URL);
  vi.stubEnv('SUPABASE_URL', DEFAULT_SUPABASE_URL);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', crypto.randomUUID());
}
function request(path = 'supabase') {
  return new NextRequest(`https://example.invalid/api/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
    body: JSON.stringify({ action: 'provision', userId: 'other-person', prompt: 'write a poem', lang: 'en' }),
  });
}
function caps() {
  vi.stubEnv('AGENT_USER_DAY_UNITS', '10');
  vi.stubEnv('AGENT_PLATFORM_DAY_UNITS', '20');
  vi.stubEnv('AGENT_PLATFORM_MONTH_UNITS', '100');
}

describe('tenant rollout', () => {
  it('fails closed in production when the approved project pin is missing and provisioning is disabled', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', '');
    vi.stubEnv('CELASAY_PROVISIONING', 'false');

    expect(projectStatus()).toBe('unapproved');
    expect(blockProjectTraffic()).toBe(true);
  });

  it('allows an unpinned project only for explicit local development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', 'development');
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', '');
    vi.stubEnv('CELASAY_PROVISIONING', 'false');

    expect(projectStatus()).toBe('unapproved');
    expect(blockProjectTraffic()).toBe(false);
  });

  it('rejects a different project before contacting either upstream', async () => {
    prepare();
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('SUPABASE_URL', DEFAULT_SUPABASE_URL + '.invalid');
    expect(projectStatus()).toBe('mismatch');
    expect((await POST(request())).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv('CELASAY_APPROVED_PROJECT_REF', '');
    expect(canProvision(TEST_USER.id)).toBe(false);
    expect((await POST(request())).status).toBe(503);
  });
  it('fails closed for missing, malformed, wildcard or oversized pilot lists', () => {
    prepare();
    for (const value of [undefined, '', '*', `${TEST_USER.id},`, `${TEST_USER.id},bad`, Array(101).fill(TEST_USER.id).join(',')]) {
      vi.stubEnv('CELASAY_PROVISIONING_USER_IDS', value);
      expect(canProvision(TEST_USER.id)).toBe(false);
    }
    vi.stubEnv('CELASAY_PROVISIONING_USER_IDS', ` ${crypto.randomUUID()}, ${TEST_USER.id} `);
    expect(canProvision(TEST_USER.id)).toBe(true);
    vi.stubEnv('CELASAY_PROVISIONING', 'false');
    expect(canProvision(TEST_USER.id)).toBe(false);
  });
  it('opens provisioning to every verified account only while pinned to the approved project', async () => {
    prepare();
    vi.stubEnv('CELASAY_PROVISIONING', 'open');
    vi.stubEnv('CELASAY_PROVISIONING_USER_IDS', '');
    const stranger = crypto.randomUUID();
    expect(provisioningState()).toBe('open');
    expect(canProvision(stranger)).toBe(true);
    expect(canProvision('')).toBe(false);
    expect(provisioningEnabled()).toBe(true);
    // A mismatched or unpinned project still blocks traffic and grants nobody.
    vi.stubEnv('SUPABASE_URL', DEFAULT_SUPABASE_URL + '.invalid');
    expect(provisioningState()).toBe('blocked');
    expect(canProvision(stranger)).toBe(false);
    expect(provisioningEnabled()).toBe(false);
    expect(blockProjectTraffic()).toBe(true);
  });
  it('does not arm agent cost limits when the rollout is open and no caps are set', async () => {
    prepare();
    vi.stubEnv('CELASAY_PROVISIONING', 'open');
    expect(await admitAgent(crypto.randomUUID(), 'direct')).toBeNull();
    expect(await allowanceReport()).toMatchObject({ enabled: false });
    // The pilot value `true` still counts as limits-on and fails closed without caps.
    vi.stubEnv('CELASAY_PROVISIONING', 'true');
    expect((await admitAgent(crypto.randomUUID(), 'direct'))?.status).toBe(503);
  });
  it('keeps normal reads available but denies direct provisioning outside the pilot', async () => {
    prepare();
    const pilot = crypto.randomUUID();
    vi.stubEnv('CELASAY_PROVISIONING_USER_IDS', pilot);
    const upstream = vi.fn().mockResolvedValueOnce(Response.json(TEST_USER))
      .mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json(TEST_USER));
    vi.stubGlobal('fetch', upstream);
    const url = 'https://example.invalid/api/supabase';
    const headers = { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` };
    const list = await GET(new NextRequest(url, { headers }));
    expect(await list.json()).toMatchObject({ ok: true, provisioning: false });
    const denied = await POST(new NextRequest(url, { method: 'POST', headers,
      body: JSON.stringify({ action: 'provision', userId: pilot }) }));
    expect(denied.status).toBe(503);
    expect(await denied.text()).not.toContain(pilot);
    expect(upstream).toHaveBeenCalledTimes(3);
  });
  it('uses only the verified identity and returns no service metadata', async () => {
    prepare();
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(TEST_USER))
      .mockResolvedValueOnce(Response.json({ id: 'session', created: true, extra: 'private' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await POST(request());
    expect(await result.json()).toEqual({ ok: true, id: 'session', created: true });
    expect(fetchMock.mock.calls[1][0]).toBe(`${DEFAULT_SUPABASE_URL}/rest/v1/rpc/ensure_personal_workspace`);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ p_user_id: TEST_USER.id, p_language: 'en' });
  });
  it('does not silently substitute a local success for an absent migration', async () => {
    prepare();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(TEST_USER)).mockResolvedValueOnce(Response.json({}, { status: 404 })));
    expect((await POST(request())).status).toBe(503);
  });
  it('rejects exhaustion before any model request', async () => {
    prepare(); caps(); redis.exec.mockResolvedValue(-1);
    const upstream = vi.fn().mockResolvedValueOnce(Response.json(TEST_USER)); vi.stubGlobal('fetch', upstream);
    const result = await agent(request('agent'));
    expect(result.status).toBe(429);
    expect(Number(result.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it('requires complete limits on rollout and fails closed on shared-store errors', async () => {
    prepare();
    expect((await admitAgent('a', 'direct'))?.status).toBe(503);
    caps(); redis.exec.mockRejectedValue(new Error('offline'));
    expect((await admitAgent('a', 'agent'))?.status).toBe(503);
    vi.stubEnv('AGENT_EXECUTION_PAUSED', 'true');
    expect((await admitAgent('a', 'agent'))?.error).toBe('agent-paused');
    expect(redis.exec).toHaveBeenCalledTimes(1);
  });
  it('isolates account keys, shares global counters and calculates UTC reset times', async () => {
    caps(); const now = new Date('2028-02-29T23:59:55Z');
    redis.exec.mockResolvedValueOnce(1).mockResolvedValueOnce(-3);
    expect(await admitAgent('one', 'council', now)).toBeNull();
    expect(await admitAgent('two', 'battle', now)).toMatchObject({ status: 429, retryAfterSec: 5 });
    const [a,b] = redis.exec.mock.calls;
    expect(a[0][0]).not.toBe(b[0][0]);
    expect(a[0].slice(1,3)).toEqual(b[0].slice(1,3));
    expect(a[1].slice(0,4).map(Number)).toEqual([5,10,20,100]);
    redis.mget.mockResolvedValue([12,53]);
    expect(await allowanceReport()).toMatchObject({ today: 12, thisMonth: 53 });
  });
});
