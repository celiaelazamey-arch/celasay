// @vitest-environment jsdom
/**
 * UI-3 — Manus-style Connectors panel.
 *
 * Additive slice tests (the pinned contract of ConnectorsModal lives in
 * connectorsModal.test.tsx and stays untouched): the panel must search,
 * filter by the categories that actually exist, and keep the honest
 * live-state contract — a connector reads «connected» only when its real
 * status probe confirms it, never from the static workspace flag alone.
 *
 * Same style as the existing suites: fireEvent plus a fetch stub at the
 * boundary, no user-event, no extra dependencies.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ConnectorsModal from '@/components/ConnectorsModal';
import type { ConnectorApp, Language } from '@/types/arena';

const connector = (
  slug: string,
  name: string,
  overrides: Partial<ConnectorApp> = {}
): ConnectorApp => ({
  slug,
  name,
  nameAr: name,
  category: 'productivity',
  description: `${name} description`,
  descriptionAr: `وصف ${name}`,
  enabled: true,
  connected: false,
  badgeColor: '#22c55e',
  shortCode: slug.slice(0, 2).toUpperCase(),
  tools: [],
  ...overrides,
});

const CONNECTORS = [
  connector('notion', 'Notion'),
  connector('linear', 'Linear', { category: 'dev' }),
  connector('dropbox', 'Dropbox', { category: 'cloud' }),
];

function installFetch(routes: Record<string, unknown> = {}) {
  const impl = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    return {
      ok: true,
      status: 200,
      json: async () => (key ? routes[key] : {}),
    } as unknown as Response;
  });
  vi.stubGlobal('fetch', impl);
}

function renderModal(
  overrides: Partial<React.ComponentProps<typeof ConnectorsModal>> = {}
) {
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
  return render(React.createElement(ConnectorsModal, props));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Connectors panel (UI-3)', () => {
  it('renders the panel with its title, search, and honest live count', async () => {
    installFetch();
    renderModal();

    const panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('Connectors');
    expect(panel.textContent).toContain('real live probes');
    expect(screen.getByTestId('connectors-search-input')).toBeTruthy();
    // Probes answer with empty bodies — nothing is connected for real.
    expect(screen.getByTestId('connectors-live-count').textContent).toContain(
      '0 live of 3'
    );
  });

  it('filters the cards through the search input', async () => {
    installFetch();
    renderModal();

    fireEvent.change(screen.getByTestId('connectors-search-input'), {
      target: { value: 'linear' },
    });

    const panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('Linear');
    expect(panel.textContent).not.toContain('Notion description');
    expect(panel.textContent).not.toContain('Dropbox description');
  });

  it('filters the cards through the honest category chips', async () => {
    installFetch();
    renderModal();

    // Only categories that exist in the workspace are offered — dev exists,
    // so its chip renders; there is no fabricated taxonomy beyond that.
    expect(screen.getByTestId('connectors-category-dev')).toBeTruthy();
    fireEvent.click(screen.getByTestId('connectors-category-dev'));

    let panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('Linear');
    expect(panel.textContent).not.toContain('Dropbox description');

    fireEvent.click(screen.getByTestId('connectors-category-all'));
    panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('Dropbox');
    expect(panel.textContent).toContain('Notion');
  });

  it('shows the empty state when nothing matches the search', async () => {
    installFetch();
    renderModal();

    fireEvent.change(screen.getByTestId('connectors-search-input'), {
      target: { value: 'zzz' },
    });

    expect(screen.getByTestId('connectors-empty-state').textContent).toContain(
      'No connectors match your search'
    );
  });

  it('marks a connector live only when its real probe confirms it', async () => {
    installFetch({
      '/api/connectors/notion/status': { ok: true, configured: true, connected: true },
    });
    renderModal();

    await waitFor(() =>
      expect(screen.getByTestId('connectors-live-count').textContent).toContain(
        '1 live of 3'
      )
    );

    const panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('Live · Connected');
    // The other two stay honestly available, never dressed up as connected.
    expect(panel.textContent).toContain('Available · awaiting setup or consent');
  });

  it('never shows a live state for a connector the workspace paused', async () => {
    installFetch({
      '/api/connectors/notion/status': { ok: true, configured: true, connected: true },
    });
    renderModal({
      connectors: [
        connector('notion', 'Notion', { enabled: false, connected: true }),
        connector('linear', 'Linear', { category: 'dev' }),
      ],
    });

    const panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('Paused');
    expect(panel.textContent).not.toContain('Live · Connected');
    expect(screen.getByTestId('connectors-live-count').textContent).toContain(
      '0 live of 2'
    );
  });

  it('renders Arabic panel copy when lang is ar', async () => {
    installFetch();
    renderModal({ lang: 'ar' as Language });

    const panel = screen.getByTestId('connectors-panel');
    expect(panel.textContent).toContain('الموصّلات');
    expect(panel.textContent).toContain('الكل');
    // The search hint lives in the input's placeholder attribute, not in text.
    expect(
      screen.getByTestId('connectors-search-input').getAttribute('placeholder')
    ).toBe('ابحث في الموصّلات…');
  });

  it('routes the card toggle through onToggleConnector without selecting the card', async () => {
    installFetch();
    const onToggleConnector = vi.fn();
    renderModal({ onToggleConnector });

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Notion' }));

    expect(onToggleConnector).toHaveBeenCalledTimes(1);
    expect(onToggleConnector).toHaveBeenCalledWith('notion');
  });
});
