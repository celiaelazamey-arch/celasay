// @vitest-environment jsdom
/**
 * Characterisation tests for ConnectorsModal.
 *
 * The component sits at 0% coverage and is the one file in the codebase headed
 * for extraction/splitting. What is pinned here is therefore not "coverage" but
 * the *contract* a future refactor must not break:
 *
 *   1. Which requests it fires on open (path + method + body), so a split that
 *      loses a status probe turns red instead of quietly dropping a connector.
 *   2. What it renders per connector state (unconfigured / error / connected /
 *      disconnected), so markup ids stay addressable.
 *
 * Deliberately no user-event, no jest-dom, no MSW: `fireEvent` plus a `fetch`
 * stub at the boundary is enough, and it keeps the dependency surface at three
 * devDeps. Only the `fetch` boundary is faked — everything inside the component
 * runs for real.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ConnectorsModal from '@/components/ConnectorsModal';
import type { ConnectorApp, Language } from '@/types/arena';

const connector = (slug: string, name: string, overrides: Partial<ConnectorApp> = {}): ConnectorApp => ({
  slug,
  name,
  nameAr: name,
  category: 'cloud',
  description: `${name} description`,
  descriptionAr: `${name} description`,
  enabled: true,
  connected: false,
  badgeColor: '#22c55e',
  shortCode: slug.slice(0, 2).toUpperCase(),
  tools: [],
  ...overrides,
});

const CONNECTORS = [
  connector('supabase', 'Supabase'),
  connector('github', 'GitHub', { connected: true }),
  connector('vercel', 'Vercel'),
  connector('google-drive', 'Google Drive'),
  connector('notion', 'Notion'),
  connector('linear', 'Linear'),
  connector('dropbox', 'Dropbox'),
];

type Call = { url: string; method: string; body: unknown };

/** Routes every request the modal makes; returns whatever was asked for. */
function installFetch(routes: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    return {
      ok: true,
      status: 200,
      json: async () => (key ? routes[key] : {}),
    } as unknown as Response;
  });
  vi.stubGlobal('fetch', impl);
  return calls;
}

