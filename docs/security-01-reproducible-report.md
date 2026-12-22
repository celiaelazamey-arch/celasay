# Security-01 — reproducible verification report (HOLD)

## Scope and decision

This report covers the code in PR #16, not a deployed system. The test evidence
below was obtained on a fresh local PostgreSQL 17.12 cluster. It is **not** a
live Supabase, PostgREST, Supabase Auth, production-policy, or penetration-test
result. Keep the PR in Draft. Safe retry after an ambiguous 502 is implemented
only at the RPC layer and is **not proven end to end**; the production security
gates remain open.

The baseline before this report is commit `9630a51`; use the PR's current head
for the expanded checks described here. This report makes no claim that a
specific production database matches the local fixture.

## Reproduce safely

Prerequisites: Linux, a non-root account, Node.js and npm, and PostgreSQL
binaries including `initdb`, `pg_ctl`, and `postgres`. The recorded run used
Node `v22.22.3`, npm `10.9.8`, PostgreSQL `17.12`, `pg` `8.23.1`, and
PGlite `0.6.1`. Other platforms/versions are not covered by that run.
Run in a disposable checkout of the PR head; `npm ci` replaces that checkout's
`node_modules`. Do not use a production database, credentials, or `.env` file.

```sh
npm ci
node --version && npm --version
"$POSTGRES_BIN/postgres" --version
POSTGRES_BIN="$POSTGRES_BIN" npm run test:postgres
npx vitest run tests/supabaseIsolation.test.ts tests/supabaseAtomic.test.ts
npm test
npm run lint
npm run typecheck
npm run build
```

Set `POSTGRES_BIN` to the absolute directory containing the three PostgreSQL
binaries before running the commands. Alternatively, for a disposable Linux
x64-only installation of the exact binary version used in this report:

```sh
PG_TOOLS="$(mktemp -d)"
npm install --prefix "$PG_TOOLS" --no-audit --no-fund embedded-postgres@17.12.0-beta.19
export POSTGRES_BIN="$PG_TOOLS/node_modules/@embedded-postgres/linux-x64/native/bin"
```

This downloads third-party test binaries; review them per your policies. No
paid services are involved. The integration script creates a temporary cluster
and deletes it on normal completion, never accepts a database URL, uses a Unix
socket with TCP disabled, local trust auth, synthetic identities and data, and
sets an 8-second statement timeout. It may leave a temporary directory if the
process is killed abruptly. Running it by hand is opt-in; CI also runs it, in the
`postgres-isolation` job.

## Evidence map

| Assertion | How to reproduce / expected result | Limit |
|---|---|---|
| Creation race | `npm run test:postgres`: `uncommitted session creation race` passes | A inserts inside an open transaction; B's separate backend waits on a lock, then receives `forbidden` after A commits. |
| Claim vs stale write | `claim/write TOCTOU race` passes | A claims inside an open transaction; B's old-token sync waits, then receives `forbidden` after commit. |
| Cross-session messages | `cross-session message collision` and its concurrent variant pass | Duplicate global message ID rolls back parent and file changes; the concurrent case observes B waiting for A before rejection. |
| Cross-user / absent session | `cross-user write, scoped read, and missing claim` passes | Scoped read here is a direct parameterized SQL query, not a live HTTP authorization test. |
| Fail-closed gateway | `tests/supabaseIsolation.test.ts` | HTTP and auth responses are mocked. Failed bearer verification causes 401 without RPC; failed RPC yields 502 with no legacy fallback. A network error cannot prove no commit. |
| SQL exceptions | PostgreSQL message collision test | Server-side SQL exception rolls back the entire RPC transaction. |
| RLS and permissions | PostgreSQL `fresh-schema RLS...` check passes | Only the newly created local schema and fixture roles are checked; existing deployments may have additional grants, policies, or triggers. |
| Replay gap | `npx vitest run tests/claimRetryThroughRoute.test.ts` — commit, lost response, retry with the same key | Route + RPC are real; **the network hop is simulated**. Without a key the legacy gap remains (see next row). |
| Legacy replay gap (no key) | PostgreSQL output still says `GAP: repeating a committed claim returns forbidden` for calls without a key | The integration script calls the RPC without a key, so it models two DB calls, **not** an actual lost HTTP response. An actor-scoped key now exists at the RPC layer only (next row). |
| RPC idempotency | `npx vitest run tests/claimIdempotency.test.ts` — 11 checks on PGlite | Covers replay returning the stored result once, actor isolation, payload-fingerprint mismatch raising an error, concurrent duplicate, key length bound, RLS/grants, and the exact PostgREST body the route sends (`p_idempotency_key` named arguments). PGlite is **not** a live Supabase/PostgREST path. |

