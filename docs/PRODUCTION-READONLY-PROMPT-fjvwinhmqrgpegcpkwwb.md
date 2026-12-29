# Production read-only verification — `fjvwinhmqrgpegcpkwwb` + Vercel

**Status: READY TO RUN. Not yet executed.**

This document is a prompt to hand to whoever has production access (the owner,
in the Supabase Dashboard SQL Editor and the Vercel dashboard). It is written to
be pasted and executed as-is.

It exists because this sandbox **cannot** reach either surface:

- the Supabase connector available here sees only `yqzhgogmtscoqejuxplv`; the
  production project `fjvwinhmqrgpegcpkwwb` returns **HTTP 403** (access
  refused), and that refusal was not retried or bypassed;
- outbound network from this sandbox is restricted to a host allowlist that
  does not include `celasay.vercel.app`, so a live `GET /api/health` fails at
  TLS.

Everything below is **read-only**. Nothing here writes to production, applies a
migration, deploys, merges, or discloses a secret.

**The repository already contains these vetted read-only checks**, and their
queries are the ones reproduced below (12 of the 13 are copied verbatim from
them):

- `supabase/checks/PROD-READONLY-AUDIT.sql` — tables, RLS, policies,
  function privileges, migration ledger, installed extensions.
- `supabase/checks/PROD-QUOTA-VERIFY-2026-12-26.sql` — the quota objects,
  their RLS and privileges, the policy row, and the unseeded-account count.

Running the repository files directly is the lower-risk option, because they
carry the same read-only reasoning in their headers. Use them where they
cover the check; use the queries below for the rest (the PR4-specific
migration, and the `pgvector` type probe).

---

## 0) The five prohibitions

Do not, for any step below:

1. **Write to production.** No `insert`, `update`, `delete`, `alter`, `create`,
   `drop`, `truncate`, `grant`, `revoke`, `create extension`, `db push`, or
   `supabase db push`. Every statement in this document is `select` only.
2. **Apply a migration.** Do not paste any file from `supabase/migrations/`.
   Do not run `supabase migration up`, `db push`, or the Supabase CLI against
   this project.
3. **Deploy, or merge.** No Vercel deploy, no deploy hook, no PR merge, no
   push to `main`. This is a measurement pass, not a release pass.
4. **Disclose a secret.** Do not paste a key, a JWT, a service-role value, a
   `VERCEL_TOKEN`, a database password, or a decoded connection string into
   any output, ticket, or chat. Report **presence and state** only. Every
   query below is written to return names, booleans, counts, and version
   strings — never a value.
5. **Use a write-capable probe.** No `psql` session that opens a transaction
   with write intent, no `service_role` key pasted into a shell, no
   `execute_sql` helper that might issue DDL. If a tool is not obviously
   `select`-only, do not use it.

If a step cannot be done read-only, record it as **NOT RUN** and move on. A
skipped measurement is an honest answer; a mutation is not.

**Before pasting anything:** confirm the project shown in the SQL Editor title
bar is `fjvwinhmqrgpegcpkwwb`. Running these queries against
`yqzhgogmtscoqejuxplv` (the snapshot/default project) produces results that
look correct while answering a different question — that project does not
carry the quota tables at all.

---

## 1) Migration-ledger parity (repository ↔ production)

**Why it matters.** The repository now carries **25** migration files. Two
older measurements exist, and they disagree in age, not in kind:

- **2026-12-22** — the evidence bundle recorded **22 applied / 0 pending** on
  `fjvwinhmqrgpegcpkwwb`.
- **2026-12-26** — the owner's SQL Editor output recorded **3** rows matching
  `2026122%` (`20261222`, `20261224`, `20261226`), i.e. migrations 22, 24 and
  25 were present by then, bringing the ledger to **24 applied**.

Against a 25-file repository, that points at **one** file not on the
production ledger: `20261229000000_purge_retention_tombstone.sql` from PR4.
Both older numbers are **stale inputs**, not answers to fill in — this step
measures the ledger as it is now.

Run each query separately.

### 1a) The full production ledger

```sql
select version, name
from supabase_migrations.schema_migrations
order by version;
```

