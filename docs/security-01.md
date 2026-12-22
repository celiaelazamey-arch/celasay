# Security-01: session isolation

The Supabase service-role gateway used to check ownership separately from the
upsert. A failed check could fall through, and a competing request could change
ownership between the check and write. Message IDs were globally unique and an
upsert could also move another session's message.

The sync and claim RPC in `20261204000000_atomic_session_sync.sql` enforces
ownership and performs all writes within one PostgreSQL transaction. A guarded
`ON CONFLICT` locks/rechecks the session row. A cross-session message ID aborts
the transaction. The function is executable only by `service_role`. Invalid
Bearer authentication never falls back to an anonymous identity. Unavailable
RPCs fail closed; there is no legacy write fallback. A transport timeout can
occur after a database commit, so a 502 is not proof that no write occurred;
authorization failure and SQL exceptions are the no-write cases tested here.

Apply the migration before deploying the new gateway. Until the new gateway is
deployed, the old gateway remains vulnerable; disable its public access or
perform a controlled rollout. Without the migration, new sync/claim requests
fail closed. This change does not apply migrations or change production.

Evidence: `tests/supabaseIsolation.test.ts` exercises gateway failure paths and
identity scoping with mocked HTTP; `tests/supabaseAtomic.test.ts` executes actual
migrations and isolation assertions on local PGlite PostgreSQL. Concurrent
promise tests exercise competing operations but PGlite serializes its connection;
they do not prove behavior under genuinely concurrent PostgreSQL transactions.
`tests/postgres-isolation.mjs` additionally starts a disposable, Unix-socket-only
local PostgreSQL cluster and opens independent backend connections. On PostgreSQL
17.12 it observed actual lock waits in creation, claim-versus-write, and
message-ID collision races, then verified rejection and transaction rollback.
It also checked signed-in ownership, scoped reads, missing claims, fresh-schema
RLS flags, and anonymous/authenticated table and RPC permissions. The local
service role is explicitly granted table access and BYPASSRLS to model the
Supabase gateway. Gateway HTTP tests remain mocked.

To reproduce, install PostgreSQL locally (including `initdb`, `pg_ctl` and
`postgres`) and Node dependencies, then run as a non-root user:

```sh
POSTGRES_BIN=/path/to/postgresql/bin npm run test:postgres
```

The test creates and deletes a temporary cluster, disables TCP listening and
never accepts a database URL. It is opt-in locally; CI runs it in the
`postgres-isolation` job, which fails when the runner has no `pg_ctl`.
It does not validate an existing deployment's policies, grants, triggers,
PostgREST, auth configuration, or live Supabase behavior. The initial migration
only removes specifically named old policies; additional policies in an existing
database require independent inspection. A live isolated Supabase integration
and security review remain necessary before considering isolation proven in
production.
Anonymous access remains a bearer-token model: anyone who obtains an owner
token can access its anonymous sessions. Transport, storage, XSS and account
security remain essential. This change does not implement durable distributed
rate limiting, agent authorization, full memory restore, or a penetration test.

For the reproducible evidence map, exact role checks, and retry gap, see
[`security-01-reproducible-report.md`](./security-01-reproducible-report.md).
