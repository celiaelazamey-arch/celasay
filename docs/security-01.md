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
RPCs fail closed; there is no legacy write fallback.

Apply the migration before deploying the new gateway. Until the new gateway is
deployed, the old gateway remains vulnerable; disable its public access or
perform a controlled rollout. Without the migration, new sync/claim requests
fail closed. This change does not apply migrations or change production.

Evidence: `tests/supabaseIsolation.test.ts` exercises gateway failure paths and
identity scoping with mocked HTTP; `tests/supabaseAtomic.test.ts` executes actual
migrations and isolation assertions on local PGlite PostgreSQL. Concurrent
promise tests exercise competing operations but PGlite serializes its connection;
they do not prove behavior under genuinely concurrent PostgreSQL transactions.
Run independent-connection concurrency and live Supabase integration tests in
an isolated environment before considering isolation proven in production.
Anonymous access remains a bearer-token model: anyone who obtains an owner
token can access its anonymous sessions. Transport, storage, XSS and account
security remain essential. This change does not implement durable distributed
rate limiting, agent authorization, full memory restore, or a penetration test.