**Expected shape:** one row per applied migration, `version` matching the file
name prefix, `name` matching the file name suffix.

If this returns `relation "supabase_migrations.schema_migrations" does not
exist`, the project was never CLI-managed — that is itself an answer (schema
is managed by another path, and the ledger is not the source of truth here).

### 1b) The three migrations added since the snapshot

```sql
select version, name
from supabase_migrations.schema_migrations
where version in ('20261222000000', '20261224000000', '20261226000000')
order by version;
```

**Expected:** three rows — `20261222000000 workspace_quotas`,
`20261224000000 workspace_quota_reservations`,
`20261226000000 workspace_quota_provisioning`.

### 1c) The PR4 tombstone migration — the specific new fact

```sql
select version, name
from supabase_migrations.schema_migrations
where version = '20261229000000';
```

**Expected:** **zero rows** is the correct and expected answer. PR4
(`25adce4`) added `20261229000000_purge_retention_tombstone.sql` to the
repository only; it was never applied anywhere. A row here would mean
something applied it outside this session — investigate before anything else.

### 1d) Ledger parity, stated as a comparison

Report exactly these three numbers, computed by comparing the 1a output against
the repository's file list:

| Quantity | Value |
|---|---|
| Repository migration files (`ls supabase/migrations/*.sql \| wc -l`) | **25** |
| Applied on production (rows in 1a) | _fill in_ |
| Repository files **not** on the production ledger | _fill in_ |

Then list the names of the missing ones by `version`. The expected shape of
the answer is **24 applied / 1 not applied** — the one being
`20261229000000_purge_retention_tombstone` — **unless 1a shows otherwise**, in
which case report what it actually shows and do not force it into that shape.
The 2026-12-26 measurement put migrations 22, 24 and 25 on the ledger, so the
gap should be exactly PR4's file and nothing else.

> **Important caveat to carry into the report:** a row in
> `supabase_migrations.schema_migrations` proves the *file* was recorded as
> applied. It does **not** prove the objects are in the state the file
> intended. Step 2 measures the objects themselves, and steps 2/3 are the
> real check. Also note that applying a file by hand in the SQL Editor does
> **not** write that ledger row, so a hand-applied migration shows up as
> *missing from the ledger while its objects exist*. Report the two facts
> separately; do not reconcile them by assuming.

---

## 2) RLS enablement

### 2a) Every table in `public`: RLS on, and no direct anon access

```sql
select c.relname                                     as tbl,
       c.relrowsecurity                              as rls,
       pg_catalog.has_table_privilege('anon', c.oid, 'select') as anon_select,
       pg_catalog.has_table_privilege('anon', c.oid, 'insert') as anon_insert,
       pg_catalog.has_table_privilege('anon', c.oid, 'update') as anon_update,
       pg_catalog.has_table_privilege('anon', c.oid, 'delete') as anon_delete
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;
```

**Expected (safe):** `rls = true` for every row, and `anon_select`,
`anon_insert`, `anon_update`, `anon_delete` all `false`.

**Any `rls = false`** is a finding — report the table name. **Any `anon_* =
true`** is a more severe finding — report the table and the privilege.

### 2b) The quota tables specifically

```sql
select c.relname as tbl,
       c.relrowsecurity as rls,
       (select count(*) from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('workspace_quotas', 'workspace_quota_reservations', 'quota_policy')
order by c.relname;
```

**Expected:** `rls = true` and `policies = 0` (deny-by-default, no permissive
policies). A non-zero `policies` count on these tables is a finding: read the
policy names in 2c before judging them.

### 2c) The actual policies, if any exist

```sql
select schemaname, tablename, policyname, roles, cmd, qual is not null as has_using
from pg_catalog.pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

**Expected:** zero rows, or only policies whose `roles` do not include `anon`
or `public`. A `permissive` policy granting `anon` any command is a finding.

### 2d) Object existence for the quota feature

```sql
select pg_catalog.to_regclass('public.workspace_quotas')             as workspace_quotas,
       pg_catalog.to_regclass('public.workspace_quota_reservations') as reservations,
       pg_catalog.to_regclass('public.quota_policy')                 as quota_policy,
       pg_catalog.to_regprocedure('public.ensure_workspace_quota(uuid)') as ensure_fn;
