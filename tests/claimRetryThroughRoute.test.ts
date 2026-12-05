import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as supabasePost } from '../src/app/api/supabase/route';
import { TEST_ACCESS_TOKEN, TEST_USER } from './helpers/authStub';

/**
 * F9c — the retry path, end to end through the real route.
 *
 * The route executes unchanged; the only stand-in is PostgREST itself: the
 * PostgREST adapter below turns the route's JSON body into a call to the real
 * `sync_owned_session` function, which runs on real PostgreSQL (PGlite) with
 * the full migration chain. So:
 *
 *   real route → real HTTP body → real SQL function → real committed rows
 *
 * **Declared limit (do not soften this):** the network hop is simulated. The
 * adapter can throw *after* the RPC committed, which models a response lost
 * after a successful write — it does not prove anything about a live
 * Supabase/PostgREST deployment, TLS, or proxies in between.
 */

const OWNER = 'owner-token-ABCDEFGH';
const KEY = 'f9c-lost-response-0001';

let db: PGlite;

/** The DB shape (`p_session`), which the route builds from its camelCase input. */
const session = (id: string) => ({
  id,
  title: 'Retry session',
  mode: 'agent',
  model_id: 'auto',
  repo: 'celiaelazamey-arch/celasay',
  branch: 'main',
});

const SQL_FOR: Record<string, string> = {
  p_action: '',
  p_user_id: '::uuid',
  p_owner_token: '',
  p_session: '::jsonb',
  p_files: '::jsonb',
  p_messages: '::jsonb',
  p_prune: '',
  p_idempotency_key: '',
};

/** Calls the real function the way PostgREST would: named arguments, JSON body. */
async function callRpc(body: Record<string, unknown>) {
  const cols = Object.keys(body).filter((c) => c in SQL_FOR);
  const args = cols.map((c, i) => `${c} => $${i + 1}${SQL_FOR[c]}`);
  const values = cols.map((c) => {
    const v = body[c];
    return (typeof v === 'object' && v !== null ? JSON.stringify(v) : v) as never;
  });
  const r = await db.query<{ result: Record<string, unknown> }>(
    `select public.sync_owned_session(${args.join(', ')}) as result`,
    values
  );
  return r.rows[0].result;
}

/**
 * Stand-in for PostgREST. `loseNextRpcResponse` makes the adapter commit the
 * call and *then* fail, which is the exact scenario F9 exists for.
 */
function installPostgrest(loseNextRpcResponse = false) {
  let lose = loseNextRpcResponse;
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify(TEST_USER), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/rest/v1/rpc/sync_owned_session')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const result = await callRpc(body);
      if (lose) {
        lose = false;
        throw new TypeError('fetch failed: response lost after commit');
      }
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const claimRequest = () =>
  new NextRequest('http://localhost/api/supabase', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
      'x-forwarded-for': '10.9.0.7',
    },
    body: JSON.stringify({
      action: 'claim',
      session: { id: 'lost-response' },
      ownerToken: OWNER,
      idempotencyKey: KEY,
    }),
  });

async function sessionRow(id: string) {
  const r = await db.query<{ user_id: string | null; owner_token: string; updated_at: Date }>(
    'select user_id, owner_token, updated_at from public.agent_sessions where id = $1',
    [id]
  );
  return r.rows[0];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; ' +
      'create schema auth; create table auth.users (id uuid primary key);'
  );
  await db.exec(`insert into auth.users (id) values ('${TEST_USER.id}');`);
  for (const f of [
    '20261203000000_init_schema.sql',
    '20261203000001_add_user_id_auth.sql',
    '20261204000000_atomic_session_sync.sql',
    '20261205000000_message_ordering.sql',
    '20261206000000_user_connectors.sql',
    '20261207000000_claim_idempotency.sql',
  ]) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
  }
  // The anonymous session this browser saved before sign-in became mandatory.
  await callRpc({
    p_action: 'sync',
    p_user_id: null,
    p_owner_token: OWNER,
    p_session: session('lost-response'),
    p_files: [],
    p_messages: [],
    p_prune: false,
  });
});

afterAll(async () => {
  await db.close();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('F9c — commit succeeds, HTTP response is lost, client retries', () => {
  it('returns a single recorded success and never writes twice', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');

    // 1) The claim commits, then the response is lost in transit.
    installPostgrest(true);
    const lost = await supabasePost(claimRequest());
    expect(lost.status).toBe(502);
    expect(await lost.json()).toEqual({ ok: false, error: 'supabase-unreachable' });

    // The write really happened: the session now belongs to the account.
    const committed = await sessionRow('lost-response');
    expect(committed.user_id).toBe(TEST_USER.id);

    // 2) The client retries with the same key.
    installPostgrest(false);
    const retry = await supabasePost(claimRequest());
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ ok: true, claimed: true, sessionId: 'lost-response' });

    // 3) Exactly one mutation: ownership unchanged and updated_at did not move.
    const after = await sessionRow('lost-response');
    expect(after.user_id).toBe(TEST_USER.id);
    expect(after.updated_at).toEqual(committed.updated_at);

    // 4) Exactly one stored key row.
    const keys = await db.query<{ n: number }>(
      'select count(*)::int as n from public.session_op_idempotency where idempotency_key = $1',
      [KEY]
    );
    expect(keys.rows[0].n).toBe(1);
  });

  it('a retry with a different key is not silently answered (the key is the contract)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
    await callRpc({
      p_action: 'sync',
      p_user_id: null,
      p_owner_token: OWNER,
      p_session: session('different-key'),
      p_files: [],
      p_messages: [],
      p_prune: false,
    });

    installPostgrest(false);
    const claimWith = async (key: string, ip: string) => {
      const req = new NextRequest('http://localhost/api/supabase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
          'x-forwarded-for': ip,
        },
        body: JSON.stringify({
          action: 'claim',
          session: { id: 'different-key' },
          ownerToken: OWNER,
          idempotencyKey: key,
        }),
      });
      return supabasePost(req);
    };

    // The first claim really succeeds (this is not the lost-response case).
    expect((await claimWith('f9c-first-key-00000001', '10.9.0.8')).status).toBe(200);

    // A retry that invents a *new* key cannot replay the outcome: the honest
    // answer is the real 403, not a fabricated success.
    const res = await claimWith('f9c-other-key-00000002', '10.9.0.9');
    const body = await res.json();

    // The claim already happened, so a *new* key cannot replay it: the route
    // reports the real 403 instead of inventing a success.
    expect(res.status).toBe(403);
    expect(body).toMatchObject({ ok: false, error: 'owner-mismatch' });
  });
});
