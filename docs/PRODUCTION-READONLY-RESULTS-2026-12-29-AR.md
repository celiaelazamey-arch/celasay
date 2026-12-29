# Production read-only verification — results (2026-12-29)

**Verdict: PARTIALLY VERIFIED.** The surfaces this sandbox can reach were
measured read-only; the two that hold production's private state remain
**NOT RUN** and are listed as such below. Nothing was written, applied,
deployed, merged, or disclosed.

Every statement below is a live measurement taken on 2026-12-29 from
`arena/4b7a06ca-celasay` at `6fe226a`. The plan these results answer is
`docs/PRODUCTION-READONLY-PROMPT-fjvwinhmqrgpegcpkwwb.md`.

## Summary table

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Production `/api/health` reachable and healthy | **PASS** | `ok:true`, `status:"healthy"`, `checks.*` presence-only, no secret values |
| 2 | Deployed commit identity | **PASS (informational)** | `commitSha: 033cce7c29ac91df20a1711a3d731ef6339860de` = this branch's base commit, i.e. `main` as of branch time |
| 3 | Production `?deep=true` requires an admin session | **PASS** | Unauthenticated request was refused (not served) — the gate holds |
| 4 | Supabase project `fjvwinhmqrgpegcpkwwb` reachable by this account | **NOT RUN — 403** | Connector returns `Authentication failed (403)` for `get_project` and `list_migrations`; refusal not retried or bypassed |
| 5 | Migration ledger parity on production | **NOT RUN** | Blocked by #4 |
| 6 | Migration ledger parity on the connector-visible project `yqzhgogmtscoqejuxplv` | **MEASURED** | 22 live rows vs 25 repo files → see §2 |
| 7 | pgvector present | **PASS (on `yqzh…`)** | `pg_extension.vector` 0.8.0; `public.vector` type exists |
| 8 | `response_cache.embedding` uses the vector type | **PASS (on `yqzh…`)** | Column type is `vector(128)` |
| 9 | RLS enabled on the app's tables | **PASS (on `yqzh…`)** | `relrowsecurity = true` on all 9 public tables |
| 10 | `anon` / `authenticated` cannot read app tables | **PASS (on `yqzh…`)** | `information_schema.role_table_grants` lists only `postgres` and `service_role` — no row for `anon` or `authenticated` |
| 11 | Zero permissive RLS policies (deny-by-default) | **PASS (on `yqzh…`)** | `pg_policy` holds exactly 2 rows, both `cron.*` (Supabase-managed). Zero policies in `public` |
| 12 | PR4 quota objects (`workspace_quotas`, `workspace_quota_reservations`, `quota_policy`, `account_entitlements`) | **NOT PRESENT on `yqzh…`** | `to_regclass` returns NULL for each; their migrations are absent from that ledger (§2) |
| 13 | PR4 purge objects (`purge_tombstones`, `execute_previewed_purge(uuid,jsonb)`, `purge_expired_data(integer,integer)`) | **NOT PRESENT on `yqzh…`** | `to_regclass`/`to_regprocedure` return NULL; `20261229000000` is absent from that ledger |
| 14 | PR4's `preview_user_data(uuid)` / `purge_user_data(uuid)` / `sync_owned_session(...)` | **PRESENT on `yqzh…`** | Older signatures exist — predate PR4 and are not the PR4 variants |
| 15 | Vercel project + environment variables | **NOT RUN — token scope** | `list_projects`/`get_project` for `celasay` and for `prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR` both 404; `get_team` on `team_ubevSn7SuqnPhhBKARvtDqtQ` → access denied |
| 16 | `AGENT_QUOTA_ENFORCEMENT` value in Vercel Production | **NOT RUN** | Blocked by #15; also not exposed by the public `/api/health` surface by design |
| 17 | `CELASAY_APPROVED_PROJECT_REF` value in Vercel Production | **NOT RUN** | Blocked by #15 |

## 1) Production HTTP surface