```

**Expected:** all four non-null. The last recorded measurement (2026-12-26)
confirmed the first three plus `ensure_workspace_quota(uuid)` with a single
overload, `SECURITY INVOKER`, service-role-only `EXECUTE`.

### 2e) Function execution privileges

```sql
select p.proname                                                                as fn,
       pg_catalog.has_function_privilege('anon', p.oid, 'execute')          as anon_exec,
       pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prokind = 'f'
order by p.proname;
```

**Expected:** `anon_exec = false` and `auth_exec = false` for every function
that carries logic. The 2026-12-07 measurement found exactly this problem
once — `default privileges` on `public` granted `EXECUTE` to `anon` and
`authenticated` on newly created functions — so treat a `true` here as a live
finding, not a historical curiosity.

### 2f) The quota policy state (read-only, counts only)

```sql
select count(*)          as policy_rows,
       min(default_limit) as default_limit
from public.quota_policy;
```

**Expected:** `policy_rows = 0` and `default_limit = null` (the seeding row was
never inserted) **or** `policy_rows = 1` with `default_limit = 50` (the
owner's 2026-12-26 decision). Both are legitimate; report which one is true.
This decides whether quota enforcement can be switched on — see §4.

### 2g) Accounts without a quota row (count only, inserts nothing)

```sql
select count(*) as users_without_quota_row
from auth.users u
where not exists (select 1 from public.workspace_quotas q where q.user_id = u.id);
```

**Expected:** `0` once seeding has run. A non-zero number is the count of
accounts that would receive `503 quota-unavailable` the moment enforcement is
enabled.

---

## 3) `pgvector` presence

### 3a) Installed extensions

```sql
select extname, extversion
from pg_catalog.pg_extension
order by extname;
```

**Expected:** a row `extname = 'vector'` (that is `pgvector`).

**Absent?** Do **not** enable it here — that is a mutation and a separate
decision. Report it and stop; step 3b explains why it matters.

### 3b) The `vector` type, independent of the extension row

```sql
select exists (select 1 from pg_catalog.pg_type where typname = 'vector') as vector_type_exists;
```

**Expected:** `true`.

### 3c) The vector-backed tables

```sql
select pg_catalog.to_regclass('public.response_cache')      as response_cache,
       pg_catalog.to_regclass('public.offline_agent_queue') as offline_agent_queue;
```

**Expected:** both non-null — they are created only when the `vector` type
exists.

### 3d) Why this is not a formality (the PR4 dependency)

PR4's tombstone migration computes coverage with a `v_vector` flag: the
pgvector-backed tables may be absent **only** when pgvector itself is absent.
If pgvector is present but one of those two tables is missing, the migration
treats coverage as **incomplete** and the purge contract fails closed.

So the two facts to report are separate and both matter:

- pgvector present **and** both tables present ⇒ full coverage possible.
- pgvector absent ⇒ the two tables are legitimately absent, and PR4's contract
  still holds. This is a *state to know*, not an error to fix here.
- pgvector present **but** a table absent ⇒ a genuine coverage gap, and the
  finding to report.

---

## 4) `CELASAY_APPROVED_PROJECT_REF` and `AGENT_QUOTA_ENFORCEMENT` (Vercel)

These two are **environment variables**, not database state. They are read in
`src/lib/tenantPolicy.ts` and `src/lib/agentQuota.ts`. Neither is exposed by
`/api/health` — the health route publishes presence booleans for a fixed list
of capabilities, and quota enforcement is deliberately **not** on that list.
So they must be read from the Vercel dashboard.

**Where:** Vercel → project **celasay** → Settings → Environment Variables →
filter to the **Production** scope.

For each variable below, record **one of**: `absent`, or `present with value
1` / `present with value <other>`. **Do not copy any other variable's value
into the report** — only these two are in scope, and even for them, report the
enforcement flag's value only because `1` is its documented meaning.

### 4a) `CELASAY_APPROVED_PROJECT_REF`

Expected value: **`fjvwinhmqrgpegcpkwwb`** (20 lowercase alphanumeric
characters).

Report one of:

- `absent` ⇒ `projectStatus()` returns `unapproved`, and
  `blockProjectTraffic()` returns `true` in production — every auth route and
  the queue drain are closed. Production traffic is being refused.
- `present but ≠ fjvwinhmqrgpegcpkwwb` ⇒ `projectStatus()` returns `mismatch`
  ⇒ traffic blocked, and this is a **wrong-project** finding: report the
  observed value, because it identifies which project production is pointed at.
- `present = fjvwinhmqrgpegcpkwwb` ⇒ `projectStatus()` returns `approved`,
  provided `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_URL` both point at
  `https://fjvwinhmqrgpegcpkwwb.supabase.co`. Note the pin alone is not
  sufficient: the function compares all three, so also confirm the URLs in
  4c.

