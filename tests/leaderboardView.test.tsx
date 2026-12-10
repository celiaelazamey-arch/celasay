// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LeaderboardView from '@/components/LeaderboardView';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LeaderboardView live data contract', () => {
  it('renders persisted live rankings and never labels them as a static demo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ok: true,
          source: 'live-battle-votes',
          ballotCount: 3,
          entries: [
            {
              rank: 1,
              modelId: 'gemini-live',
              name: 'Gemini Live',
              provider: 'google',
              elo: 1512,
              votes: 3,
              wins: 2,
              losses: 1,
              ties: 0,
              ci: '±35',
            },
          ],
        })
      )
    );
    const select = vi.fn();
    render(
      <LeaderboardView lang="en" onBackToChat={vi.fn()} onSelectModelForChat={select} />
    );

    await waitFor(() => expect(screen.getByText('Gemini Live')).toBeTruthy());
    expect(document.body.textContent).toContain('3 persisted ballots');
    expect(document.body.textContent).not.toContain('Static demo snapshot');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(select).toHaveBeenCalledWith('gemini-live');
  });

  it('shows an honest empty state rather than falling back to seeded rankings', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: true, source: 'live-battle-votes', ballotCount: 0, entries: [] }))
    );
    render(
      <LeaderboardView lang="en" onBackToChat={vi.fn()} onSelectModelForChat={vi.fn()} />
    );
    await waitFor(() => expect(screen.getByText('No live Battle votes yet')).toBeTruthy());
    expect(document.body.textContent).not.toContain('Claude Sonnet 4 (Thinking)');
  });
});
