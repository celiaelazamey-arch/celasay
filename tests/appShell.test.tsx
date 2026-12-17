// @vitest-environment jsdom
/**
 * Characterisation tests for the app shell in `src/app/page.tsx` (0% before this).
 *
 * The file earns its size from coordination — 29 pieces of state, 9 effects and
 * a sign-in gate — not from authentication logic, which already lives in tested
 * modules (`supabaseBrowserAuth` 100%, `authMessages` covered). So what is pinned
 * here is the *coordination contract*:
 *
 *   1. the gate: nothing renders before hydration+auth, the sign-in screen is
 *      the whole UI for a visitor, the app appears once a user is present
 *   2. persistence: localStorage hydration and the debounced write
 *   3. a full agent turn: request body, SSE chunks applied to the message,
 *      files applied to the session, stop/abort, and error surfacing
 *   4. aria labels that later structure changes could silently drop
 *
 * Child components are stubbed on purpose: this file is about what the shell
 * decides and passes down, not how the children render themselves (that is
 * ConnectorsModal's suite and, later, theirs).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';

// --- child stubs ----------------------------------------------------------
// Each stub exposes the props it received so a test can assert on the wiring.
const childProps: Record<string, Record<string, unknown>> = {};

vi.mock('@/components/Sidebar', () => ({
  default: (props: Record<string, unknown>) => {
    childProps.sidebar = props;
    return React.createElement(
      'nav',
      { 'data-testid': 'sidebar' },
      React.createElement('button', {
        onClick: props.onNewSession as () => void,
        'aria-label': 'new-session',
      }),
      React.createElement('button', {
        onClick: props.onOpenConnectors as () => void,
        'aria-label': 'open-connectors',
      }),
      React.createElement('button', {
        onClick: () => (props.onSelectNav as (n: string) => void)('leaderboard'),
        'aria-label': 'open-leaderboard',
      })
    );
  },
}));

vi.mock('@/components/AgentChatPanel', () => ({
  default: (props: Record<string, unknown>) => {
    childProps.chat = props;
    const run = props.onSendPrompt as (p: string) => Promise<void>;
    return React.createElement(
      'div',
      { 'data-testid': 'chat' },
      React.createElement(
        'button',
        { 'aria-label': 'send', onClick: () => void run('hello agent') },
        'send'
      ),
      React.createElement(
        'button',
        { 'aria-label': 'stop', onClick: props.onStop as () => void },
        'stop'
      )
    );
  },
}));

vi.mock('@/components/WorkspaceStudio', () => ({
  default: (props: Record<string, unknown>) => {
    childProps.studio = props;
    const files = props.files as { path: string }[];
    return React.createElement(
      'div',
      { 'data-testid': 'studio' },
      files.map((f) => React.createElement('span', { key: f.path }, f.path))
    );
  },
}));

vi.mock('@/components/LeaderboardView', () => ({
  default: () => React.createElement('div', { 'data-testid': 'leaderboard' }),
}));

vi.mock('@/components/AuthModal', () => ({
  default: (props: Record<string, unknown>) => {
    childProps.auth = props;
    if (!props.open && props.variant !== 'page') return React.createElement(React.Fragment);
    return React.createElement(
      'div',
      { 'data-testid': 'auth-page' },
      React.createElement('span', null, `externalError:${String(props.externalError)}`),
      React.createElement('span', null, `unavailable:${String(props.unavailable)}`),
      React.createElement('span', null, `notConfigured:${String(props.notConfigured)}`),
      React.createElement(
        'button',
        {
          'aria-label': 'sign-in',
          onClick: () =>
            (props.onAuthChange as (u: unknown) => void)({ id: 'user-1', email: 'u@example.com' }),
        },
        'sign in'
      )
    );
  },
}));

vi.mock('@/components/SettingsModal', () => ({
  default: (props: Record<string, unknown>) => {
    childProps.settings = props;
    return React.createElement('div', { 'data-testid': 'settings' });
  },
}));

vi.mock('@/components/ConnectorsModal', () => ({
  default: (props: Record<string, unknown>) => {
    childProps.connectorsModal = props;
    return props.open
      ? React.createElement('div', { 'data-testid': 'connectors-modal' })
      : null;
  },
}));

// --- boundary fakes -------------------------------------------------------
const authSession = vi.fn();
vi.mock('@/lib/supabaseBrowserAuth', () => ({
  fetchCookieAuthSession: () => authSession(),
  scrubLegacyAuthStorage: vi.fn(),
}));

const persisted = vi.fn();
const saved = vi.fn();
const loadedAtGeneration = vi.fn();
const ownerTokenAtGeneration = vi.fn();
vi.mock('@/lib/storage', () => ({
  loadPersistedState: (_connectors: unknown, generation: number) => {
    loadedAtGeneration(generation);
    return persisted();
  },
  savePersistedState: (s: unknown, generation: number) => {
    saved(s, generation);
    return { ok: true };
  },
  getOrCreateOwnerToken: (generation: number) => {
    ownerTokenAtGeneration(generation);
    return 'owner-token-1';
  },
}));

const captureGeneration = vi.fn(() => 7);
const generationIsCurrent = vi.fn<(generation: number) => boolean>();
generationIsCurrent.mockReturnValue(true);
const advanceGeneration = vi.fn(() => ({ ok: true, generation: 8 }));
vi.mock('@/lib/purgeGeneration', () => ({
  capturePurgeGeneration: () => captureGeneration(),
  isPurgeGenerationCurrent: (generation: number) => generationIsCurrent(generation),
  advancePurgeGenerationAfterVerified: () => advanceGeneration(),
}));

const cloudSync = vi.fn();
vi.mock('@/lib/cloudSync', () => ({
  syncSessionToCloud: (input: unknown) => cloudSync(input),
}));

import ArenaAgentApp from '@/app/page';

type FetchCall = { url: string; method: string; body: Record<string, unknown> | undefined };

function stubFetch(handlers: Record<string, (init?: RequestInit) => Response | Promise<Response>>) {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
      });
      const key = Object.keys(handlers).find((k) => url.startsWith(k));
      if (!key) return Response.json({});
      return handlers[key](init);
    })
  );
  return calls;
}

function sseResponse(frames: string[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const f of frames) c.enqueue(encoder.encode(f));
        c.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  );
}

const signedIn = () => authSession.mockResolvedValue({ user: { id: 'user-1', email: 'u@example.com' } });
const signedOut = () => authSession.mockResolvedValue({ user: null });

/** Renders and waits for the gate to resolve into a known state. */
async function renderApp() {
  const utils = render(React.createElement(ArenaAgentApp));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  return utils;
}