The integration script opens separate Node `pg.Client` connections and checks
different PostgreSQL backend PIDs. It asserts `read committed` for both test
connections. One client holds an explicit transaction open; a third connection
queries `pg_stat_activity.wait_event_type` until it observes `Lock` on the
other backend, then the first transaction commits and the test checks the
second result and persisted rows. This tests specific interleavings, not every
possible schedule or isolation level.

## Roles and sensitive-function checks

The clean local fixture creates `anon`, `authenticated`, and a `service_role`
with `BYPASSRLS`. It explicitly grants the local service role access to tables
and sequences; this simulates, but does not inspect, Supabase's deployed role.
The script checks each of `agent_sessions`, `agent_messages`, and
`workspace_files` individually: RLS is enabled; no policies exist in the fresh
fixture; `anon` and `authenticated` lack SELECT/INSERT/UPDATE/DELETE; and
SELECT attempts are rejected. It checks separately that both roles cannot
execute `sync_owned_session`, while the service role can execute it and
successfully exercises the RPC. Function metadata assertions check
`SECURITY INVOKER` (`prosecdef=false`), fixed `search_path=pg_catalog, public`,
and no PUBLIC EXECUTE privilege. This is not a proof of production grants,
function ownership, role memberships, or configured Supabase access paths.

## Ambiguous 502 and retry gate

A request may commit successfully and then lose the HTTP response, causing the
client to observe 502 or a timeout. Neither response proves rollback.

**What exists now (migration `20261207000000_claim_idempotency.sql`):** the
`claim` branch of `sync_owned_session` accepts an optional actor-scoped
`p_idempotency_key`. The key is unique per `(user_id, idempotency_key)`; the
first call stores the result together with a payload fingerprint (the session
id) inside the same transaction, duplicate concurrent calls wait on the row lock
and then read the stored result, a replayed key returns the stored JSON
verbatim, and the same key with a different payload raises an error. Omitting
the key keeps the previous behavior unchanged. The table has RLS enabled, no
policies, and no privileges for `anon`/`authenticated`.

**F9b (HTTP contract):** `POST /api/supabase` now accepts `idempotencyKey` on
`action: 'claim'` only — validated as `^[A-Za-z0-9_-]{8,128}$` (400 before any
upstream call), forwarded as `p_idempotency_key`, never sent on `sync`. The
client (`src/lib/cloudSync.ts`) generates one `crypto.randomUUID()` per claim
attempt and reuses it only when that attempt is retried; the browser no longer
silently reports "claimed" when the follow-up sync fails (`claimedButNotSaved`).

**F9c (retry through the real route):** `tests/claimRetryThroughRoute.test.ts`
executes the unchanged route against an adapter that calls the real
`sync_owned_session` on real PostgreSQL (PGlite) with the full migration chain.
The adapter can commit and *then* throw, modelling a response lost after a
successful write. The test then retries the same request (same key) and checks:
`updated_at` did not advance, ownership is unchanged, exactly one key row
exists, and the retry returns the recorded success. A mutation check (removing
the key forwarding) makes that retry return 403 instead of 200, so the test
does fail when the behaviour regresses.

`npm run proof:retry` runs exactly that test and writes
`docs/evidence/retry-proof.json` (exit code, pass/fail counts, the test file's
SHA-256, and an explicit `scope`: real route + real SQL + real rows,
simulated network hop, and the deployment facts not proven). CI runs the tool
and then `git diff --exit-code` on the artefact, so a stale "ok" cannot survive.

**What is still missing:** the network hop in F9c is simulated — no live
Supabase/PostgREST, no TLS, no proxy in between, so a real deployment is still
unproven. The `sync` path is unchanged. There is no retention/expiry policy, no
coverage of ownership changes after a key is stored, and failures are not
replayed deliberately. The behavior is verified on PGlite plus route/client
tests, not on a live Supabase/PostgREST deployment.

Before changing PR status, wire the key through the HTTP contract and test a
real commit followed by a deliberately dropped HTTP response and retry with the
same key, verifying that the result is stable and the mutation is not repeated.
That end-to-end check is a requirement and has **not** been done.

## Remaining gates

- Isolated live Supabase + PostgREST + Auth tests with two users and their real
  verified identities, without using production credentials or production data.
- Inspect actual RLS policies, grants, role membership, RPC ownership/settings,
  and triggers in the intended environment; review any extra existing policies.
- Repeat the F9c scenario against a live deployment (real network, TLS, proxy);
  review fail-closed cases and key retention/expiry.
- Security review / penetration testing and evidence review; no migration on
  production, no merge, and no modification to `main` until explicitly approved.
