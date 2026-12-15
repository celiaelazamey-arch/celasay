import { NextRequest, NextResponse } from 'next/server';
import { buildHeaders } from '@/app/api/supabase/route';
import { readResponseTextWithLimit } from '@/lib/boundedResponse';
import {
  buildLiveLeaderboard,
  type RankedBattleCandidate,
  type StoredBattleBallot,
} from '@/lib/liveLeaderboard';
import { operationalAudit } from '@/lib/operationalAudit';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';

const UPSTREAM_TIMEOUT_MS = 5000;
const MAX_BALLOTS = 5000;
const MAX_UPSTREAM_BYTES = 20_000_000;

interface ProjectedBattleBallot {
  battle_vote?: unknown;
  created_at?: unknown;
  a_model?: unknown;
  a_live?: unknown;
  a_receipt?: unknown;
  b_model?: unknown;
  b_live?: unknown;
  b_receipt?: unknown;
}

const PROJECTION = [
  'battle_vote',
  'created_at',
  'a_model:battle_candidates->0->>modelId',
  'a_live:battle_candidates->0->>live',
  'a_receipt:battle_candidates->0->>receipt',
  'b_model:battle_candidates->1->>modelId',
  'b_live:battle_candidates->1->>live',
  'b_receipt:battle_candidates->1->>receipt',
].join(',');

function candidateFromProjection(
  row: ProjectedBattleBallot,
  prefix: 'a' | 'b'
): RankedBattleCandidate {
  const value = (suffix: string): unknown => row[`${prefix}_${suffix}` as keyof ProjectedBattleBallot];
  return {
    slot: prefix === 'a' ? 'A' : 'B',
    modelId: typeof value('model') === 'string' ? String(value('model')) : '',
    modelName: '',
    provider: '',
    live: value('live') === true || value('live') === 'true',
    ...(typeof value('receipt') === 'string' ? { receipt: String(value('receipt')) } : {}),
  };
}

function ballotFromProjection(row: ProjectedBattleBallot): StoredBattleBallot {
  return {
    battle_vote: row.battle_vote,
    created_at: row.created_at,
    battle_candidates: [candidateFromProjection(row, 'a'), candidateFromProjection(row, 'b')],
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const finish = <T extends Response>(response: T): T =>
    auth.applyCookies ? auth.applyCookies(response) : response;

  const limit = await enforceRateLimit(`leaderboard:${auth.user.id}`, 30, 60_000);
  if (!limit.ok) {
    return finish(
      NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      )
    );
  }

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url) {
    return finish(
      NextResponse.json(
        { ok: false, error: 'supabase-url-not-configured' },
        { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }
  if (!serviceKey) {
    return finish(
      NextResponse.json(
        { ok: false, error: 'leaderboard-not-configured' },
        { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }

  try {
    const query = new URLSearchParams({
      select: PROJECTION,
      battle_vote: 'not.is.null',
      battle_candidates: 'not.is.null',
      order: 'created_at.desc',
      limit: String(MAX_BALLOTS),
    });
    const upstream = await fetch(`${url}/rest/v1/agent_messages?${query}`, {
      headers: buildHeaders(serviceKey),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!upstream.ok) {
      return finish(
        NextResponse.json(
          { ok: false, error: 'leaderboard-upstream-failed' },
          { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
        )
      );
    }
    const rawText = await readResponseTextWithLimit(upstream, MAX_UPSTREAM_BYTES);
    const raw: unknown = JSON.parse(rawText);
    const rows = Array.isArray(raw) ? (raw as ProjectedBattleBallot[]) : [];
    const table = buildLiveLeaderboard(rows.map(ballotFromProjection));
    const truncated = rows.length >= MAX_BALLOTS;
    operationalAudit({
      component: 'leaderboard',
      action: 'aggregate-read',
      outcome: 'succeeded',
      count: table.ballotCount,
      truncated,
    });
    return finish(
      NextResponse.json(
        {
          ok: true,
          source: 'live-battle-votes',
          generatedAt: new Date().toISOString(),
          truncated,
          ...table,
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  } catch {
    return finish(
      NextResponse.json(
        { ok: false, error: 'leaderboard-unavailable' },
        { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
      )
    );
  }
}
