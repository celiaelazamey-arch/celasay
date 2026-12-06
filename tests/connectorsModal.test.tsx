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

    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(8));

    const byUrl = (fragment: string) => calls.find((c) => c.url.includes(fragment));

    expect(byUrl('/api/github?repo=')).toBeTruthy();
    expect(byUrl('/api/vercel')).toMatchObject({
      method: 'POST',
      body: { action: 'status' },
    });
    expect(byUrl('/api/supabase')).toBeTruthy();
    expect(byUrl('/api/connectors/google-drive/status')).toMatchObject({ method: 'GET' });
    expect(byUrl('/api/connectors/google-drive?listFiles=1')).toBeTruthy();
    expect(byUrl('/api/connectors/notion/status')).toBeTruthy();
    expect(byUrl('/api/connectors/github/status')).toBeTruthy();
    expect(byUrl('/api/connectors/linear/status')).toBeTruthy();
    expect(byUrl('/api/connectors/dropbox/status')).toBeTruthy();
  });

  it('skips the Supabase status probe when there is no owner token', async () => {
    const calls = installFetch();
    renderModal({ ownerToken: '' });

    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(7));
    expect(calls.find((c) => c.url === '/api/supabase')).toBeUndefined();
  });

  it('re-probes when authUserId changes', async () => {
    const calls = installFetch();
    const { rerender, props } = renderModal({ authUserId: null });
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(8));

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
  it('shows the live-integration disclaimer without claiming demos are connected', () => {
    installFetch();
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('illustrative demos');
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
});
