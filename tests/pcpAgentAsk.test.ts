import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/agentQuota', () => ({
  quotaEnforcementEnabled: vi.fn(),
  beginAgentQuota: vi.fn(),
  settleAgentQuota: vi.fn(async () => 'kept'),
}));
vi.mock('@/lib/agentEngine', () => ({
  runExternalLLM: vi.fn(),
}));

import { askViaPcpLink, type PcpAgentAskInput, type PcpAgentAskResult } from '@/lib/pcp/agentAsk';
import {
  beginAgentQuota,
  quotaEnforcementEnabled,
  settleAgentQuota,
} from '@/lib/agentQuota';
import { runExternalLLM, type AgentTurnResult } from '@/lib/agentEngine';
import { handlePcpGet } from '@/lib/pcp/dispatch';
import { createMemoryPcpGrantStore, mintGrant } from '@/lib/pcp/grants';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const mockedEnforcement = vi.mocked(quotaEnforcementEnabled);
const mockedBegin = vi.mocked(beginAgentQuota);
const mockedSettle = vi.mocked(settleAgentQuota);
const mockedLLM = vi.mocked(runExternalLLM);

function fullResult(overrides: Partial<AgentTurnResult> = {}): AgentTurnResult {
  return {
    thinking: '',
    thinkingDurationMs: 0,
    toolCalls: [],
    content: 'جواب تجريبي',
    modelLabel: 'Fake · test',
    simulated: false,
    suggestions: [],
    terminalOutput: [],
    ...overrides,
  };
}

describe('agent.ask — عقد الحصة الحقيقي (askViaPcpLink)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedEnforcement.mockReturnValue(true);
    mockedBegin.mockResolvedValue({ ok: true, pending: { userId: 'owner-1', requestId: 'req-1' } });
    mockedSettle.mockResolvedValue('kept');
    mockedLLM.mockResolvedValue(fullResult());
  });

  it('الفرض مطفأ: رفض quota-unavailable بلا حجزٍ وبلا نموذج', async () => {
    mockedEnforcement.mockReturnValue(false);
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'مرحبا' });
    expect(res).toEqual({ kind: 'quota-unavailable' });
    expect(mockedBegin).not.toHaveBeenCalled();
    expect(mockedLLM).not.toHaveBeenCalled();
  });

  it('رفض حجز 503: quota-unavailable والنموذج لا يُستدعى', async () => {
    mockedBegin.mockResolvedValue({ ok: false, denial: { status: 503, error: 'quota-unavailable' } });
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'مرحبا' });
    expect(res).toEqual({ kind: 'quota-unavailable' });
    expect(mockedLLM).not.toHaveBeenCalled();
  });

  it('رفض حجز 429: quota-exhausted مع ثواني الإعادة', async () => {
    mockedBegin.mockResolvedValue({ ok: false, denial: { status: 429, error: 'quota_exceeded', retryAfterSec: 45 } });
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'مرحبا' });
    expect(res).toEqual({ kind: 'quota-exhausted', retryAfterSec: 45 });
    expect(mockedLLM).not.toHaveBeenCalled();
  });

  it('نموذج فارغ: provider-unavailable وتسوية استرداد 503', async () => {
    mockedLLM.mockResolvedValue(null);
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'مرحبا' });
    expect(res).toEqual({ kind: 'provider-unavailable' });
    expect(mockedSettle).toHaveBeenCalledWith({ userId: 'owner-1', requestId: 'req-1' }, 503);
  });

  it('إجابة محاكاة: provider-unavailable وتسوية استرداد — لا أجوبة مزيفة عبر الرابط', async () => {
    mockedLLM.mockResolvedValue(fullResult({ simulated: true, content: 'إجابة وهمية' }));
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'مرحبا' });
    expect(res).toEqual({ kind: 'provider-unavailable' });
    expect(mockedSettle).toHaveBeenCalledWith({ userId: 'owner-1', requestId: 'req-1' }, 503);
  });

  it('استثناء النموذج: provider-unavailable وتسوية 502 بلا تسريب رسالة الخطأ', async () => {
    mockedLLM.mockRejectedValue(new Error('upstream CANARY_BOOM'));
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'مرحبا' });
    expect(res).toEqual({ kind: 'provider-unavailable' });
    expect(mockedSettle).toHaveBeenCalledWith({ userId: 'owner-1', requestId: 'req-1' }, 502);
    expect(JSON.stringify(res)).not.toContain('CANARY');
  });

  it('نجاح مع PII: المُرسَل للمزوّد مموّه والرد مُستعاد محليًا والتسوية 200', async () => {
    let capturedPrompt = '';
    mockedLLM.mockImplementation(async (prompt: string) => {
      capturedPrompt = prompt;
      return fullResult({ content: 'تم الإرسال إلى [EMAIL_1] بنجاح' });
    });
    const res = await askViaPcpLink({ userId: 'owner-1', prompt: 'راسلني على canary@example.com من فضلك' });
    expect(capturedPrompt).toContain('[EMAIL_1]');
    expect(capturedPrompt).not.toContain('canary@example.com');
    expect(res.kind).toBe('answer');
    if (res.kind === 'answer') {
      expect(res.answer).toContain('canary@example.com');
      expect(res.answer).not.toContain('[EMAIL_1]');
      expect(res.modelLabel).toBe('Fake · test');
    }
    expect(mockedSettle).toHaveBeenCalledWith({ userId: 'owner-1', requestId: 'req-1' }, 200);
  });

  it('هوية معفاة (pending null): يمر النموذج والتسوية تستلم null بحالة النجاح', async () => {
    mockedBegin.mockResolvedValue({ ok: true, pending: null });
    const res = await askViaPcpLink({ userId: 'admin-1', prompt: 'مرحبا' });
    expect(res.kind).toBe('answer');
    expect(mockedSettle).toHaveBeenCalledWith(null, 200);
  });
});