### 4b) `AGENT_QUOTA_ENFORCEMENT`

Expected: **absent, or any value other than `1`** — that is the documented
default, deliberately off, because production lacked the quota migrations when
the flag was designed.

Report `absent` / `present = 1` / `present = <other>`.

**If it is `1`,** cross-check against step 2 before treating it as healthy:

- `quota_policy` has **0 rows** (§2f) ⇒ enforcement is on with no ceiling
  row ⇒ every agent call fails closed with `503 quota-unavailable`. That is a
  **service outage finding**, not a healthy state.
- `users_without_quota_row > 0` (§2g) ⇒ that many accounts get `503` on their
  next agent call.

Note that PR1/PR2 (`bacb7f0`) made cumulative quota enforcement fail closed on
the queue-drain path, and `AGENT_QUOTA_ENFORCEMENT` is the same switch for the
`/api/agent` path.

### 4c) The two Supabase URLs (names and project reference only)

Confirm the **project reference** each URL points at — report the reference,
not the full URL with any embedded credential:

- `NEXT_PUBLIC_SUPABASE_URL` → expected project reference `fjvwinhmqrgpegcpkwwb`
- `SUPABASE_URL` → expected project reference `fjvwinhmqrgpegcpkwwb`

The code's default is `https://yqzhgogmtscoqejuxplv.supabase.co` (the
snapshot project). If either variable is absent, the default applies — and
with `CELASAY_APPROVED_PROJECT_REF` set to `fjv…`, that combination yields
`mismatch` ⇒ traffic blocked. This exact mismatch is worth checking carefully.

### 4d) Presence of the service-role key (presence only)

Confirm `SUPABASE_SERVICE_ROLE_KEY` is **present** in Production. Report
present/absent only — never any part of the value, not its length, not a
prefix. `/api/health` already publishes this as
`checks.supabaseSyncConfigured`, so §5 corroborates it independently.

---

## 5) Live production surface (read-only HTTP)

These are `GET` requests to a public endpoint. No authentication, no body,
no mutation.

### 5a) The health contract

```bash
node tools/postDeployVerify.mjs --url https://celasay.vercel.app/api/health --attempts 3 --delay-ms 2000
```

If the repository is not present, the equivalent is a plain `GET` of
`https://celasay.vercel.app/api/health` and reading the JSON. The tool checks
`ok: true`, `status: "healthy"`, and the presence-bit contract; it writes
nothing.

From this same public response, also record **`commitSha`** — which commit is
actually serving production. Compare it to `main` (`033cce7`).

It is **not** expected to match any of the four review commits (`bacb7f0`,
`44f8970`, `25adce4`, `e7c1f18`), because none of them have been merged or
deployed. A `commitSha` equal to one of them would mean a merge or a deploy
happened outside this session — investigate and report it before anything
else.

Also record `subsystems.semanticMemory` and `subsystems.offlineQueue` —
expected `active`. `pending-migration` means `response_cache` /
`offline_agent_queue` are absent in production, which is the runtime
counterpart of §3c.

### 5b) The project pin, as production itself reports it

`/api/health?deep=true` is **admin-only**: it calls `requireUser` and then
`isAdminUser`, so an unauthenticated request gets `401` and a non-admin
account gets `403`. Use a session that is in `ADMIN_USER_IDS`. The plain
`/api/health` (no `deep`) is public and is what §5a checks.

With an admin session:

