// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import WorkspaceStudio from '@/components/WorkspaceStudio';
import AgentChatPanel from '@/components/AgentChatPanel';
import { buildTraceTimeline } from '@/lib/traceTimeline';
import { buildCommandDeckActions, formatHealthLogLine } from '@/lib/commandDeck';
import type { ChatMessage, ChatSession, WorkspaceFile } from '@/types/arena';

afterEach(() => cleanup());

function assistantMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: overrides.id ?? 'msg-1',
    role: 'assistant',
    content: 'ok',
    timestamp: overrides.timestamp ?? '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

function sessionWith(
  messages: ChatMessage[],
  appliedPatches?: ChatSession['appliedPatches']
): Pick<ChatSession, 'messages' | 'appliedPatches'> {
  return { messages, appliedPatches };
}

describe('D1 — trace timeline (Timeline/Trace tab)', () => {
  it('maps message provenance to the three honest labels', () => {
    const entries = buildTraceTimeline(
      sessionWith([
        assistantMsg({ id: 'm-live', simulated: false, modelLabel: 'Gemini' }),
        assistantMsg({ id: 'm-demo', simulated: true, timestamp: '2026-12-25T10:00:01.000Z' }),
        assistantMsg({ id: 'm-local', timestamp: '2026-12-25T10:00:02.000Z' }),
      ])
    );
    expect(entries.map((entry) => [entry.id, entry.status])).toEqual([
      ['m-live', 'executed'],
      ['m-demo', 'simulated'],
      // غياب simuated = مسار تنفيذ حقيقي (سجلّ محلي) لا محرّك تجريبي.
      ['m-local', 'executed'],
    ]);
  });

  it('records applied patches as applied-unverified with the file count', () => {
    const entries = buildTraceTimeline(
      sessionWith([], [{ at: '2026-12-25T11:00:00.000Z', files: 3 }])
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].status).toBe('applied-unverified');
    expect(entries[0].files).toBe(3);
  });

  it('keeps traceId, tool stats and chronological order', () => {
    const entries = buildTraceTimeline(
      sessionWith([
        assistantMsg({
          id: 'late',
          timestamp: '2026-12-25T10:05:00.000Z',
          traceId: 'trace-late',
          toolCalls: [
            {
              id: 't1',
              tool: 'read_file',
              title: 'read README',
              status: 'completed',
              durationMs: 12,
              input: 'README.md',
              output: '…',
            },
          ],
        }),
        assistantMsg({ id: 'early', timestamp: '2026-12-25T10:00:00.000Z' }),
        assistantMsg({ id: 'mid', timestamp: '2026-12-25T10:02:00.000Z' }),
      ])
    );
    expect(entries.map((entry) => entry.id)).toEqual(['early', 'mid', 'late']);
    expect(entries[2].traceId).toBe('trace-late');
    expect(entries[2].tools).toBe(1);
    expect(entries[2].toolMs).toBe(12);
  });

  it('never invents entries for user messages', () => {
    const entries = buildTraceTimeline(
      sessionWith([
        { id: 'u1', role: 'user', content: 'hi', timestamp: '2026-12-25T10:00:00.000Z' },
        assistantMsg({ id: 'a1', timestamp: '2026-12-25T10:00:01.000Z' }),
      ])
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('a1');
  });

  it('renders the trace tab with status badges and the trace id', () => {
    const files: WorkspaceFile[] = [];
    render(
      <WorkspaceStudio
        lang="ar"
        activeTab="trace"
        onSelectTab={vi.fn()}
        files={files}
        selectedFilePath="README.md"
        onSelectFile={vi.fn()}
        onUpdateFileContent={vi.fn()}
        onCreateFile={vi.fn()}
        onCommitSnapshot={vi.fn()}
        terminalLogs={[]}
        onRunTerminalCommand={vi.fn()}
        repoName="celiaelazamey-arch/celasay"
        branchName="main"
        timeline={[
          { id: 'e1', at: '2026-12-25T10:00:00.000Z', status: 'simulated', traceId: 'abcdef12-ignored' },
          { id: 'e2', at: '2026-12-25T10:01:00.000Z', status: 'applied-unverified', files: 2 },
        ]}
      />
    );
    expect(screen.getByTestId('trace-timeline')).toBeTruthy();
    expect(screen.getByTestId('trace-entry-simulated')).toBeTruthy();
    expect(screen.getByText('محاكاة')).toBeTruthy();
    expect(screen.getByTestId('trace-entry-applied-unverified')).toBeTruthy();
    expect(screen.getByText(/ملفًا بعد تطبيق الرقعة/)).toBeTruthy();
    expect(screen.getByTestId('entry-trace').textContent).toContain('trace abcdef12');
  });
});

