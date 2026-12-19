// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const dnsLookupMock = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({ lookup: dnsLookupMock }));

import { POST as agentPost } from '@/app/api/agent/route';
import * as requireAuth from '@/lib/requireAuth';

let ipSeq = 1;
const nextIp = () => `10.91.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

function authed() {
  vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
    ok: true,
    user: { id: '00000000-0000-4000-8000-000000000123', email: 'stream@example.com' },
    applyCookies: <T,>(res: T) => res,
  });
}

function parseSse(raw: string): { event: string; data: Record<string, unknown> }[] {
  const out: { event: string; data: Record<string, unknown> }[] = [];
  for (const frame of raw.split('\n\n')) {
    const trimmed = frame.trim();
    if (!trimmed) continue;
    let event = 'message';
    let data = '';
    for (const line of trimmed.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (data) out.push({ event, data: JSON.parse(data) as Record<string, unknown> });
  }
  return out;
}

/** Upstream JSON completion the agent path expects. */
function completion(payload: unknown) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
}

// A BYOK key is mandatory here: without one the router falls back to the
// built-in demo engine and the upstream fetch never happens at all (which is
// exactly how the first version of this test silently tested nothing).
const API = { provider: 'openai', apiKey: 'sk-user-key', baseUrl: '', customModel: '' };

function body(extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    prompt: 'build a page',
    lang: 'en',
    mode: 'agent',
    stream: true,
    apiSettings: API,
    files: [],
    ...extra,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('agent SSE — what `done` actually carries', () => {
  it('sends verification in the done payload, not only internally', async () => {
    authed();
    // A rejected path and a broken JSON file in the same completion.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        completion({
          content: 'done',
          files: [
            { path: 'new.json', content: '{broken' },
            { path: '../escape.ts', content: 'x' },
            { path: 'ok.ts', content: 'const a = 1;' },
          ],
        })
      )
    );

    const res = await agentPost(
      new NextRequest('https://celasay.vercel.app/api/agent', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: body(),
      })
    );
    const events = parseSse(await res.text());
    const done = events.find((e) => e.event === 'done');
    expect(done).toBeTruthy();

    const payload = done!.data as {
      verification?: { invalidJsonFiles?: string[]; rejectedPaths?: string[]; passed?: boolean };
      updatedFiles?: { path: string }[];
      terminalOutput?: string[];
    };

    // The payload carries it — the earlier "dead field" claim was about the
    // client not rendering it, which is a different (real) gap.
    expect(payload.verification).toBeTruthy();
    expect(payload.verification!.invalidJsonFiles).toEqual(['new.json']);
    expect(payload.verification!.rejectedPaths).toEqual(['../escape.ts']);
    expect(payload.verification!.passed).toBe(false);

    // And the traversal path is genuinely absent from what may be applied.
    expect(payload.updatedFiles!.map((f) => f.path)).toEqual(['new.json', 'ok.ts']);

    // The user-facing surface is terminalOutput, produced server-side.
    expect(payload.terminalOutput!.join('\n')).toContain('Rejected 1 unsafe file path');
    expect(payload.terminalOutput!.join('\n')).toContain('Invalid JSON in: new.json');
  });

  it('marks a truncating write without failing the rest of the batch', async () => {
    authed();
    const huge = 'x'.repeat(300_001); // one char over MAX_OUTPUT_FILE_CHARS
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(completion({ content: 'big', files: [{ path: 'big.ts', content: huge }] }))
    );

    const res = await agentPost(
      new NextRequest('https://celasay.vercel.app/api/agent', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: body(),
      })
    );
    const done = parseSse(await res.text()).find((e) => e.event === 'done')!;
    const payload = done.data as {
      verification: { totalBytesCapped: boolean; passed: boolean };
      updatedFiles: { path: string; content: string }[];
    };
    expect(payload.verification.totalBytesCapped).toBe(true);
    expect(payload.verification.passed).toBe(false);
    // Partial content still reaches the client — silent truncation.
    expect(payload.updatedFiles[0].content.length).toBeLessThan(huge.length);
    expect(payload.updatedFiles[0].path).toBe('big.ts');
  });
});

describe('agent SSE — framing integrity', () => {
  it('emits no file content before `done`, and chunk text reassembles byte-identical', async () => {
    authed();
    // Multi-line, lists and fences: exactly what a naive split/join would mangle.
    const answer = [
      '# Plan',
      '',
      '- first item',
      '- second item',
      '',
      '```ts',
      'const x = 1;',
      '  const y = 2;',
      '```',
      '',
      'Trailing sentence.',
    ].join('\n');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(completion({ content: answer, files: [{ path: 'a.ts', content: 'ok' }] }))
    );

    const res = await agentPost(
      new NextRequest('https://celasay.vercel.app/api/agent', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body: body(),
      })
    );
    const events = parseSse(await res.text());

    const doneIndex = events.findIndex((e) => e.event === 'done');
    expect(doneIndex).toBeGreaterThan(0);

    // Security property: nothing carrying file content leaves before `done`.
    for (const e of events.slice(0, doneIndex)) {
      expect(e.event).not.toBe('done');
      const serialised = JSON.stringify(e.data);
      expect(serialised).not.toContain('a.ts');
      expect(serialised).not.toContain('"updatedFiles"');
    }

    // Framing property: concatenated deltas === the original text, whitespace
    // included. This is what breaks if the split is replaced by raw upstream
    // streaming, so pin it now while it still holds.
    const streamed = events
      .filter((e) => e.event === 'chunk')
      .map((e) => (e.data as { delta: string }).delta)
      .join('');
    expect(streamed).toBe(answer);
  });
});