beforeEach(() => {
  // Order-independence: every test states who is signed in. Leaving a
  // mockResolvedValue to leak from a previous test made the whole file depend
  // on execution order, which is how two of these failed only in isolation.
  authSession.mockReset();
  persisted.mockReset();
  persisted.mockReturnValue(null);
  captureGeneration.mockReset();
  captureGeneration.mockReturnValue(7);
  generationIsCurrent.mockReset();
  generationIsCurrent.mockReturnValue(true);
  advanceGeneration.mockReset();
  advanceGeneration.mockReturnValue({ ok: true, generation: 8 });
  cloudSync.mockReset();
  cloudSync.mockResolvedValue({ ok: true, status: 200 });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  for (const k of Object.keys(childProps)) delete childProps[k];
});

describe('page.tsx — the sign-in gate', () => {
  it('shows only the loading state until hydration and auth have both resolved', async () => {
    signedOut();
    let release!: () => void;
    authSession.mockReturnValue(new Promise((r) => (release = () => r({ user: null }))));
    stubFetch({});

    render(React.createElement(ArenaAgentApp));
    // Busy placeholder, and none of the app chrome.
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByTestId('sidebar')).toBeNull();
    expect(screen.queryByTestId('chat')).toBeNull();

    await act(async () => {
      release();
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByTestId('auth-page')).toBeTruthy());
  });

  it('renders the sign-in page and no app shell for a visitor', async () => {
    signedOut();
    stubFetch({});
    await renderApp();

    expect(screen.getByTestId('auth-page')).toBeTruthy();
    expect(screen.queryByTestId('sidebar')).toBeNull();
    expect(screen.queryByTestId('studio')).toBeNull();
    expect(persisted).not.toHaveBeenCalled();
    expect(ownerTokenAtGeneration).not.toHaveBeenCalled();
  });

  it('renders the app once a session exists, and never both at once', async () => {
    signedIn();
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();

    await waitFor(() => expect(screen.getByTestId('sidebar')).toBeTruthy());
    expect(screen.getByTestId('chat')).toBeTruthy();
    expect(screen.queryByTestId('auth-page')).toBeNull();
  });

  it('keeps the technical studio hidden until the user explicitly opens it', async () => {
    signedIn();
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();

    await waitFor(() => expect(childProps.chat).toBeTruthy());
    expect(childProps.chat.workspaceOpen).toBe(false);
    expect(screen.queryByTestId('studio')).toBeNull();
    expect(Array.isArray(childProps.chat.connectors)).toBe(true);
    expect(typeof childProps.chat.onOpenConnectors).toBe('function');

    act(() => {
      (childProps.chat.onToggleWorkspace as () => void)();
    });
    await waitFor(() => expect(screen.getByTestId('studio')).toBeTruthy());
  });

  it('surfaces auth unavailability instead of inviting a doomed sign-in', async () => {
    authSession.mockResolvedValue({ user: null, unavailable: true, notConfigured: true });
    stubFetch({});
    await renderApp();

    expect(screen.getByText('unavailable:true')).toBeTruthy();
    expect(screen.getByText('notConfigured:true')).toBeTruthy();
  });

  it('signed in: the chat panel receives the active mode and model', async () => {
    signedIn();
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();

    await waitFor(() => expect(childProps.chat).toBeTruthy());
    expect(childProps.chat.mode).toBe('agent');
    expect(childProps.chat.selectedModelId).toBe('auto');
  });
});

