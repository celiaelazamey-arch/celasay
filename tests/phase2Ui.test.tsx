// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';
import WorkspaceStudio from '@/components/WorkspaceStudio';
import type { ChatMessage } from '@/types/arena';

function renderChat(
  overrides: Partial<React.ComponentProps<typeof AgentChatPanel>> = {}
) {
  const props: React.ComponentProps<typeof AgentChatPanel> = {
    lang: 'en',
    mode: 'agent',
    onChangeMode: vi.fn(),
    selectedModelId: 'auto',
    onChangeModel: vi.fn(),
    messages: [],
    isRunning: false,
    onStop: vi.fn(),
    onOpenCommandPalette: vi.fn(),
    onNewSession: vi.fn(),
    connectors: [],
    onOpenConnectors: vi.fn(),
    onSendPrompt: vi.fn(),
    onVoteBattle: vi.fn(),
    workspaceOpen: false,
    onToggleWorkspace: vi.fn(),
    onFocusFileInStudio: vi.fn(),
    repoName: 'celasay',
    branchName: 'main',
    ...overrides,
  };
  return render(<AgentChatPanel {...props} />);
}

function renderStudio(
  overrides: Partial<React.ComponentProps<typeof WorkspaceStudio>> = {}
) {
  const props: React.ComponentProps<typeof WorkspaceStudio> = {
    lang: 'en',
    activeTab: 'code',
    onSelectTab: vi.fn(),
    files: [],
    selectedFilePath: '',
    onSelectFile: vi.fn(),
    onUpdateFileContent: vi.fn(),
    onCreateFile: vi.fn(),
    onCommitSnapshot: vi.fn(),
    terminalLogs: [],
    onRunTerminalCommand: vi.fn(),
    repoName: 'celasay',
    branchName: 'main',
    ...overrides,
  };
  return render(<WorkspaceStudio {...props} />);
}

function userMessage(content = 'hello'): ChatMessage {
  return {
    id: 'user-1',
    role: 'user',
    content,
    timestamp: '2026-12-25T10:00:00.000Z',
  };
}

function assistantMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'assistant-1',
    role: 'assistant',
    content: 'preview',
    timestamp: '2026-12-25T10:00:01.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        synced: true,
        fullName: 'celiaelazamey-arch/celasay',
        htmlUrl: 'https://github.com/celasay',
        defaultBranch: 'main',
        commits: [],
      })
    )
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Phase 2 — chat and studio states', () => {
  it('keeps the launcher empty state and labels its starter suggestions', () => {
    renderChat();

    expect(screen.getByTestId('launcher-home')).toBeTruthy();
    expect(screen.getByTestId('prompt-dock')).toBeTruthy();
    expect(
      screen.getByRole('group', { name: 'Suggestions to start a task' })
    ).toBeTruthy();
    expect(screen.queryByRole('log', { name: 'Conversation messages' })).toBeNull();
  });

  it('exposes the running state to assistive technology and keeps mobile controls named', () => {
    renderChat({ messages: [userMessage()], isRunning: true });

    const stream = screen.getByRole('log', { name: 'Conversation messages' });
    expect(stream.getAttribute('aria-busy')).toBe('true');
    const stepper = screen.getByTestId('live-execution-stepper');
    expect(stepper.getAttribute('aria-busy')).toBe('true');
    expect(stepper.textContent).not.toMatch(/\b\d+(?:\.\d+)?s\b/);
    expect(screen.getByTestId('execution-status').textContent).toContain(
      'no confirmed progress yet'
    );
    expect(screen.getByRole('button', { name: 'Open quick commands' })).toBeTruthy();

    const workspaceToggle = screen.getByTestId('workspace-toggle');
    expect(workspaceToggle.getAttribute('aria-expanded')).toBe('false');
    expect(workspaceToggle.getAttribute('aria-label')).toContain('Show files');
  });

  it('announces a connection fallback and retries the preceding user prompt', () => {
    const onSendPrompt = vi.fn();
    renderChat({
      messages: [
        userMessage('write a small site'),
        assistantMessage({ liveFallback: true }),
      ],
      onSendPrompt,
    });

    expect(screen.getByRole('alert').textContent).toContain(
      'Connection is unavailable right now'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry with another provider' }));
    expect(onSendPrompt).toHaveBeenCalledWith('write a small site', undefined, true);
  });

  it('starts and stops voice input without leaving a stale listening state', () => {
    const start = vi.fn();
    const stop = vi.fn();
    class MockRecognition {
      lang = '';
      interimResults = false;
      maxAlternatives = 1;
      onresult = null;
      onerror = null;
      onend = null;
      start = start;
      stop = stop;
    }
    vi.stubGlobal('SpeechRecognition', MockRecognition);
    renderChat();

    const voiceButton = screen.getByRole('button', { name: 'Voice input' });
    fireEvent.click(voiceButton);
    expect(start).toHaveBeenCalledTimes(1);

    const stopButton = screen.getByRole('button', { name: 'Stop voice input' });
    const statusId = stopButton.getAttribute('aria-describedby');
    expect(statusId).toBeTruthy();
    expect(document.getElementById(statusId!)?.textContent).toContain('Listening');

    fireEvent.click(stopButton);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Voice input' })).toBeTruthy();
    expect(document.getElementById(statusId!)?.textContent).toBe('');
  });

  it('makes tool details a native button and keeps file opening available', () => {
    const onFocusFileInStudio = vi.fn();
    renderChat({
      messages: [
        assistantMessage({
          toolCalls: [
            {
              id: 'tool-1',
              tool: 'read_file',
              title: 'read README',
              status: 'completed',
              durationMs: 12,
              input: 'README.md',
              output: 'Celasay',
              fileTarget: 'README.md',
            },
          ],
        }),
      ],
      onFocusFileInStudio,
    });

    fireEvent.click(screen.getByRole('button', { name: /1 tool step/ }));
    const detailsButton = screen.getByRole('button', { name: /read README/ });
    expect(detailsButton.tagName).toBe('BUTTON');
    fireEvent.click(detailsButton);
    expect(screen.getByText('Input: README.md')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: 'Open README.md in Workspace Studio' })
    );
    expect(onFocusFileInStudio).toHaveBeenCalledWith('README.md');
  });

  it('shows GitHub loading without claiming a branch before the response', async () => {
    let resolveFetch!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve; }))
    );
    renderStudio({ activeTab: 'diff' });

    expect(screen.getByTestId('github-status').textContent).toContain('Checking GitHub status');
    expect(screen.getByTestId('github-repo-card').getAttribute('aria-busy')).toBe('true');
    expect(screen.getByTestId('github-repo-card').textContent).toContain('—');

    await act(async () => {
      resolveFetch(Response.json({
        synced: true,
        fullName: 'celiaelazamey-arch/celasay',
        htmlUrl: 'https://github.com/celiaelazamey-arch/celasay',
        defaultBranch: 'main',
        commits: [],
      }));
    });
    expect(screen.getByTestId('github-status').textContent).toContain('GitHub repository');
    expect(screen.getByTestId('github-repo-card').getAttribute('aria-busy')).toBe('false');
  });

  it('shows a generic GitHub error without exposing the rejected request text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('private upstream detail'); }));
    renderStudio({ activeTab: 'diff', lang: 'ar' });

    const error = await screen.findByTestId('github-error');
    expect(error.textContent).toContain('تعذّر جلب بيانات');
    expect(screen.getByTestId('github-repo-card').textContent).not.toContain('private upstream detail');
    expect(screen.getByTestId('github-status').textContent).toContain('GitHub غير متاح');
  });

  it('offers a real first-file flow from the empty studio', () => {
    const onCreateFile = vi.fn();
    renderStudio({ files: [], onCreateFile });

    expect(screen.getByTestId('code-empty-state').textContent).toContain(
      'No files in this workspace yet.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create the first file' }));
    const input = screen.getByRole('textbox', { name: 'New file name' });
    fireEvent.change(input, { target: { value: 'notes.md' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create file' }));

    expect(onCreateFile).toHaveBeenCalledWith('notes.md');
  });

  it('localizes the empty studio controls in Arabic', () => {
    renderStudio({ lang: 'ar', files: [] });

    expect(screen.getByRole('group', { name: 'أدوات مساحة العمل' })).toBeTruthy();
    expect(screen.getByTestId('code-empty-state').textContent).toContain(
      'لا توجد ملفات في مساحة العمل بعد.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'إنشاء أول ملف' }));
    expect(screen.getByRole('textbox', { name: 'اسم الملف الجديد' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'إنشاء الملف' })).toBeTruthy();
  });

  it('connects an invalid new-file path to its alert and does not create it', () => {
    const onCreateFile = vi.fn();
    renderStudio({ files: [], onCreateFile });

    fireEvent.click(screen.getByRole('button', { name: 'New file' }));
    const input = screen.getByRole('textbox', { name: 'New file name' });
    fireEvent.change(input, { target: { value: '../outside.md' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create file' }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Invalid path');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
    expect(onCreateFile).not.toHaveBeenCalled();
  });

  it('keeps Arabic timeline direction and sends only the read-only terminal command', () => {
    const onRunTerminalCommand = vi.fn();
    const { unmount } = renderStudio({
      lang: 'ar',
      activeTab: 'trace',
      timeline: [
        {
          id: 'entry-1',
          at: '2026-12-25T10:00:00.000Z',
          status: 'simulated',
          detail: 'رد تجريبي',
        },
      ],
    });
    expect(screen.getByTestId('trace-timeline').getAttribute('dir')).toBe('rtl');
    unmount();

    renderStudio({ activeTab: 'terminal', onRunTerminalCommand });
    const input = screen.getByRole('textbox', { name: 'Terminal command' });
    fireEvent.change(input, { target: { value: 'health' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send diagnostic command' }));
    expect(onRunTerminalCommand).toHaveBeenCalledWith('health');
    expect((input as HTMLInputElement).value).toBe('');
  });
});