describe('agent.ask — خرائط الموزّع', () => {
  async function setup(modules: string[]) {
    const store = createMemoryPcpGrantStore();
    const minted = await mintGrant(store, { userId: 'owner-1', modules, ttlMinutes: 60, now: NOW });
    if (!minted.ok) throw new Error('mint failed in test setup');
    return { store, token: minted.token, baseUrl: `https://celasay.example/api/pcp/0.5/${minted.token}` };
  }

  async function askWith(
    s: Awaited<ReturnType<typeof setup>>,
    dep: ((input: PcpAgentAskInput) => Promise<PcpAgentAskResult>) | undefined,
    query: string
  ) {
    return handlePcpGet(
      { store: s.store, now: NOW, agentAsk: dep },
      { token: s.token, segments: ['agent', 'ask'], query: new URLSearchParams(query), baseUrl: s.baseUrl }
    );
  }

  it('بلا وحدة agent.ask: 403 والقارئ لا يُستدعى', async () => {
    const s = await setup(['health.read']);
    const dep = vi.fn(async (): Promise<PcpAgentAskResult> => ({ kind: 'answer', answer: 'x', modelLabel: 'm' }));
    const res = await askWith(s, dep, 'q=مرحبا');
    expect(res.status).toBe(403);
    expect(res.body).toContain('SCOPE_DENIED');
    expect(dep).not.toHaveBeenCalled();
  });

  it('نجاح: 200 بالإجابة والوسم وتمرير مالك المنح والسؤال', async () => {
    const s = await setup(['agent.ask']);
    const dep = vi.fn(async (): Promise<PcpAgentAskResult> => ({ kind: 'answer', answer: 'الجواب', modelLabel: 'Fake · test' }));
    const res = await askWith(s, dep, 'q=سؤال؟');
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body) as { ok: boolean; answer: string; modelLabel: string };
    expect(parsed).toEqual({ ok: true, answer: 'الجواب', modelLabel: 'Fake · test' });
    expect(dep).toHaveBeenCalledWith({ userId: 'owner-1', prompt: 'سؤال؟' });
  });

  it('quota-unavailable ← 503 agent-quota-unavailable', async () => {
    const s = await setup(['agent.ask']);
    const res = await askWith(s, async () => ({ kind: 'quota-unavailable' }), 'q=مرحبا');
    expect(res.status).toBe(503);
    expect(res.body).toContain('agent-quota-unavailable');
  });

  it('quota-exhausted ← 429 agent-quota-exhausted مع ثواني الانتظار', async () => {
    const s = await setup(['agent.ask']);
    const res = await askWith(s, async () => ({ kind: 'quota-exhausted', retryAfterSec: 45 }), 'q=مرحبا');
    expect(res.status).toBe(429);
    expect(res.body).toContain('agent-quota-exhausted');
    expect(res.body).toContain('45');
  });

  it('provider-unavailable ← 503 agent-provider-unavailable', async () => {
    const s = await setup(['agent.ask']);
    const res = await askWith(s, async () => ({ kind: 'provider-unavailable' }), 'q=مرحبا');
    expect(res.status).toBe(503);
    expect(res.body).toContain('agent-provider-unavailable');
  });

  it('غياب التبعية أو رميها: 503 agent-ask-unavailable بلا تسريب', async () => {
    const s = await setup(['agent.ask']);
    const missing = await askWith(s, undefined, 'q=مرحبا');
    expect(missing.status).toBe(503);
    expect(missing.body).toContain('agent-ask-unavailable');
    const throwing = await askWith(s, async () => { throw new Error('CANARY_BOOM'); }, 'q=مرحبا');
    expect(throwing.status).toBe(503);
    expect(throwing.body).toContain('agent-ask-unavailable');
    expect(throwing.body).not.toContain('CANARY');
  });

  it('q غائب أو فوق 1000 حرف: 400 والقارئ لا يُستدعى', async () => {
    const s = await setup(['agent.ask']);
    const dep = vi.fn(async (): Promise<PcpAgentAskResult> => ({ kind: 'answer', answer: 'x', modelLabel: 'm' }));
    expect((await askWith(s, dep, '')).status).toBe(400);
    expect((await askWith(s, dep, `q=${'x'.repeat(1001)}`)).status).toBe(400);
    expect(dep).not.toHaveBeenCalled();
  });
});
