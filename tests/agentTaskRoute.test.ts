import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('@/lib/requireAuth', () => ({ requireUser: vi.fn() }));
vi.mock('@/lib/rateLimit', () => ({ enforceRateLimit: vi.fn(), clientKey: () => 'test-ip' }));
vi.mock('@/lib/agentAllowance', () => ({ admitAgent: vi.fn() }));
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/agentTaskStore')>(), resolveAgentTask: vi.fn() }));
import { requireUser } from '@/lib/requireAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { admitAgent } from '@/lib/agentAllowance';
import { resolveAgentTask } from '@/lib/agentTaskStore';
import { POST } from '@/app/api/agent/route';

const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function req(extra: Record<string, unknown> = {}) {
  return new NextRequest('http://localhost/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'build a page', mode: 'agent', apiSettings: { provider: 'builtin' }, ...extra }) });
}
beforeEach(() => {
  vi.mocked(requireUser).mockResolvedValue({ ok: true, user: { id: 'user-a' } });
  vi.mocked(enforceRateLimit).mockResolvedValue({ ok: true, remaining: 10, retryAfterSec: 0 });
  vi.mocked(admitAgent).mockResolvedValue(null);
  vi.mocked(resolveAgentTask).mockResolvedValue(task);
});
afterEach(() => vi.restoreAllMocks());
describe('agent task identity', () => {
  it('authenticates before task creation and validates input', async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({ ok: false, response: NextResponse.json({}, { status: 401 }) });
    expect((await POST(req())).status).toBe(401);
    expect(vi.mocked(resolveAgentTask)).not.toHaveBeenCalled();
    expect((await POST(req({ taskId: 'not-uuid' }))).status).toBe(400);
    expect((await POST(req({ sessionId: '../bad' }))).status).toBe(400);
  });
  it('returns the resolved task header for ordinary and streaming responses', async () => {
    const json = await POST(req({ sessionId: 'sess-one' }));
    expect(json.status).toBe(200);
    expect(json.headers.get('x-agent-task-id')).toBe(task);
    expect(vi.mocked(resolveAgentTask)).toHaveBeenCalledWith('user-a', null, 'sess-one');
    const stream = await POST(req({ taskId: task, stream: true }));
    expect(stream.headers.get('x-agent-task-id')).toBe(task);
    expect(stream.headers.get('content-type')).toContain('text/event-stream');
    await stream.text();
    expect(vi.mocked(resolveAgentTask)).toHaveBeenCalledWith('user-a', task, null);
  });
  it('uses one 404 for unavailable tasks or sessions and fails closed on storage errors', async () => {
    vi.mocked(resolveAgentTask).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('down'));
    expect((await POST(req({ taskId: task }))).status).toBe(404);
    expect((await POST(req({ sessionId: 'sess-other' }))).status).toBe(404);
    expect((await POST(req())).status).toBe(503);
  });
});
