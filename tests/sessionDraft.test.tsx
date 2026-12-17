// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';
import { useSessionDraft } from '@/lib/sessionDraft';

afterEach(cleanup);

function Workspace({ onSend }: { onSend: (session: string, prompt: string, files?: { name: string; content: string }[]) => void }) {
  const [session, setSession] = useState('a');
  const [visible, setVisible] = useState(true);
  const draft = useSessionDraft(session);
  return <>
    <button onClick={() => setSession('a')}>Session A</button>
    <button onClick={() => setSession('b')}>Session B</button>
    <button onClick={() => setVisible((v) => !v)}>Navigate</button>
    {visible && <AgentChatPanel sessionId={session} sessionDraft={draft} lang="en" mode="agent" onChangeMode={vi.fn()}
      selectedModelId="auto" onChangeModel={vi.fn()} messages={[]} isRunning={false} onStop={vi.fn()}
      onNewSession={vi.fn()} connectors={[]} onOpenConnectors={vi.fn()} onSendPrompt={(prompt, files) => onSend(session, prompt, files)}
      onVoteBattle={vi.fn()} workspaceOpen={false} onToggleWorkspace={vi.fn()} onFocusFileInStudio={vi.fn()}
      repoName="test" branchName="main" />}
  </>;
}

const composer = () => screen.getByLabelText('Describe the task you want completed') as HTMLTextAreaElement;
const picker = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement;

describe('session-scoped ephemeral drafts', () => {
  it('keeps text and attachments separate when switching, sending, and navigating away', async () => {
    const onSend = vi.fn();
    const { container } = render(<Workspace onSend={onSend} />);
    fireEvent.change(composer(), { target: { value: 'draft A' } });
    const file = new File(['sample'], 'a.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('A content') });
    fireEvent.change(picker(container), { target: { files: [file] } });
    await screen.findByLabelText('Remove a.txt');
    fireEvent.click(screen.getByText('Session B'));
    expect(composer().value).toBe('');
    expect(screen.queryByLabelText('Remove a.txt')).toBeNull();
    fireEvent.change(composer(), { target: { value: 'draft B' } });
    fireEvent.click(screen.getByText('Navigate'));
    fireEvent.click(screen.getByText('Navigate'));
    expect(composer().value).toBe('draft B');
    fireEvent.click(screen.getByLabelText('Send task'));
    expect(onSend).toHaveBeenCalledWith('b', 'draft B', undefined);
    fireEvent.click(screen.getByText('Session A'));
    expect(composer().value).toBe('draft A');
    expect(screen.getByLabelText('Remove a.txt')).toBeDefined();
    fireEvent.click(screen.getByLabelText('Send task'));
    expect(onSend).toHaveBeenCalledWith('a', 'draft A', [{ name: 'a.txt', content: 'A content' }]);
    expect(composer().value).toBe('');
  });

  it('finishes a slow read in the originating session, even across navigation', async () => {
    const { container } = render(<Workspace onSend={vi.fn()} />);
    let finish!: (text: string) => void;
    const read = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
    const file = new File(['slow'], 'slow.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: read });
    fireEvent.change(picker(container), { target: { files: [file] } });
    await waitFor(() => expect(read).toHaveBeenCalled());
    fireEvent.click(screen.getByText('Session B'));
    fireEvent.change(composer(), { target: { value: 'B only' } });
    fireEvent.click(screen.getByText('Navigate'));
    await act(async () => finish('A file'));
    fireEvent.click(screen.getByText('Navigate'));
    expect(composer().value).toBe('B only');
    expect(screen.queryByLabelText('Remove slow.txt')).toBeNull();
    fireEvent.click(screen.getByText('Session A'));
    expect(composer().value).toBe('');
    expect(screen.getByLabelText('Remove slow.txt')).toBeDefined();
    expect(screen.queryByText(/Reading attachments/)).toBeNull();
  });
  it('allows separate concurrent reads without mixing files or blocking the other session', async () => {
    const onSend = vi.fn();
    const { container } = render(<Workspace onSend={onSend} />);
    let finishA!: (value: string) => void;
    let finishB!: (value: string) => void;
    const readA = vi.fn(() => new Promise<string>((resolve) => { finishA = resolve; }));
    const readB = vi.fn(() => new Promise<string>((resolve) => { finishB = resolve; }));
    const a = new File(['A'], 'a.txt', { type: 'text/plain' });
    const b = new File(['B'], 'b.txt', { type: 'text/plain' });
    Object.defineProperty(a, 'text', { value: readA });
    Object.defineProperty(b, 'text', { value: readB });
    fireEvent.change(composer(), { target: { value: 'request A' } });
    fireEvent.change(picker(container), { target: { files: [a] } });
    await waitFor(() => expect(readA).toHaveBeenCalled());
    fireEvent.click(screen.getByText('Session B'));
    fireEvent.change(composer(), { target: { value: 'request B' } });
    fireEvent.change(picker(container), { target: { files: [b] } });
    await waitFor(() => expect(readB).toHaveBeenCalled());
    expect((screen.getByLabelText('Send task') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finishB('B content'));
    expect(screen.getByLabelText('Remove b.txt')).toBeDefined();
    fireEvent.click(screen.getByLabelText('Send task'));
    expect(onSend).toHaveBeenCalledWith('b', 'request B', [{ name: 'b.txt', content: 'B content' }]);
    fireEvent.click(screen.getByText('Session A'));
    expect((screen.getByLabelText('Send task') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finishA('A content'));
    fireEvent.click(screen.getByLabelText('Send task'));
    expect(onSend).toHaveBeenCalledWith('a', 'request A', [{ name: 'a.txt', content: 'A content' }]);
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it('shows a delayed attachment read failure only in its originating session', async () => {
    const { container } = render(<Workspace onSend={vi.fn()} />);
    let fail!: (error: Error) => void;
    const read = vi.fn(() => new Promise<string>((_resolve, reject) => { fail = reject; }));
    const file = new File(['bad'], 'broken.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: read });
    fireEvent.change(picker(container), { target: { files: [file] } });
    await waitFor(() => expect(read).toHaveBeenCalled());
    fireEvent.click(screen.getByText('Session B'));
    await act(async () => fail(new Error('failure')));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByText('Session A'));
    expect(screen.getByRole('alert').textContent).toContain('broken.txt — could not read the file');
    expect(screen.queryByLabelText('Remove broken.txt')).toBeNull();
  });

});