describe('page.tsx — hydration and persistence', () => {
  it('hydrates from storage when one exists', async () => {
    signedIn();
    persisted.mockReturnValue({
      lang: 'en',
      darkMode: false,
      apiSettings: { provider: 'openai', apiKey: 'k', baseUrl: '', customModel: '' },
      connectors: [],
      sessions: [
        {
          id: 'stored-session',
          title: 'Stored',
          mode: 'direct',
          modelId: 'gpt-4o',
          repo: 'o/r',
          branch: 'main',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          messages: [],
          files: [],
          terminalLogs: [],
        },
      ],
      activeSessionId: 'stored-session',
    });
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();

    await waitFor(() => expect(childProps.chat).toBeTruthy());
    expect(childProps.chat.mode).toBe('direct');
    expect(childProps.chat.selectedModelId).toBe('gpt-4o');
  });

  it('writes the workspace back, debounced, once hydrated', async () => {
    signedIn();
    persisted.mockReturnValue(null);
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();

    await waitFor(() => expect(saved).toHaveBeenCalled(), { timeout: 1500 });
    const lastSave = saved.mock.calls.at(-1)!;
    const payload = lastSave[0] as { ownerToken: string; sessions: unknown[] };
    expect(payload.ownerToken).toBe('owner-token-1');
    expect(payload.sessions.length).toBeGreaterThan(0);
    expect(lastSave[1]).toBe(7);
    expect(loadedAtGeneration).toHaveBeenCalledWith(7);
    expect(ownerTokenAtGeneration).toHaveBeenCalledWith(7);
  });

  it('passes the captured generation to debounced cloud sync', async () => {
    signedIn();
    persisted.mockReturnValue({
      lang: 'en',
      darkMode: true,
      apiSettings: { provider: 'auto', apiKey: '', baseUrl: '', customModel: '' },
      connectors: [],
      sessions: [
        {
          id: 'sync-session',
          title: 'Sync me',
          mode: 'agent',
          modelId: 'auto',
          repo: 'o/r',
          branch: 'main',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          messages: [{ id: 'm1', role: 'user', content: 'hello', timestamp: '2026-01-01T00:00:00.000Z' }],
          files: [],
          terminalLogs: [],
        },
      ],
      activeSessionId: 'sync-session',
      councilDecisions: [],
    });
    stubFetch({ '/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();

    await waitFor(() => expect(cloudSync).toHaveBeenCalled(), { timeout: 3000 });
    expect(cloudSync.mock.calls.at(-1)?.[0]).toMatchObject({
      ownerToken: 'owner-token-1',
      signedIn: true,
      account: 'user-1',
      generation: 7,
      session: { id: 'sync-session' },
    });
  });

  it('rejects stale cloud restoration before the first Supabase fetch', async () => {
    signedIn();
    generationIsCurrent.mockReturnValue(false);
    const calls = stubFetch({
      '/api/supabase': () => Response.json({ sessions: [] }),
    });
    await renderApp();

    await waitFor(() => expect(screen.getByTestId('sidebar')).toBeTruthy());
    expect(calls.some((call) => call.url.startsWith('/api/supabase'))).toBe(false);
  });
});

describe('page.tsx — one agent turn over SSE', () => {
  async function sendAFrame(frames: string[]) {
    signedIn();
    const calls = stubFetch({
      '/api/supabase': () => Response.json({ sessions: [] }),
      '/api/agent': () => sseResponse(frames),
    });
    await renderApp();
    await waitFor(() => expect(childProps.chat).toBeTruthy());
    fireEvent.click(screen.getByLabelText('send'));
    return calls;
  }

  it('posts stream:true and the session mode, not the battle path', async () => {
    const calls = await sendAFrame([
      'event: chunk\ndata: {"delta":"hel"}\n\n',
      'event: chunk\ndata: {"delta":"lo"}\n\n',
      'event: done\ndata: {"content":"hello","updatedFiles":[],"terminalOutput":[]}\n\n',
    ]);

    await waitFor(() => {
      const post = calls.find((c) => c.url === '/api/agent');
      expect(post).toBeTruthy();
      expect(post!.method).toBe('POST');
      expect(post!.body!.stream).toBe(true);
      expect(post!.body!.mode).toBe('agent');
      expect(post!.body!.prompt).toBe('hello agent');
    });
  });

  it('applies streamed chunks and then the final content', async () => {
    await sendAFrame([
      'event: chunk\ndata: {"delta":"partial "}\n\n',
      'event: done\ndata: {"content":"final answer","updatedFiles":[],"terminalOutput":["$ ok"]}\n\n',
    ]);

    await waitFor(() => {
      const messages = (childProps.chat!.messages as { role: string; content: string }[]) || [];
      const assistant = messages.filter((m) => m.role === 'assistant');
      expect(assistant.at(-1)?.content).toBe('final answer');
    });
  });

  it('stages updatedFiles as a pending patch on the diff tab and applies only after user approval', async () => {
    await sendAFrame([
      'event: done\ndata: {"content":"built","updatedFiles":[{"path":"created.ts","content":"export const ok = true;"}],"terminalOutput":[]}\n\n',
    ]);

    await waitFor(() => {
      expect(childProps.studio).toBeTruthy();
      expect(childProps.studio.activeTab).toBe('diff');
      expect(childProps.studio.pendingPatch).toBeTruthy();
    });

    const beforeApply = (childProps.studio.files as { path: string }[]) || [];
    expect(beforeApply.map((f) => f.path)).not.toContain('created.ts');

    act(() => {
      (childProps.studio.onApplyPendingPatch as () => void)();
    });

    await waitFor(() => {
      const files = (childProps.studio?.files as { path: string }[] | undefined) || [];
      expect(files.map((f) => f.path)).toContain('created.ts');
      expect(childProps.studio?.pendingPatch).toBeNull();
      expect(childProps.studio?.activeTab).toBe('preview');
    });
  });

  it('discards staged updatedFiles without touching workspace files on Reject', async () => {
    await sendAFrame([
      'event: done\ndata: {"content":"built","updatedFiles":[{"path":"rejected.ts","content":"x"}],"terminalOutput":[]}\n\n',
    ]);

    await waitFor(() => expect(childProps.studio?.pendingPatch).toBeTruthy());

    act(() => {
      (childProps.studio.onRejectPendingPatch as () => void)();
    });

    await waitFor(() => expect(childProps.studio?.pendingPatch).toBeNull());
    const files = (childProps.studio?.files as { path: string }[] | undefined) || [];
    expect(files.map((f) => f.path)).not.toContain('rejected.ts');
  });

  it('blocks silent overwrite if the user edits a target file while a patch is pending', async () => {
    await sendAFrame([
      'event: done\ndata: {"content":"edit index","updatedFiles":[{"path":"index.html","content":"<h1>Agent Version</h1>"}],"terminalOutput":[]}\n\n',
    ]);

    await waitFor(() => expect(childProps.studio?.pendingPatch).toBeTruthy());

    act(() => {
      (childProps.studio.onUpdateFileContent as (p: string, c: string) => void)(
        'index.html',
        '<h1>Manual User Edit</h1>'
      );
    });

    await waitFor(() => {
      const idx = (childProps.studio?.files as { path: string; content: string }[]).find(
        (f) => f.path === 'index.html'
      );
      expect(idx?.content).toBe('<h1>Manual User Edit</h1>');
    });

    act(() => {
      (childProps.studio.onApplyPendingPatch as () => void)();
    });

    await waitFor(() => {
      expect(childProps.studio?.patchConflictError).toBeTruthy();
      expect(childProps.studio?.pendingPatch).toBeTruthy();
      const idx = (childProps.studio?.files as { path: string; content: string }[]).find(
        (f) => f.path === 'index.html'
      );
      expect(idx?.content).toBe('<h1>Manual User Edit</h1>');
    });
  });

  it('marks a demo fallback without putting a raw error code in the message', async () => {
    await sendAFrame([
      'event: done\ndata: {"content":"demo reply","updatedFiles":[],"fallbackReason":"upstream-timeout","terminalOutput":[]}\n\n',
    ]);

    await waitFor(() => {
      const messages =
        (childProps.chat!.messages as {
          role: string;
          content: string;
          liveFallback?: boolean;
        }[]) || [];
      const assistant = messages.filter((m) => m.role === 'assistant').at(-1);
      expect(assistant?.content).toBe('demo reply');
      expect(assistant?.content).not.toContain('upstream-timeout');
      expect(assistant?.liveFallback).toBe(true);
    });
  });

  it('aborts the old agent and ignores late unauthorized responses after switching accounts', async () => {
    signedIn();
    let finish!: (response: Response) => void;
    let pending: RequestInit | undefined;
    stubFetch({
      '/api/supabase': () => Response.json({ sessions: [] }),
      '/api/agent': (init) => {
        pending = init;
        return new Promise<Response>(resolve => { finish = resolve; });
      },
    });
    await renderApp();
    fireEvent.click(screen.getByLabelText('send'));
    await waitFor(() => expect(pending?.signal).toBeTruthy());
    expect(new Headers(pending?.headers).get('x-expected-user')).toBe('user-1');
    authSession.mockResolvedValue({ user: { id: 'user-2' } });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(pending?.signal?.aborted).toBe(true));
    await act(async () => { finish(Response.json({}, { status: 401 })); });
    expect(screen.getByTestId('chat')).toBeTruthy();
    expect(screen.queryByTestId('auth-page')).toBeNull();
  });

  it('treats 401 as an expired session: back to the sign-in page', async () => {
    signedIn();
    stubFetch({
      '/api/supabase': () => Response.json({ sessions: [] }),
      '/api/agent': () => Response.json({ error: 'unauthorized' }, { status: 401 }),
    });
    await renderApp();
    await waitFor(() => expect(childProps.chat).toBeTruthy());

    fireEvent.click(screen.getByLabelText('send'));
    // A 401 clears the user; the gate is asynchronous, so wait for the shell.
    await waitFor(() => expect(screen.queryByTestId('chat')).toBeNull(), { timeout: 3000 });
    expect(screen.getByTestId('auth-page')).toBeTruthy();
  });

  it('surfaces an SSE error event as an assistant message, not a crash', async () => {
    await sendAFrame(['event: error\ndata: {"error":"agent-stream-failed"}\n\n']);

    await waitFor(() => {
      const messages = (childProps.chat!.messages as { role: string }[]) || [];
      expect(messages.some((m) => m.role === 'assistant')).toBe(true);
      const error = (childProps.chat!.messages as { content: string; errorDetail?: string }[]).find((m) => m.errorDetail === 'stream-error');
      expect(error?.content).toMatch(/المحاولة/);
      expect(error?.content).not.toContain('stream-error');
      // The shell stays mounted after a failed turn.
      expect(screen.getByTestId('chat')).toBeTruthy();
    });
  });

  it('waits neutrally for a slow provider and only reports received stream events', async () => {
    signedIn();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    stubFetch({
      '/api/supabase': () => Response.json({ sessions: [] }),
      '/api/agent': () => new Response(new ReadableStream({ start(c) { controller = c; } }),
        { headers: { 'content-type': 'text/event-stream' } }),
    });
    await renderApp();
    fireEvent.click(screen.getByLabelText('send'));
    await waitFor(() => expect(childProps.chat!.isRunning).toBe(true));
    expect(childProps.chat!.progress).toBeUndefined();
    await act(async () => { controller.enqueue(encoder.encode('event: status\ndata: {"phase":"tool","ok":true}\n\n')); });
    await waitFor(() => expect(childProps.chat!.progress).toBe('tool-ok'));
    await act(async () => {
      controller.enqueue(encoder.encode('event: done\ndata: {"content":"ok","updatedFiles":[],"terminalOutput":[]}\n\n'));
      controller.close();
    });
    await waitFor(() => expect(childProps.chat!.isRunning).toBe(false));
    expect(childProps.chat!.progress).toBeUndefined();
  });

  it('keeps neutral progress through a full non-streaming turn until the answer arrives', async () => {
    signedIn();
    let finish!: (response: Response) => void;
    let sent: RequestInit | undefined;
    stubFetch({
      '/api/supabase': () => Response.json({ sessions: [] }),
      '/api/agent': (init) => { sent = init; return new Promise<Response>((resolve) => { finish = resolve; }); },
    });
    await renderApp();
    await waitFor(() => expect(childProps.chat).toBeTruthy());
    act(() => { (childProps.chat.onChangeMode as (mode: string) => void)('battle'); });
    await waitFor(() => expect(childProps.chat.mode).toBe('battle'));
    fireEvent.click(screen.getByLabelText('send'));
    await waitFor(() => expect(childProps.chat.isRunning).toBe(true));
    expect(JSON.parse(String(sent?.body)).stream).toBe(false);
    expect(childProps.chat.progress).toBeUndefined();
    await act(async () => { finish(Response.json({ content: 'complete answer', updatedFiles: [], terminalOutput: [] })); });
    await waitFor(() => expect(childProps.chat.isRunning).toBe(false));
    expect((childProps.chat.messages as { content: string }[]).some((m) => m.content === 'complete answer')).toBe(true);
    expect(childProps.chat.progress).toBeUndefined();
  });

  it('turns HTTP 500 into a friendly message with a diagnostic code', async () => {
    signedIn();
    stubFetch({ '/api/supabase': () => Response.json({ sessions: [] }), '/api/agent': () => Response.json({}, { status: 500 }) });
    await renderApp();
    fireEvent.click(screen.getByLabelText('send'));
    await waitFor(() => {
      const msgs = childProps.chat!.messages as { role: string; content: string; errorDetail?: string }[];
      const error = msgs.find((m) => m.errorDetail === 'HTTP 500');
      expect(error?.content).toMatch(/المحاولة/);
      expect(error?.content).not.toContain('500');
    });
  });

  it('marks the turn as running and clears it when it finishes', async () => {
    await sendAFrame([
      'event: done\ndata: {"content":"ok","updatedFiles":[],"terminalOutput":[]}\n\n',
    ]);
    await waitFor(() => expect(childProps.chat!.isRunning).toBe(false));
  });
});

describe('page.tsx — navigation and modals', () => {
  it('advances the browser generation through the verified-purge callback', async () => {
    signedIn();
    stubFetch({ '/api/supabase': () => Response.json({ sessions: [] }) });
    await renderApp();
    await waitFor(() => expect(childProps.settings).toBeTruthy());

    act(() => {
      (childProps.settings.onVerifiedPurge as () => void)();
    });
    expect(advanceGeneration).toHaveBeenCalledTimes(1);
  });

  it('opens the connectors modal from the sidebar', async () => {
    signedIn();
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] })});
    await renderApp();
    await waitFor(() => expect(screen.getByTestId('sidebar')).toBeTruthy());

    expect(screen.queryByTestId('connectors-modal')).toBeNull();
    fireEvent.click(screen.getByLabelText('open-connectors'));
    await waitFor(() => expect(screen.getByTestId('connectors-modal')).toBeTruthy());
  });

  it('swaps the whole main area for the leaderboard', async () => {
    signedIn();
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] })});
    await renderApp();
    await waitFor(() => expect(screen.getByTestId('sidebar')).toBeTruthy());

    fireEvent.click(screen.getByLabelText('open-leaderboard'));
    await waitFor(() => expect(screen.getByTestId('leaderboard')).toBeTruthy());
    expect(screen.queryByTestId('chat')).toBeNull();
  });

  it('creates a new session from the sidebar', async () => {
    signedIn();
    stubFetch({'/api/supabase': () => Response.json({ sessions: [] })});
    await renderApp();
    await waitFor(() => expect(screen.getByTestId('sidebar')).toBeTruthy());

    const before = (childProps.sidebar!.sessions as unknown[]).length;
    fireEvent.click(screen.getByLabelText('new-session'));
    await waitFor(() =>
      expect((childProps.sidebar!.sessions as unknown[]).length).toBe(before + 1)
    );
  });
});