function renderModal(overrides: Partial<React.ComponentProps<typeof ConnectorsModal>> = {}) {
  const props = {
    open: true,
    lang: 'en' as Language,
    connectors: CONNECTORS,
    activeSession: undefined,
    ownerToken: 'owner-token',
    authUserId: null,
    connectorNotice: null,
    onClose: vi.fn(),
    onToggleConnector: vi.fn(),
    ...overrides,
  };
  const utils = render(React.createElement(ConnectorsModal, props));
  return { ...utils, props };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ConnectorsModal — request contract', () => {
  it('fires every status probe on open, with the right method and body', async () => {
    const calls = installFetch();
    renderModal();

    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(9));

    const byUrl = (fragment: string) => calls.find((c) => c.url.includes(fragment));

    expect(byUrl('/api/github?repo=')).toBeTruthy();
    expect(byUrl('/api/vercel')).toMatchObject({
      method: 'POST',
      body: { action: 'status' },
    });
    expect(byUrl('/api/supabase')).toBeTruthy();
    expect(byUrl('/api/connectors/google-drive/status')).toMatchObject({ method: 'GET' });
    expect(byUrl('/api/connectors/google-drive?listFiles=1')).toBeTruthy();
    expect(byUrl('/api/connectors/google-workspace?service=status')).toBeTruthy();
    expect(byUrl('/api/connectors/notion/status')).toBeTruthy();
    expect(byUrl('/api/connectors/github/status')).toBeTruthy();
    expect(byUrl('/api/connectors/linear/status')).toBeTruthy();
    expect(byUrl('/api/connectors/dropbox/status')).toBeTruthy();
  });

  it('skips the Supabase status probe when there is no owner token', async () => {
    const calls = installFetch();
    renderModal({ ownerToken: '' });

    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(8));
    expect(calls.find((c) => c.url === '/api/supabase')).toBeUndefined();
  });

  it('re-probes when authUserId changes', async () => {
    const calls = installFetch();
    const { rerender, props } = renderModal({ authUserId: null });
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(9));

    const before = calls.length;
    rerender(React.createElement(ConnectorsModal, { ...props, authUserId: 'user-1' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  });

  it('renders nothing and probes nothing while closed', () => {
    const calls = installFetch();
    renderModal({ open: false });
    expect(calls.length).toBe(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ConnectorsModal — rendered states', () => {
  it('shows the live-integration boundary without claiming unconsented accounts are connected', async () => {
    installFetch();
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('server setup and your account consent');
    await waitFor(() => expect(dialog.textContent).toContain('Available · awaiting setup or consent'));
    expect(dialog.textContent).not.toContain('Enabled · Demo interface');
  });

  it('maps granted Google Workspace services to five live connector states', async () => {
    installFetch({
      '/api/connectors/google-workspace?service=status': {
        ok: true,
        configured: true,
        connected: true,
        fullyGranted: true,
        services: { gmail: true, calendar: true, docs: true, sheets: true, slides: true },
      },
    });
    renderModal({
      connectors: [
        connector('gmail', 'Gmail'),
        connector('google_calendar', 'Google Calendar'),
        connector('google_docs', 'Google Docs'),
        connector('google_sheets', 'Google Sheets'),
        connector('google_slides', 'Google Slides'),
      ],
    });
    await waitFor(() => expect(screen.getAllByText('Live · Connected')).toHaveLength(5));
  });

  it('renders Arabic copy when lang is ar', () => {
    installFetch();
    renderModal({ lang: 'ar' });
    expect(screen.getByRole('dialog').textContent).toContain('مركز التكامل السحابي');
  });

  it('surfaces a connector notice the parent passes in', () => {
    installFetch();
    renderModal({ connectorNotice: { kind: 'error', message: 'Dropbox token expired' } });
    expect(screen.getByRole('dialog').textContent).toContain('Dropbox token expired');
  });

  it('closes through the close button and through Escape', () => {
    installFetch();
    const { props } = renderModal();

    fireEvent.click(screen.getByLabelText('Close'));
    expect(props.onClose).toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it('reflects a connected GitHub status probe', async () => {
    installFetch({
      '/api/connectors/github/status': { ok: true, configured: true, connected: true, accountEmail: 'dev@example.com' },
    });
    renderModal();
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain('dev@example.com')
    );
  });

  it('ignores stale seed connected=true on the GitHub grid card when github/status is false', async () => {
    const calls = installFetch({
      '/api/connectors/github/status': { ok: true, configured: true, connected: false },
    });
    renderModal({
      connectors: [connector('github', 'GitHub', { connected: true })],
    });
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('/api/connectors/github/status'))).toBe(true)
    );
    expect(screen.queryByText('Live · Connected')).toBeNull();
    expect(screen.getByRole('dialog').textContent).toContain('Available · awaiting setup or consent');
  });

  it('drives the GitHub grid card Live badge from github/status and clears it on disconnect', async () => {
    installFetch({
      '/api/connectors/github/status': {
        ok: true,
        configured: true,
        connected: true,
        accountEmail: 'dev@example.com',
      },
      '/api/connectors/github/disconnect': { ok: true, connected: false },
    });
    renderModal({
      connectors: [connector('github', 'GitHub', { connected: false })],
    });
    await waitFor(() => expect(screen.getAllByText('Live · Connected')).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(screen.queryByText('Live · Connected')).toBeNull());
  });
});

/**
 * Interaction tests for the five connector cards.
 *
 * No `user-event`: `fireEvent` dispatches the same React click path, and the
 * component has no pointer/typing sequences to simulate. What matters here is
 * that each Disconnect posts to *its own* endpoint and flips *its own* state —
 * exactly the coupling a split would break.
 */
const CONNECTED = {
  '/api/connectors/google-drive/status': { ok: true, configured: true, connected: true },
  '/api/connectors/notion/status': { ok: true, configured: true, connected: true, accountEmail: 'n@example.com' },
  '/api/connectors/github/status': { ok: true, configured: true, connected: true, accountEmail: 'g@example.com' },
  '/api/connectors/linear/status': { ok: true, configured: true, connected: true, accountEmail: 'l@example.com' },
  '/api/connectors/dropbox/status': { ok: true, configured: true, connected: true, accountEmail: 'd@example.com' },
};

/**
 * Cards render in a fixed DOM order — Drive, Notion, GitHub, Linear, Dropbox —
 * and each armed card shows exactly one "Disconnect". Asserting the count keeps
 * a refactor from silently dropping a card's disconnect affordance.
 */
async function connectAll() {
  const calls = installFetch(CONNECTED);
  renderModal();
  await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('d@example.com'));
  const buttons = screen.getAllByRole('button', { name: 'Disconnect' });
  expect(buttons).toHaveLength(5);
  return { calls, buttons };
}

describe('ConnectorsModal — disconnect, one connector at a time', () => {
  const cases: [string, number, string][] = [
    ['google drive', 0, '/api/connectors/google-drive'],
    ['notion', 1, '/api/connectors/notion/disconnect'],
    ['github', 2, '/api/connectors/github/disconnect'],
    ['linear', 3, '/api/connectors/linear/disconnect'],
    ['dropbox', 4, '/api/connectors/dropbox/disconnect'],
  ];

  it.each(cases)('posts to the %s endpoint and only that one', async (_name, index, endpoint) => {
    const { calls, buttons } = await connectAll();
    const before = calls.length;

    fireEvent.click(buttons[index]);

    await waitFor(() => {
      const after = calls.slice(before);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({ url: endpoint, method: 'POST' });
    });
  });

  it('posts action=disconnect for google drive, which shares its endpoint', async () => {
    const { calls, buttons } = await connectAll();
    const before = calls.length;
    fireEvent.click(buttons[0]);

    await waitFor(() => {
      const call = calls.slice(before)[0];
      expect(call.url).toBe('/api/connectors/google-drive');
      expect(call.body).toEqual({ action: 'disconnect' });
    });
  });

  it('clears the identity line after a disconnect resolves', async () => {
    const { buttons } = await connectAll();
    fireEvent.click(buttons[1]); // notion

    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).not.toContain('n@example.com')
    );
  });
});

