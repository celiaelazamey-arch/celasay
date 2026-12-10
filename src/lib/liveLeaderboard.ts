import { verifyBattleReceipt } from '@/lib/battleReceipt';
import { SELECTABLE_MODELS } from '@/lib/models';
import type { LiveLeaderboardEntry } from '@/types/arena';

export interface StoredBattleBallot {
  battle_candidates?: unknown;
  battle_vote?: unknown;
  created_at?: unknown;
}

export interface RankedBattleCandidate {
  slot: 'A' | 'B';
  modelId: string;
  modelName: string;
  provider: string;
  live: boolean;
  receipt?: string;
}

const RANKABLE_MODELS = new Map(
  SELECTABLE_MODELS.filter((model) => model.id !== 'auto').map((model) => [model.id, model] as const)
);

interface MutableStanding {
  modelId: string;
  name: string;
  provider: string;
  rating: number;
  votes: number;
  wins: number;
  losses: number;
  ties: number;
}

function validCandidate(value: unknown, slot: 'A' | 'B'): value is RankedBattleCandidate {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<RankedBattleCandidate>;
  return (
    candidate.slot === slot &&
    candidate.live === true &&
    typeof candidate.modelId === 'string' &&
    candidate.modelId.trim().length > 0
  );
}

function pairFrom(
  ballot: StoredBattleBallot
): { candidates: [RankedBattleCandidate, RankedBattleCandidate]; receiptId: string } | null {
  if (!Array.isArray(ballot.battle_candidates) || ballot.battle_candidates.length !== 2) return null;
  const first = ballot.battle_candidates.find(
    (candidate) => (candidate as { slot?: unknown })?.slot === 'A'
  );
  const second = ballot.battle_candidates.find(
    (candidate) => (candidate as { slot?: unknown })?.slot === 'B'
  );
  if (!validCandidate(first, 'A') || !validCandidate(second, 'B')) return null;
  if (first.modelId === second.modelId || !first.receipt || first.receipt !== second.receipt) return null;
  const verified = verifyBattleReceipt(first.receipt, {
    modelA: first.modelId,
    modelB: second.modelId,
  });
  const canonicalA = RANKABLE_MODELS.get(first.modelId);
  const canonicalB = RANKABLE_MODELS.get(second.modelId);
  if (!verified || !canonicalA || !canonicalB) return null;
  // Names/providers persisted by the browser are display data, not provenance.
  // Derive labels from the server catalog so a valid pair receipt cannot be
  // reused to poison the public aggregate with arbitrary metadata.
  return {
    candidates: [
      { ...first, modelName: canonicalA.name, provider: canonicalA.provider },
      { ...second, modelName: canonicalB.name, provider: canonicalB.provider },
    ],
    receiptId: verified.id,
  };
}

function standing(map: Map<string, MutableStanding>, candidate: RankedBattleCandidate): MutableStanding {
  const current = map.get(candidate.modelId);
  if (current) return current;
  const created: MutableStanding = {
    modelId: candidate.modelId,
    name: candidate.modelName,
    provider: candidate.provider,
    rating: 1500,
    votes: 0,
    wins: 0,
    losses: 0,
    ties: 0,
  };
  map.set(candidate.modelId, created);
  return created;
}

/**
 * Builds a deterministic Elo table exclusively from completed live A/B votes.
 * Built-in/template battles are rejected by the explicit `candidate.live` bit.
 */
export function buildLiveLeaderboard(ballots: StoredBattleBallot[]): {
  entries: LiveLeaderboardEntry[];
  ballotCount: number;
} {
  const ordered = ballots
    .map((ballot) => ({ ballot, pair: pairFrom(ballot) }))
    .filter(
      (
        item
      ): item is {
        ballot: StoredBattleBallot & { battle_vote: 'A' | 'B' | 'tie' };
        pair: NonNullable<ReturnType<typeof pairFrom>>;
      } =>
        item.pair !== null &&
        (item.ballot.battle_vote === 'A' ||
          item.ballot.battle_vote === 'B' ||
          item.ballot.battle_vote === 'tie')
    )
    .sort(
      (left, right) =>
        String(left.ballot.created_at || '').localeCompare(String(right.ballot.created_at || '')) ||
        left.pair.receiptId.localeCompare(right.pair.receiptId)
    );
  const standings = new Map<string, MutableStanding>();
  const countedReceipts = new Set<string>();
  let ballotCount = 0;

  for (const { ballot, pair } of ordered) {
    if (countedReceipts.has(pair.receiptId)) continue;
    countedReceipts.add(pair.receiptId);
    const [candidateA, candidateB] = pair.candidates;
    const a = standing(standings, candidateA);
    const b = standing(standings, candidateB);
    const scoreA = ballot.battle_vote === 'A' ? 1 : ballot.battle_vote === 'B' ? 0 : 0.5;
    const scoreB = 1 - scoreA;
    const expectedA = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
    const expectedB = 1 - expectedA;
    const k = 24;
    a.rating += k * (scoreA - expectedA);
    b.rating += k * (scoreB - expectedB);
    a.votes += 1;
    b.votes += 1;
    if (scoreA === 1) {
      a.wins += 1;
      b.losses += 1;
    } else if (scoreB === 1) {
      b.wins += 1;
      a.losses += 1;
    } else {
      a.ties += 1;
      b.ties += 1;
    }
    ballotCount += 1;
  }

  const sorted = [...standings.values()].sort(
    (a, b) => b.rating - a.rating || b.votes - a.votes || a.modelId.localeCompare(b.modelId)
  );
  return {
    ballotCount,
    entries: sorted.map((item, index) => {
      const uncertainty = Math.max(8, Math.round(60 / Math.sqrt(Math.max(1, item.votes))));
      return {
        rank: index + 1,
        modelId: item.modelId,
        name: item.name,
        provider: item.provider,
        elo: Math.round(item.rating),
        votes: item.votes,
        wins: item.wins,
        losses: item.losses,
        ties: item.ties,
        ci: `±${uncertainty}`,
      };
    }),
  };
}