describe('D2 — command deck (Cmd+K)', () => {
  const deps = {
    lang: 'ar' as const,
    onNewSession: vi.fn(),
    onOpenLeaderboard: vi.fn(),
    onOpenConnectors: vi.fn(),
    onOpenSettings: vi.fn(),
    onToggleLanguage: vi.fn(),
    onOpenDiagnosticsConsole: vi.fn(),
    onRunHealthCheck: vi.fn(),
  };

  it('builds seven commands including diagnostics and the live health check', () => {
    const actions = buildCommandDeckActions(deps);
    expect(actions).toHaveLength(7);
    const labels = actions.map((action) => action.label);
    expect(labels).toContain('فتح كونسول التشخيص');
    expect(labels).toContain('فحص الصحة المباشر');
    expect(labels).toContain('التطبيقات المتصلة');
  });

  it('routes each command to its own handler', () => {
    const actions = buildCommandDeckActions(deps);
    for (const action of actions) action.run();
    expect(deps.onNewSession).toHaveBeenCalledTimes(1);
    expect(deps.onOpenLeaderboard).toHaveBeenCalledTimes(1);
    expect(deps.onOpenConnectors).toHaveBeenCalledTimes(1);
    expect(deps.onOpenSettings).toHaveBeenCalledTimes(1);
    expect(deps.onToggleLanguage).toHaveBeenCalledTimes(1);
    expect(deps.onOpenDiagnosticsConsole).toHaveBeenCalledTimes(1);
    expect(deps.onRunHealthCheck).toHaveBeenCalledTimes(1);
  });

  it('formats the health log line only from real response fields', () => {
    const line = formatHealthLogLine({
      commitSha: '52f77a7500bcffd534d6efc9ae56a6c871679a22',
      checks: { liveLlmProviders: ['gemini', 'openrouter'] },
      subsystems: { metrics: 'redis' },
    });
    expect(line).toContain('sha=52f77a7');
    expect(line).toContain('providers=gemini,openrouter');
    expect(line).toContain('metrics=redis');

    const garbage = formatHealthLogLine(null);
    expect(garbage.startsWith('✗')).toBe(true);

    // الحقول الغائبة تُصرَّح بـ«—» ولا يُخترع لها بديل.
    const partial = formatHealthLogLine({ commitSha: 'not-a-sha' });
    expect(partial).toContain('sha=—');
    expect(partial).toContain('providers=none');
    expect(partial).toContain('metrics=—');
  });
});

describe('D3 — turn telemetry strip (real numbers only)', () => {
  function renderStrip(
    telemetry: { lastTurnMs?: number | null; providers: string[]; metricsSource: 'redis' | 'memory' | null } | null | undefined
  ) {
    render(
      <AgentChatPanel
        lang="ar"
        mode="agent"
        onChangeMode={vi.fn()}
        selectedModelId="auto"
        onChangeModel={vi.fn()}
        messages={[]}
        isRunning={false}
        onStop={vi.fn()}
        onNewSession={vi.fn()}
        connectors={[]}
        onOpenConnectors={vi.fn()}
        onSendPrompt={vi.fn()}
        onVoteBattle={vi.fn()}
        workspaceOpen={false}
        onToggleWorkspace={vi.fn()}
        onFocusFileInStudio={vi.fn()}
        repoName="celasay"
        branchName="main"
        telemetry={telemetry}
      />
    );
  }

  it('shows measured latency, provider names and the metrics source', () => {
    renderStrip({ lastTurnMs: 1234.6, providers: ['gemini'], metricsSource: 'redis' });
    expect(screen.getByTestId('turn-telemetry-strip')).toBeTruthy();
    expect(screen.getByTestId('telemetry-latency').textContent).toBe('⏱ 1235ms');
    expect(screen.getByTestId('telemetry-providers').textContent).toContain('gemini');
    expect(screen.getByTestId('telemetry-cache').textContent).toContain('redis');
  });

  it('renders dashes instead of invented numbers when a value is missing', () => {
    renderStrip({ lastTurnMs: null, providers: [], metricsSource: null });
    expect(screen.getByTestId('telemetry-latency').textContent).toBe('⏱ —');
    expect(screen.getByTestId('telemetry-providers').textContent).toContain('—');
    expect(screen.getByTestId('telemetry-cache').textContent).toContain('—');
  });

  it('renders no strip at all without telemetry', () => {
    renderStrip(null);
    expect(screen.queryByTestId('turn-telemetry-strip')).toBeNull();
  });

  it('never prints secret-shaped strings from the props it is given', () => {
    renderStrip({ lastTurnMs: 10, providers: ['openai'], metricsSource: 'memory' });
    const text = screen.getByTestId('turn-telemetry-strip').textContent ?? '';
    expect(text).not.toMatch(/sk-[A-Za-z0-9]/);
    expect(text).not.toMatch(/AIza[A-Za-z0-9]/);
    expect(text).not.toMatch(/Bearer\s+\S+/);
  });
});
