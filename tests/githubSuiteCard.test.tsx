// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GitHubSuiteCard, { type GitHubConnectorStatus } from '@/components/GitHubSuiteCard';

const FULL_STATUS: GitHubConnectorStatus = {
  ok: true,
  configured: true,
  connected: true,
  scope: 'read:user,user:email,repo,workflow',
  suiteGranted: true,
  services: {
    repositories: true,
    pull_requests: true,
    issues: true,
    actions: true,
  },
  missingScopes: [],
  accountEmail: 'owner@example.com',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GitHubSuiteCard', () => {
  it('renders nothing when unconfigured or disconnected', () => {
    const { container } = render(
      React.createElement(GitHubSuiteCard, {
        lang: 'en',
        status: { ok: true, configured: true, connected: false },
      })
    );
    expect(container.textContent).toBe('');
  });

  it('shows incremental upgrade CTA pointing to ?suite=1 without any Disconnect button', () => {
    render(
      React.createElement(GitHubSuiteCard, {
        lang: 'en',
        status: {
          ok: true,
          configured: true,
          connected: true,
          suiteGranted: false,
          services: {
            repositories: false,
            pull_requests: false,
            issues: false,
            actions: false,
          },
          missingScopes: ['repo', 'workflow'],
        },
      })
    );
    const upgrade = screen.getByRole('link', { name: /Upgrade GitHub permissions/i });
    expect(upgrade.getAttribute('href')).toBe('/api/connectors/github/connect?suite=1');
    expect(screen.queryByRole('button', { name: /Disconnect/i })).toBeNull();
  });

  it('runs repo, PR merge confirmation, issue, and Actions dispatch calls cleanly', async () => {
    const calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({
          url,
          method: init?.method || 'GET',
          body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
        });
        return new Response(JSON.stringify({ ok: true, repositories: [{ fullName: 'octo/app' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    render(React.createElement(GitHubSuiteCard, { lang: 'en', status: FULL_STATUS }));
    expect(screen.queryByRole('button', { name: /Disconnect/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'List repositories' }));
    await waitFor(() => expect(screen.getByText(/"octo\/app"/)).toBeTruthy());

    // Pull requests tab: merge stays disabled until confirmed
    fireEvent.click(screen.getByRole('tab', { name: 'Pull Requests' }));
    fireEvent.change(screen.getByPlaceholderText('PR #'), { target: { value: '12' } });
    const mergeBtn = screen.getByRole('button', { name: 'Merge PR' }) as HTMLButtonElement;
    expect(mergeBtn.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Confirm merge'));
    expect(mergeBtn.disabled).toBe(false);
    fireEvent.click(mergeBtn);
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.body?.action === 'merge_pull_request' && c.body?.confirm === true)).toBe(true)
    );

    // Issues tab
    fireEvent.click(screen.getByRole('tab', { name: 'Issues' }));
    fireEvent.click(screen.getByRole('button', { name: 'List open issues' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('operation=list_issues'))).toBe(true));

    // Actions tab: invalid JSON fails gracefully client-side
    fireEvent.click(screen.getByRole('tab', { name: 'Actions' }));
    fireEvent.change(screen.getByPlaceholderText('JSON inputs (optional)'), { target: { value: '{bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dispatch workflow' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Invalid JSON'));

    fireEvent.change(screen.getByPlaceholderText('JSON inputs (optional)'), { target: { value: '{"env":"prod"}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dispatch workflow' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.body?.action === 'dispatch_workflow' &&
            (c.body?.inputs as Record<string, string>)?.env === 'prod'
        )
      ).toBe(true)
    );
  });

  it('renders Arabic copy when lang is ar', () => {
    render(React.createElement(GitHubSuiteCard, { lang: 'ar', status: FULL_STATUS }));
    expect(screen.getByText('عمليات GitHub الشاملة — مفعّلة')).toBeTruthy();
  });
});
