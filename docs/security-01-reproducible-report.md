# Security-01 — reproducible verification report (HOLD)

## Scope and decision

This report covers the code in PR #16, not a deployed system. The test evidence
below was obtained on a fresh local PostgreSQL 17.12 cluster. It is **not** a
live Supabase, PostgREST, Supabase Auth, production-policy, or penetration-test
result. Keep the PR in Draft. Safe retry after an ambiguous 502 is **not
implemented or proven**, and the production security gates remain open.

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
process is killed abruptly. Its manual execution is opt-in, not a CI gate.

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
| Replay gap | PostgreSQL output says `GAP: repeating a committed claim returns forbidden` | Models two DB calls, **not** an actual lost HTTP response. No idempotency key is implemented. |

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
client to observe 502 or a timeout. Neither response proves rollback. Current
RPC and HTTP contracts have **no idempotency key** or durable result lookup.
The local replay-gap check shows that reissuing a successful claim returns
`forbidden`; the `sync` path also updates timestamps and can overwrite newer
state on a stale retry. Do not infer that retries are safe from the fact that
some writes use upsert.

Before changing PR status, design and implement an actor-scoped idempotency
key with a payload fingerprint and a durable result committed atomically with
the mutation, including defined handling of concurrent duplicate requests,
key reuse with a different payload, authorization/ownership changes, retention,
and replay of failures. Test a real commit followed by deliberately dropped
HTTP response and retry using the same key; verify the result is stable and no
mutation is repeated. This is a requirement, not a feature present in this PR.

## Remaining gates

- Isolated live Supabase + PostgREST + Auth tests with two users and their real
  verified identities, without using production credentials or production data.
- Inspect actual RLS policies, grants, role membership, RPC ownership/settings,
  and triggers in the intended environment; review any extra existing policies.
- Add and verify the idempotency behavior above and review fail-closed cases.
- Security review / penetration testing and evidence review; no migration on
  production, no merge, and no modification to `main` until explicitly approved.
