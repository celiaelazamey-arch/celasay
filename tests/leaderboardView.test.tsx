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

    await waitFor(() => expect(screen.getAllByText('Gemini Live').length).toBeGreaterThan(0));
    expect(document.body.textContent).toContain('3 persisted ballots');
    expect(document.body.textContent).not.toContain('Static demo snapshot');
    const eloChart = screen.getByRole('img', { name: 'Live model elo chart' });
    expect(eloChart.textContent).toContain('1512');
    fireEvent.click(screen.getByRole('button', { name: 'Votes' }));
    const votesChart = screen.getByRole('img', { name: 'Live model votes chart' });
    expect(votesChart.textContent).toContain('3');
    expect(screen.getByRole('button', { name: 'Votes' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Wins' }));
    expect(screen.getByRole('img', { name: 'Live model wins chart' }).textContent).toContain('2');
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(select).toHaveBeenCalledWith('gemini-live');
  });

  it('hides the chart and explains a zero-result filter without breaking the layout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({
        ok: true,
        source: 'live-battle-votes',
        ballotCount: 1,
        entries: [{
          rank: 1, modelId: 'live-model', name: 'Live Model', provider: 'example',
          elo: 1500, votes: 1, wins: 1, losses: 0, ties: 0, ci: '±30',
        }],
      }))
    );
    render(
      <LeaderboardView lang="en" onBackToChat={vi.fn()} onSelectModelForChat={vi.fn()} />
    );
    await waitFor(() => expect(screen.getByRole('img', { name: 'Live model elo chart' })).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText('Filter models...'), { target: { value: 'no match' } });
    expect(screen.queryByRole('img', { name: 'Live model elo chart' })).toBeNull();
    expect(screen.getByText('No models match this filter')).toBeTruthy();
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
