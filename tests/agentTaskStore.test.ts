import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveAgentTask } from '@/lib/agentTaskStore';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('task store RPC', () => {
  it('uses the verified user and validates the RPC response', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(task)).mockResolvedValueOnce(Response.json(null)).mockResolvedValueOnce(Response.json('not-a-uuid'));
    vi.stubGlobal('fetch', fetcher);
    expect(await resolveAgentTask('verified-user', null, 'sess-one')).toBe(task);
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ p_user_id: 'verified-user', p_task_id: null, p_session_id: 'sess-one' });
    expect(await resolveAgentTask('verified-user', task, null)).toBeNull();
    await expect(resolveAgentTask('verified-user', task, null)).rejects.toThrow('task-store-invalid-response');
  });
  it('fails closed if no service key is configured', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    await expect(resolveAgentTask('verified-user', null, null)).rejects.toThrow('task-store-unavailable');
  });
});
