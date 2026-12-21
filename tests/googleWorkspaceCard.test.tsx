// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GoogleWorkspaceCard from '@/components/GoogleWorkspaceCard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GoogleWorkspaceCard', () => {
  it('shows the explicit permission upgrade when the Drive grant is incomplete', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ok: true,
          configured: true,
          connected: true,
          fullyGranted: false,
          accountEmail: 'owner@example.com',
          services: { gmail: false, calendar: false, docs: false, sheets: false, slides: false },
        })
      )
    );
    render(<GoogleWorkspaceCard lang="en" />);
    const link = await screen.findByRole('link', { name: 'Upgrade safe permissions' });
    expect(link.getAttribute('href')).toBe('/api/connectors/google-drive/connect?workspace=1');
    expect(document.body.textContent).toContain('never send');
  });

  it('allows already-approved services on a partial grant while keeping other actions disabled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ok: true,
          configured: true,
          connected: true,
          fullyGranted: false,
          services: { gmail: false, calendar: true, docs: false, sheets: false, slides: false },
        })
      )
    );
    render(<GoogleWorkspaceCard lang="en" />);
    expect(await screen.findByText('Google Workspace — Connected — partial access')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Upcoming events/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: /Latest mail/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'Upgrade safe permissions' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save draft only' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('reads Gmail and creates a draft through the app route without a send control', async () => {
    const calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        calls.push({
          url,
          method,
          ...(init?.body ? { body: JSON.parse(String(init.body)) as Record<string, unknown> } : {}),
        });
        if (url.includes('service=status')) {
          return Response.json({
            ok: true,
            configured: true,
            connected: true,
            fullyGranted: true,
            accountEmail: 'owner@example.com',
            services: { gmail: true, calendar: true, docs: true, sheets: true, slides: true },
          });
        }
        if (url.includes('service=gmail')) {
          return Response.json({ ok: true, service: 'gmail', messages: [] });
        }
        return Response.json({ ok: true, service: 'gmail', action: 'draft-created', draft: { id: 'd1' } });
      })
    );
    render(<GoogleWorkspaceCard lang="en" />);
    await screen.findByText('Google Workspace — Ready');

    fireEvent.click(screen.getByRole('button', { name: /Latest mail/ }));
    await waitFor(() => expect(calls.some((call) => call.url.includes('service=gmail'))).toBe(true));

    fireEvent.change(screen.getByPlaceholderText('To'), { target: { value: 'test@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('Subject'), { target: { value: 'Subject' } });
    fireEvent.change(screen.getByPlaceholderText('Draft body'), { target: { value: 'Body' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft only' }));
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.method === 'POST' && call.body?.action === 'create-gmail-draft'
        )
      ).toBe(true)
    );
    expect(screen.queryByRole('button', { name: /send/i })).toBeNull();
  });
});
