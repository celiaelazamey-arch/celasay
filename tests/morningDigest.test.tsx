// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import MorningDigest from '@/components/MorningDigest';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch(overrides: {
  unread?: Record<string, unknown>;
  events?: Record<string, unknown>;
  status?: Record<string, unknown>;
  draft?: Record<string, unknown>;
  onDraft?: (body: Record<string, unknown>) => void;
}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('service=unread')) {
        return Response.json(
          overrides.unread ?? { ok: true, unreadCount: 0, messages: [] }
        );
      }
      if (url.includes('service=calendar')) {
        return Response.json(overrides.events ?? { ok: true, events: [] });
      }
      if (url.includes('service=status')) {
        return Response.json(
          overrides.status ?? { ok: true, accountEmail: 'owner@example.com' }
        );
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        overrides.onDraft?.(body);
        return Response.json(overrides.draft ?? { ok: true, service: 'gmail', action: 'draft-created' });
      }
      return Response.json({ ok: false }, { status: 400 });
    })
  );
  return calls;
}

describe('morning digest reports only what it can see', () => {
  it('asks Gmail for unread mail, not for the latest mail', async () => {
    const calls = stubFetch({});
    render(<MorningDigest lang="ar" />);
    await waitFor(() => expect(calls.some((c) => c.includes('service=unread'))).toBe(true));
    // The old code path is `service=gmail`, which means "latest 8", not "unread".
    expect(calls.some((c) => c.endsWith('service=gmail'))).toBe(false);
  });

  it('shows the count Gmail reports and labels it an estimate', async () => {
    stubFetch({
      unread: {
        ok: true,
        unreadCount: 42,
        messages: [
          { id: 'm1', from: 'a@b.com', subject: 'Invoice', snippet: 'due' },
        ],
      },
    });
    render(<MorningDigest lang="ar" />);
    expect(await screen.findByText('42')).toBeTruthy();
    expect(document.body.textContent).toContain('تقدير من Gmail');
  });

  it('shows upcoming events with their time', async () => {
    stubFetch({
      events: {
        ok: true,
        events: [{ id: 'e1', summary: 'Standup', start: '2026-12-12T09:00:00.000Z' }],
      },
    });
    render(<MorningDigest lang="en" />);
    expect(await screen.findByText('Standup')).toBeTruthy();
  });

  it('refuses to draft without a valid recipient instead of posting an invalid draft', async () => {
    const onDraft = vi.fn();
    stubFetch({ status: { ok: true, accountEmail: null }, onDraft });
    render(<MorningDigest lang="ar" />);
    const button = await screen.findByRole('button', { name: /جهّز مسوّدة/ });
    fireEvent.click(button);
    await waitFor(() => expect(onDraft).not.toHaveBeenCalled());
  });

  it('creates a draft addressed to the connected account, never "me"', async () => {
    const onDraft = vi.fn();
    stubFetch({ onDraft });
    render(<MorningDigest lang="ar" />);
    const button = await screen.findByRole('button', { name: /جهّز مسوّدة/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(onDraft).toHaveBeenCalled());
    const body = onDraft.mock.calls[0][0];
    expect(body.to).toBe('owner@example.com');
    expect(body.to).not.toBe('me');
    expect(String(body.body)).toContain('تقدير من Gmail');
  });

  it('states the permission problem instead of showing zeros that look like real data', async () => {
    stubFetch({
      // الكود الذي يعيده مسار القراءة فعلًا عند نقص المنحة
      unread: { ok: false, error: 'insufficient-google-scope' },
    });
    render(<MorningDigest lang="en" />);
    await waitFor(() =>
      expect(document.body.textContent).toContain('Read permission not granted yet')
    );
    expect(screen.queryByText('0')).toBeNull();
  });
});