```bash
curl -sS -H "Cookie: <your-admin-session-cookie>" \
  "https://celasay.vercel.app/api/health?deep=true"
```

Report only:

- `tenant.project` — expected `approved`. `unapproved` or `mismatch` is a
  finding that corroborates §4a from the server side. (`projectStatus()`
  compares `CELASAY_APPROVED_PROJECT_REF` against both
  `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_URL`; it returns `approved` only
  when all three agree.)
- `tenant.rollout` — the provisioning mode.
- `checks.supabaseSyncConfigured` — expected `true`; corroborates §4d.
- `subsystems.semanticMemory` and `subsystems.offlineQueue` — expected
  `active`. These are the runtime counterpart of §3c: `pending-migration` means
  `response_cache` / `offline_agent_queue` are absent in production.

`commitSha` is also published here, but it is in the **public** response too —
read it from §5a, which needs no credentials.

If no admin session is available, record §5b as **NOT RUN** and rely on §4a
for the project pin. Do not attempt to bypass the admin gate.

### 5c) Do not infer configuration from a healthy status

`/api/health` returning `healthy` does **not** mean `AGENT_QUOTA_ENFORCEMENT`
is set, and does not mean the migration ledger is current. Those are separate
measurements (§1, §4b). Report each independently; never merge them into a
single verdict.

---

## 6) What to report back

A table with one row per measurement, and a separate list of findings. For
each measurement give: the **expected** value, the **observed** value, and
`PASS` / `FAIL` / `NOT RUN`.

| # | Measurement | Expected | Source |
|---|---|---|---|
| 1a | Production migration ledger | rows only | §1a |
| 1b | Migrations 22/24/26 recorded | 3 rows | §1b |
| 1c | PR4 tombstone `20261229000000` recorded | 0 rows | §1c |
| 1d | Ledger parity (applied / repo / missing) | 24 / 25 / 1 | §1d |
| 2a | RLS on every `public` table | `rls = true` | §2a |
| 2b | Quota tables RLS + policy count | `true` / `0` | §2b |
| 2c | Permissive policies on `anon` | none | §2c |
| 2d | Quota objects exist | 4 non-null | §2d |
| 2e | `anon`/`authenticated` function EXECUTE | `false` | §2e |
| 2f | `quota_policy` rows / limit | `0`+null or `1`+50 | §2f |
| 2g | Accounts without a quota row | `0` | §2g |
| 3a | `pgvector` extension row | present | §3a |
| 3b | `vector` type exists | `true` | §3b |
| 3c | `response_cache` / `offline_agent_queue` | both non-null | §3c |
| 4a | `CELASAY_APPROVED_PROJECT_REF` | `fjvwinhmqrgpegcpkwwb` | §4a |
| 4b | `AGENT_QUOTA_ENFORCEMENT` | absent / ≠`1` | §4b |
| 4c | Both Supabase URLs → `fjv…` | both | §4c |
| 4d | `SUPABASE_SERVICE_ROLE_KEY` present | present | §4d |
| 5a | `/api/health` contract | ok | §5a |
| 5b | `tenant.project` / `commitSha` / subsystems | `approved` | §5b |

**Required wording for anything not measured:** write `NOT RUN` and the
reason. Do not write "verified" for a step that was skipped, and do not carry
a value forward from an older document — the 2026-12-22 and 2026-12-26
measurements in `docs/ENV-MATRIX.md` and
`tools/evidence/real-verification-2026-12-06.json` are **stale inputs** for
this table, not answers to fill in.

**No secrets in the report.** Names, booleans, counts, and version strings
only.

---

## 7) What happens after this pass

Nothing, automatically. This document produces **evidence only**. It does not
authorize a migration application, a deploy, or a merge.

The four review commits remain unpushed and unmerged:
`bacb7f0` (PR1/PR2), `44f8970` (PR3), `25adce4` (PR4), `e7c1f18` (the fixture
commit). Production stays as it is until the review is complete and this
read-only pass has reported.

If step 1c reveals a row for `20261229000000`, or step 5b reveals a
`commitSha` equal to one of the four review commits, stop and report before
anything else: that would mean an unreviewed change reached production.