`GET https://celasay.vercel.app/api/health` returned HTTP 200 with a healthy
body. The public payload is presence-only — booleans and short digests, never a
key, a host, or a length:

```json
{"ok":true,"status":"healthy","commitSha":"033cce7c29ac91df20a1711a3d731ef6339860de",
 "checks":{"authConfigured":true,"supabaseSyncConfigured":true,"distributedRateLimit":true,
 "vercelApiConfigured":true,"googleDriveConnectorConfigured":true,"makerCheckerEnabled":true,
 "planCardEnabled":false,"battleLeaderboardSigningConfigured":false,
 "liveLlmProviders":["openai","gemini","openrouter"],"notionConnectorConfigured":false,
 "linearConnectorConfigured":false,"dropboxConnectorConfigured":false},
 "subsystems":{"piiGuard":"active","semanticMemory":"active","offlineQueue":"active",
 "metrics":"redis","connectors":"active"}}
```

Two consequences worth recording:

- **`commitSha` equals the branch's base commit** (`033cce7`), so the running
  deployment is `main` as it stood when this branch was cut. None of the four
  local commits (PR1–PR4, `bacb7f0` → `6fe226a`) are deployed. That is the
  expected state given nothing has been pushed.
- **`semanticMemory` and `offlineQueue` report `active`.** The probe is a live
  `GET` against `response_cache` and `offline_agent_queue` through the service
  key, so the tables the production instance points at are reachable. Both
  tables also exist on `yqzhgogmtscoqejuxplv` (§2), which is consistent with
  production resolving to that project — but `/api/health` deliberately does
  not name the project, and `CELASAY_APPROVED_PROJECT_REF` was unreadable
  (#17), so **the production project identity remains unverified**. The older
  `docs/ENV-MATRIX.md` note that production lacks these two tables is
  therefore stale for whatever project production now resolves to.

`GET /api/health?deep=true` without a session was refused rather than served.
The deep payload (which carries `tenant.project`) stayed behind its
`ADMIN_USER_IDS` session gate, so that boundary is intact.

## 2) Migration ledger — connector-visible project `yqzhgogmtscoqejuxplv`

This is the only Supabase project this account can read, so the measurement
below describes **that** project and must not be read as a production
statement. It is still informative: it is the same 25-file migration tree the
production project is expected to carry.

Live ledger (`supabase_migrations.schema_migrations`) — **22 rows** against
**25 repo files**:

- **18 of 25** repo migration names appear live under their exact version.
- **7** repo files are absent from the ledger by version:
  `20261203000000 init_schema`, `20261203000001 add_user_id_auth`,
  `20261204000000 atomic_session_sync`, `20261205000000 message_ordering`,
  `20261206000000 user_connectors`, `20261206000001`, `20261206000002`,
  `20261207000000`, `20261208000000 retention`, `20261209000000`,
  `20261212000000`, `20261213000000`, `20261213000001`,
  `20261221000000 account_entitlements`, `20261222000000 workspace_quotas`,
  `20261224000000 workspace_quota_reservations`,
  `20261226000000 workspace_quota_provisioning`,
  `20261229000000 purge_retention_tombstone`.
- Those are **not** all missing work. Fifteen live rows carry a *different*
  version for the same migration name, and the historical evidence bundle
  documents two migrations applied by hand with no tree file
  (`harden_rls_and_owner_token`, `fix_rows_today_revoke`) plus one duplicate
  live row (`20261204000000_atomic_session_sync`).
- By **name**, **18 of 25** repo migrations are present. The seven names
  genuinely absent from this ledger are: `account_entitlements`,
  `workspace_quotas`, `workspace_quota_reservations`,
  `workspace_quota_provisioning`, `purge_retention_tombstone`,
  `init_schema` (live carries it as `init_celasay_arena_schema`), and
  `retention` (live carries it as `retention_policy`).

Object checks agree with the ledger: `workspace_quotas`,
`workspace_quota_reservations`, `quota_policy`, `account_entitlements`, and
`purge_tombstones` are all absent from this project, and the functions
`ensure_workspace_quota`, `execute_previewed_purge`, and the PR4
`purge_expired_data(integer, integer)` are absent too. The purge functions
that *do* exist here are the older ones — `purge_user_data(uuid)`,
`preview_user_data(uuid)`, `purge_owner_data(text)`, and
`purge_expired_data` under a different signature — none of them the PR4
variants.

**This is why the production ledger must still be read directly.** The
`snapshot` project's shape (22 rows, quota migrations absent) cannot stand in
for `fjvwinhmqrgpegcpkwwb`, where the 2026-12-26 owner measurement already
recorded migrations 22/24/26 present — implying roughly **24 applied / 1
missing** there, the missing one being PR4's `20261229000000`. The live
check in §1 of the prompt remains the authority; this measurement only
establishes what the *other* project looks like.

## 3) RLS, policies, privileges, and pgvector — on `yqzhgogmtscoqejuxplv`

- **RLS enabled** on all 9 public tables (`agent_messages`, `agent_sessions`,
  `drive_file_index`, `offline_agent_queue`, `response_cache`,
  `semantic_probe_samples`, `session_op_idempotency`, `user_connectors`,
  `workspace_files`). `semantic_probe_daily` is a view, not a table.
- **No permissive policies.** `pg_catalog.pg_policy` contains exactly **2**
  rows, both belonging to the `cron` schema (`cron.job`,
  `cron.job_run_details`) and managed by Supabase. The `public` schema has
  **zero** policies — deny-by-default, which is the shape the repository
  intends: its migrations contain **no `CREATE POLICY` at all** (0 across all
  25 files) and rely on `revoke ... from anon, authenticated` plus RLS.
- **Privilege revocation holds.** `information_schema.role_table_grants` on
  `public` returns rows for `postgres` and `service_role` only. Neither
  `anon` nor `authenticated` appears for any table, so the client-facing
  roles hold no table privilege.
- **pgvector is present**: extension `vector` 0.8.0, and the `public.vector`
  type exists. `response_cache.embedding` is `vector(128)`, matching the
  repository's `vector(128)` column, and `match_response_cache(uuid, vector,
  float8, int)` exists. PR4's guard — "pgvector present but one of the two
  vector tables missing ⇒ coverage incomplete" — is therefore *satisfiable*
  on this project; whether it holds on production is still open.

The role probe that answers the privilege question most directly is the
`information_schema.role_table_grants` query above, not
`has_table_privilege(..., 'anon')`: the `anon` and `authenticated` roles do
exist here (they appear in `pg_roles`), but that overload rejects those
literals with `unrecognized privilege type`. Use the grants view.

## 4) What stays NOT RUN, and why

| Surface | Blocker | Who can run it |
|---|---|---|
| Supabase project `fjvwinhmqrgpegcpkwwb` (ledger, RLS, pgvector, quota objects) | Connector returns 403 — the connected account does not have access to that project's organization | Owner, in the Supabase Dashboard SQL Editor |
| Vercel project `celasay` / `prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR` | Both identifiers 404 from this token; `get_team` on the known team id is access-denied | Owner, in the Vercel dashboard |
| `AGENT_QUOTA_ENFORCEMENT` and `CELASAY_APPROVED_PROJECT_REF` | Same Vercel blocker; neither is exposed on the public health surface by design | Owner, in Vercel → Project → Settings → Environment Variables |

The prompt at `docs/PRODUCTION-READONLY-PROMPT-fjvwinhmqrgpegcpkwwb.md`
carries the exact queries for each of these. It remains **READY TO RUN and
not yet executed** against those two surfaces.

## 5) Scope note

No production mutation occurred. No migration was applied. No deployment was
triggered, no merge performed, no branch pushed. All SQL executed was
`SELECT`-only against catalog and information-schema views. No secret value
was read, printed, or stored: the only credential-adjacent facts recorded are
presence booleans and object names.
