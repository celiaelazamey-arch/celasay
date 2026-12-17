import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { historyForRetry, selectConversationHistory } from '@/lib/conversationHistory';
import { sanitizeSession } from '@/lib/storage';
import { POST } from '@/app/api/agent/route';
import * as requireAuth from '@/lib/requireAuth';

const initial = 'راجع https://github.com/example/project والموقع https://example.com';
const history = [
  { role: 'user', content: initial },
  ...Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` })),
];

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('bounded conversation context', () => {
  it('keeps an older URL turn and recent turns in their original roles and order', () => {
    const result = selectConversationHistory(history);
    expect(result).toHaveLength(16);
    expect(result[0]).toEqual({ role: 'user', content: initial });
    expect(result.at(-1)?.content).toBe('turn 19');
    expect(result.map((t) => t.content)).toEqual(expect.arrayContaining(['turn 6', 'turn 19']));
  });
  it('keeps the latest older URL and first user turn without inventing context', () => {
    const input = [{ role: 'user', content: 'first' }, { role: 'user', content: 'https://example.org/other' }, ...history.slice(1)];
    const result = selectConversationHistory(input);
    expect(result.slice(0, 2)).toEqual(input.slice(0, 2));
    expect(selectConversationHistory([{ role: 'system', content: 'ignored' }, null])).toEqual([]);
  });
  it('bounds individual messages and indicates truncation, preserving both ends', () => {
    const result = selectConversationHistory([{ role: 'user', content: 'start' + 'x'.repeat(5000) + 'end' }]);
    expect(result[0].content).toHaveLength(4000);
    expect(result[0].content).toMatch(/^start/);
    expect(result[0].content).toMatch(/end$/);
    expect(result[0].content).toContain('truncated');
  });
  // Characterization tests: these describe today's boundaries, not a promise
  // that omitting a user-provided URL is desirable.
  it('retains the first user URL from a 25-message conversation', () => {
    const input = Array.from({ length: 25 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: i === 0 ? 'https://example.org/first' : `turn ${i + 1}`,
    }));
    expect(selectConversationHistory(input).some((turn) => turn.content.includes('https://example.org/first'))).toBe(true);
  });

  it('keeps message five of eighteen because it falls in the recent window', () => {
    const input = Array.from({ length: 18 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: i === 4 ? 'https://example.org/fifth' : i === 2 ? 'https://example.org/older' : `turn ${i + 1}`,
    }));
    expect(selectConversationHistory(input).some((turn) => turn.content.includes('https://example.org/fifth'))).toBe(true);
  });

  it('can discard an older URL when the first message and a newer URL occupy the anchors', () => {
    const input = Array.from({ length: 25 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: i === 4 ? 'https://example.org/fifth' : i === 6 ? 'https://example.org/newer' : `turn ${i + 1}`,
    }));
    const selected = selectConversationHistory(input);
    expect(selected.some((turn) => turn.content.includes('https://example.org/newer'))).toBe(true);
    expect(selected.some((turn) => turn.content.includes('https://example.org/fifth'))).toBe(false);
  });

  it('drops a URL in the middle of a message exceeding 4000 characters', () => {
    const url = 'https://example.org/middle';
    const content = 'a'.repeat(2500) + url + 'b'.repeat(2500);
    const [turn] = selectConversationHistory([{ role: 'user', content }]);
    expect(turn.content.length).toBeLessThanOrEqual(4000);
    expect(turn.content).toContain('truncated');
    expect(turn.content).not.toContain(url);
  });

  it('removes a URL crossing the truncation boundary', () => {
    const url = 'https://example.org/' + 'p'.repeat(120);
    const content = 'a'.repeat(1950) + url + 'b'.repeat(4000);
    const [turn] = selectConversationHistory([{ role: 'user', content }]);
    expect(turn.content).not.toContain('https://example.org/');
    expect(turn.content).not.toContain(url);
  });

  it('cannot recover a URL that is older than the 200-message scan window', () => {
    const input = [{ role: 'user', content: 'https://example.org/lost' },
      ...Array.from({ length: 200 }, (_, i) => ({ role: 'user', content: `turn ${i}` }))];
    expect(selectConversationHistory(input).some((turn) => turn.content.includes('https://example.org/lost'))).toBe(false);
  });

  it('retains the retry flag through session restoration', () => {
    const session = sanitizeSession({ id: 's', title: 'test', messages: [
      { id: '1', role: 'assistant', content: 'fallback', timestamp: 'now', liveFallback: true },
    ] });
    expect(session?.messages[0].liveFallback).toBe(true);
  });

  it('retries after restoration without losing the earlier context or including the failed turn', () => {
    const session = sanitizeSession({ id: 's', title: 'test', messages: [
      { id: '1', role: 'user', content: initial, timestamp: 'now' },
      { id: '2', role: 'user', content: 'continue', timestamp: 'now' },
      { id: '3', role: 'assistant', content: 'fallback', timestamp: 'now', liveFallback: true },
    ] });
    const restored = session!.messages;
    expect(historyForRetry(restored, 'continue', true).map((m) => m.content)).toEqual([initial]);
    expect(historyForRetry(restored, 'different', true)).toEqual(restored);
    expect(historyForRetry(restored, 'continue', false)).toEqual(restored);
  });

  it.each(['agent', 'direct'] as const)('sends retained, redacted history to the %s provider', async (mode) => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({ ok: true, user: { id: `test-${mode}`, email: 'a@example.com' } });
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init: RequestInit) => {
      bodies.push(String(init.body));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ action: 'final', content: 'done', files: [], suggestions: [] }) } }] });
    }));
    const res = await POST(new NextRequest('https://example.org/api/agent', {
      method: 'POST',
      body: JSON.stringify({ prompt: 'متابعة', mode, lang: 'ar', history: [
        { role: 'user', content: `${initial} contact: private@example.com` }, ...history.slice(1),
      ] }),
    }));
    expect(res.status).toBe(200);
    expect(bodies.length).toBeGreaterThan(0);
    const messages = JSON.parse(bodies[0]).messages;
    const anchor = messages.find((m: { content: string }) => m.content.includes('github.com/example/project'));
    expect(anchor.role).toBe('user');
    expect(anchor.content).toContain('[EMAIL_1]');
    expect(JSON.stringify(messages)).not.toContain('private@example.com');
    expect(messages.at(-1).content).toBe('متابعة');
  });
  it.each(['agent', 'direct'] as const)('passes retained history in %s streaming requests', async (mode) => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({ ok: true, user: { id: `stream-${mode}`, email: 'a@example.com' } });
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init: RequestInit) => {
      bodies.push(String(init.body));
      if (mode === 'direct') return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
      return Response.json({ choices: [{ message: { content: JSON.stringify({ action: 'final', content: 'ok', files: [], suggestions: [] }) } }] });
    }));
    const res = await POST(new NextRequest('https://example.org/api/agent', {
      method: 'POST', body: JSON.stringify({ prompt: 'متابعة', mode, stream: true, history }),
    }));
    expect(await res.text()).toContain('event: done');
    const messages = JSON.parse(bodies[0]).messages;
    expect(messages).toContainEqual({ role: 'user', content: initial });
    expect(messages.at(-1).content).toBe('متابعة');
  });

});
