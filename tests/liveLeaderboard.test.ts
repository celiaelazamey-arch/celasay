import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildLiveLeaderboard, type StoredBattleBallot } from '@/lib/liveLeaderboard';
import { createBattleReceipt, verifyBattleReceipt } from '@/lib/battleReceipt';
import { GET as leaderboardGet } from '@/app/api/leaderboard/route';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

function candidate(slot: 'A' | 'B', modelId: string, live = true, receipt?: string | null) {
  return {
    slot,
    modelId,
    modelName: modelId.toUpperCase(),
    provider: modelId.startsWith('g') ? 'google' : 'openai',
    live,
    ...(receipt ? { receipt } : {}),
    thinking: '',
    toolCalls: [],
    content: 'answer',
  };
}

function ballot(
  vote: 'A' | 'B' | 'tie',
  created: string,
  options: { a?: string; b?: string; live?: boolean } = {}
): StoredBattleBallot {
  const modelA = options.a || 'gemini-3.6-flash';
  const modelB = options.b || 'gpt-6-luna';
  const receipt = createBattleReceipt(modelA, modelB);
  return {
    battle_vote: vote,
    created_at: created,
    battle_candidates: [
      candidate('A', modelA, options.live ?? true, receipt),
      candidate('B', modelB, options.live ?? true, receipt),
    ],
  };
}

function projectedBallot(row: StoredBattleBallot) {
  const candidates = row.battle_candidates as ReturnType<typeof candidate>[];
  const a = candidates.find((item) => item.slot === 'A')!;
  const b = candidates.find((item) => item.slot === 'B')!;
  return {
    battle_vote: row.battle_vote,
    created_at: row.created_at,
    a_model: a.modelId,
    a_name: a.modelName,
    a_provider: a.provider,
    a_live: String(a.live),
    a_receipt: a.receipt,
    b_model: b.modelId,
    b_name: b.modelName,
    b_provider: b.provider,
    b_live: String(b.live),
    b_receipt: b.receipt,
  };
}

describe('live Battle leaderboard', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-test-value-long-enough');
    vi.stubEnv('BATTLE_VOTE_SECRET', 'battle-vote-secret-with-at-least-32-characters');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('calculates deterministic Elo from persisted live ballots', () => {
    const input = [
      ballot('B', '2026-01-01T00:00:00Z'),
      ballot('A', '2026-01-01T00:00:00Z'),
      ballot('A', '2026-01-01T00:00:00Z'),
      ballot('tie', '2026-01-01T00:00:00Z'),
    ];
    const first = buildLiveLeaderboard(input);
    const second = buildLiveLeaderboard([...input].reverse());
    expect(first).toEqual(second);
    expect(first.ballotCount).toBe(4);
    expect(first.entries).toHaveLength(2);
    expect(first.entries[0]).toMatchObject({
      modelId: 'gemini-3.6-flash',
      name: 'Gemini 3.6 Flash',
      provider: 'Google',
      votes: 4,
      wins: 2,
      losses: 1,
      ties: 1,
    });
    expect(first.entries[0].elo).toBeGreaterThan(first.entries[1].elo);
  });

  it('supports one verification-only predecessor during receipt-key rotation', () => {
    const oldSecret = 'old-battle-vote-secret-with-at-least-32-characters';
    const newSecret = 'new-battle-vote-secret-with-at-least-32-characters';
    vi.stubEnv('BATTLE_VOTE_SECRET', oldSecret);
    const oldReceipt = createBattleReceipt('g-model', 'o-model');
    expect(oldReceipt).toBeTruthy();

    vi.stubEnv('BATTLE_VOTE_SECRET', newSecret);
    vi.stubEnv('BATTLE_VOTE_SECRET_PREVIOUS', '');
    expect(
      verifyBattleReceipt(oldReceipt!, { modelA: 'g-model', modelB: 'o-model' })
    ).toBeNull();

    vi.stubEnv('BATTLE_VOTE_SECRET_PREVIOUS', oldSecret);
    expect(
      verifyBattleReceipt(oldReceipt!, { modelA: 'g-model', modelB: 'o-model' })
    ).toMatchObject({ id: expect.any(String), issuedAt: expect.any(String) });

    const newReceipt = createBattleReceipt('g-model', 'o-model');
    expect(verifyBattleReceipt(newReceipt!, { modelA: 'g-model', modelB: 'o-model' })).not.toBeNull();
    vi.stubEnv('BATTLE_VOTE_SECRET_PREVIOUS', '');
    expect(verifyBattleReceipt(newReceipt!, { modelA: 'g-model', modelB: 'o-model' })).not.toBeNull();
  });

  it('excludes template battles, invalid votes, same-model pairs, and tampered receipts', () => {
    const tampered = ballot('A', '2026-01-04T00:00:00Z');
    const tamperedCandidates = tampered.battle_candidates as { receipt?: string }[];
    tamperedCandidates[0].receipt = `${tamperedCandidates[0].receipt}x`;
    const rows: StoredBattleBallot[] = [
      ballot('A', '2026-01-01T00:00:00Z', { live: false }),
      { ...ballot('A', '2026-01-02T00:00:00Z'), battle_vote: 'invalid' },
      ballot('A', '2026-01-03T00:00:00Z', { a: 'same', b: 'same' }),
      ballot('A', '2026-01-03T12:00:00Z', { a: 'unknown-a', b: 'unknown-b' }),
      tampered,
    ];
    expect(buildLiveLeaderboard(rows)).toEqual({ entries: [], ballotCount: 0 });
  });

  it('counts one signed battle receipt at most once', () => {
    const original = ballot('A', '2026-01-01T00:00:00Z');
    const replay = { ...original, created_at: '2026-01-02T00:00:00Z', battle_vote: 'B' };
    const result = buildLiveLeaderboard([original, replay]);
    expect(result.ballotCount).toBe(1);
    expect(result.entries.find((entry) => entry.modelId === 'gemini-3.6-flash')?.wins).toBe(1);
  });

  it('fails closed when unauthenticated', async () => {
    const response = await leaderboardGet(new NextRequest('http://localhost/api/leaderboard'));
    expect(response.status).toBe(401);
  });

  it('returns only aggregate rankings and never user/session/token data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/v1/user')) return Response.json(TEST_USER);
        if (url.includes('/rest/v1/agent_messages')) {
          expect(url).toContain('battle_vote=not.is.null');
          expect(decodeURIComponent(url)).toContain('a_model:battle_candidates->0->>modelId');
          expect(decodeURIComponent(url)).not.toContain('modelName');
          expect(decodeURIComponent(url)).not.toContain('provider');
          return Response.json([projectedBallot(ballot('A', '2026-01-01T00:00:00Z'))]);
        }
        throw new Error(`Unexpected fetch: ${url}`);
      })
    );

    const response = await leaderboardGet(
      new NextRequest('http://localhost/api/leaderboard', {
        headers: { Authorization: `Bearer ${TEST_ACCESS_TOKEN}` },
      })
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.source).toBe('live-battle-votes');
    expect(body.ballotCount).toBe(1);
    expect(body.entries).toHaveLength(2);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(TEST_USER.id);
    expect(serialized).not.toContain(TEST_ACCESS_TOKEN);
    expect(serialized).not.toContain('session');
  });
});