describe('ConnectorsModal — read-only actions and notices', () => {
  it('loads Linear issues only when asked, then caps the list at six', async () => {
    const issues = Array.from({ length: 9 }, (_, i) => ({
      identifier: `ENG-${i}`,
      title: `Issue ${i}`,
      url: `https://linear.app/i/${i}`,
      state: 'Todo',
    }));
    const calls = installFetch({
      ...CONNECTED,
      '/api/connectors/linear/issues': { ok: true, issues },
    });
    renderModal();
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('l@example.com'));

    // No request until the button is pressed.
    expect(calls.find((c) => c.url.includes('/linear/issues'))).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.includes('/linear/issues'))).toBeTruthy()
    );
    await waitFor(() => {
      const text = screen.getByRole('dialog').textContent!;
      expect(text).toContain('ENG-0');
      expect(text).toContain('ENG-5');
      expect(text).not.toContain('ENG-6');
    });
  });

  it('refreshes the Dropbox identity from its own endpoint', async () => {
    const calls = installFetch({
      ...CONNECTED,
      '/api/connectors/dropbox/account': {
        ok: true,
        connected: true,
        account: { login: 'dropbox-user', email: 'd@example.com' },
      },
    });
    renderModal();
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('d@example.com'));

    fireEvent.click(screen.getByRole('button', { name: 'Refresh identity' }));
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain('✓ Account: dropbox-user')
    );
    expect(calls.find((c) => c.url === '/api/connectors/dropbox/account')).toBeTruthy();
  });

  it('surfaces a failed Linear fetch instead of an empty list', async () => {
    installFetch({
      ...CONNECTED,
      '/api/connectors/linear/issues': { ok: false, error: 'linear-unauthorized' },
    });
    renderModal();
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('l@example.com'));

    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain('linear-unauthorized')
    );
  });

  it('syncs the session to Supabase through cloudSync and reports success', async () => {
    const calls = installFetch({
      ...CONNECTED,
      '/api/supabase': { ok: true },
    });
    renderModal({
      activeSession: {
        id: 'session-1',
        title: 'Session',
        createdAt: '2026-01-01T00:00:00.000Z',
        messages: [],
        files: [],
      } as unknown as React.ComponentProps<typeof ConnectorsModal>['activeSession'],
      authUserId: 'user-1',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sync Session to Supabase' }));

    await waitFor(() => {
      const post = calls.find((c) => c.url === '/api/supabase' && c.method === 'POST');
      expect(post).toBeTruthy();
      expect((post!.body as { session: { id: string } }).session.id).toBe('session-1');
    });
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain('✓ Synced to Cloud')
    );
  });

  it('reports a failed Supabase sync with the server error code', async () => {
    installFetch({
      ...CONNECTED,
      '/api/supabase': { ok: false, error: 'supabase-not-configured' },
    });
    renderModal({
      activeSession: {
        id: 'session-2',
        title: 'Session',
        createdAt: '2026-01-01T00:00:00.000Z',
        messages: [],
        files: [],
      } as unknown as React.ComponentProps<typeof ConnectorsModal>['activeSession'],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sync Session to Supabase' }));
    await waitFor(() =>
      expect(screen.getByRole('dialog').textContent).toContain('Sync not configured')
    );
  });

  it('surfaces Vercel diagnostic detail, duplicate project warning, and re-checks on click', async () => {
    const calls = installFetch({
      '/api/vercel': {
        configured: false,
        error: 'scope-access-denied',
        duplicateProjects: ['celasay-m63k'],
      },
    });
    renderModal();
    await waitFor(() => {
      const text = screen.getByRole('dialog').textContent!;
      expect(text).toContain('VERCEL_TEAM_ID');
      expect(text).toContain('celasay-m63k');
    });

    const before = calls.filter((c) => c.url === '/api/vercel').length;
    fireEvent.click(screen.getByRole('button', { name: 'Re-check Vercel' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url === '/api/vercel').length).toBe(before + 1)
    );
  });

  it('clears a parent notice when the clear control is pressed', async () => {
    installFetch();
    const onClearNotice = vi.fn();
    renderModal({ connectorNotice: { kind: 'success', message: 'Saved' }, onClearNotice });
    // Named, so it can be reached the way a screen reader reaches it rather
    // than by hunting for the first button inside the region.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(onClearNotice).toHaveBeenCalled();
  });
});
