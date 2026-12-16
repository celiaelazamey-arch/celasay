# Durability report — `src/lib/storage.ts` on serverless

**Status: report + local proof. No production behaviour was changed by this file.** The question was whether
`src/lib/storage.ts` is durable on serverless. Measured answer: **it is not a server store at all —
it is browser `localStorage`, and on Vercel it never reaches the server.** The real durability
question is therefore about the server-side slices, and those split into two honest cases: Redis-backed
(with TTL) and Supabase-backed. Both are measured below.

**Update [11] — 2026-12-15:** the two-replica question now has a local proof:
`tests/twoReplicaDurability.test.ts` runs two stateless "replicas" against one shared store
(PGlite for the session path, a shared Upstash stand-in for the limiter) and shows write-on-A /
read-on-B, cross-replica ownership isolation, a globally-enforced rate-limit budget, and the
honest `memory` label when Redis is absent. Reproduce: `npx vitest run tests/twoReplicaDurability.test.ts`.
What it does **not** prove is unchanged: no live Vercel kill test, no live Supabase project (§4).

Reproduce every line: `grep -nE "localStorage|getRedis|memoryConsumed|buckets" src/lib/*.ts`.

---

## 1. What `storage.ts` actually is

| Fact | Value | Source |
|---|---|---|
| Storage medium | `localStorage` under `celasay_arena_state_v1` and `celasay_arena_owner_v1` | `src/lib/storage.ts:70-71` |
| Reads | `localStorage.getItem` | `:249`, `:335` |
| Writes | `localStorage.setItem` | `:316`, `:341` |
| Only importer | `src/app/page.tsx` (marked `'use client'`) | `grep -rn "@/lib/storage" src` |
| Server-side writes | **none** — no `fs`, no DB driver, no Redis in this file | full-file read |

**Consequence:** a Vercel function never executes this code. Its durability is the browser's
durability: data survives reloads and tabs on the same origin, and is lost when the user clears site
data, changes browser, or signs in on another device. That is already stated in
[`DATA-RETENTION.md`](DATA-RETENTION.md) line 28 ("حتى يمسحها المستخدم" — until the user deletes it),
so the report cites existing policy instead of inventing a new one.

**What this means for the owner's risk item:** the phrase "persistence is not durable on serverless"
does not apply to this file. The file cannot lose data *because of* a cold start, because it never runs
in one. A claim that it does would be a category error, and this document exists to stop that claim
from appearing in a review.

## 2. Where server durability really lives

| Slice | Backend | Durability | Source |
|---|---|---|---|
| Deploy consent | Upstash Redis `SET … PX` with `CONSENT_TTL_MS = 120_000` | **Deliberately ephemeral — 2 minutes.** Survives a cold start, expires by design. | `src/lib/deployConsent.ts:37,213-215` |
| Purge tombstones | Upstash Redis `SET NX PX` | Survives cold starts; bounded by TTL; **fail-closed** when Redis is absent | `src/lib/purgeControl.ts:17,229-248` |
| Rate limiting | Upstash when configured, else an **in-process `Map`** | In-process map dies with the instance — the honest `memory-fallback` backend label | `src/lib/rateLimit.ts:27,82-91` |
| Sessions / workspace | Supabase (`supabase/migrations`, atomic RPC) | Durable in Postgres; proven locally on PGlite, not against live Supabase | `src/lib/cloudSync.ts:72`, `tests/supabaseAtomic.test.ts` |

The health endpoint reports which one is live, as a boolean, without leaking values:
`distributedRateLimit` in `/api/health` (`src/app/api/health/route.ts:199`). The live deployment
returned `distributedRateLimit: true` and `metrics: "redis"` at audit time, so the fallback map is
**not** what production is serving right now.

## 3. Failure model, stated plainly

1. **Cold start, `storage.ts`:** not applicable — client only. No loss path via serverless.
2. **Cold start, rate limit without Redis:** the in-process bucket resets, so a limiter allows one
   extra burst per new instance. The code labels this `memory-fallback` rather than hiding it.
3. **Redis outage, deploy consent:** `fail-closed` — the deploy gate refuses rather than allowing an
   unrecorded deploy (`purgeControl.ts:17`).
4. **Redis outage, purge tombstone:** `fail-closed` for the same reason; the unsafe direction
   (serving a purged session) is blocked.
5. **Ephemeral filesystem:** nothing in the app writes to it; there is no `fs.writeFile` in `src/`.
   So the classic serverless trap ("state written to `/tmp` disappears") has no instance here.
6. **Supabase session sync:** durable *if* the write commits. The claim path is atomic
   (`claim` + RPC migration) and the test proves rejection of a second write for the same claim.

## 4. What is not proven here

- Two-replica behaviour **is** proven locally since [11] (`tests/twoReplicaDurability.test.ts`,
  §6) — but still not on live Vercel functions: no experiment killed a live function mid-request
  and observed the result. The reasoning above is a code-path audit plus the published health bit,
  not a chaos test.
- Upstash TTL behaviour under eviction pressure was not measured.
- Supabase durability is proven on PGlite locally, not on the live project; the compliance package
  already lists this as a limit (`docs/compliance/README.md` §3).
- This file does not change retention policy, and it is not legal advice.

## 5. If durability must be raised later

The smallest real change, in order — each needs an owner decision, not an autonomous edit:

1. Move deploy-consent storage from a 2-minute TTL to a Supabase table **only if** an audit trail is
   required after the window; today the short TTL is a security property (a stale consent cannot be
   replayed), so shortening durability would be a regression, not a fix.
2. Replace the `memory-fallback` limiter with a hard failure in production, so a misconfigured Redis
   cannot silently degrade to per-instance limits.
3. Add a live kill/cold-start experiment to the post-deploy gate — that is the missing measurement,
   not a code change.

## 6. Two-replica proof ([11], local)

`tests/twoReplicaDurability.test.ts` — four assertions, zero production code changed:

| # | What is shown | Store |
|---|---|---|
| 1 | Session + ordered messages written by replica A are served to replica B through the real RPC path (`sync_owned_session` claim/restore) — B shares no memory with A | Supabase (PGlite + the shipped migrations) |
| 2 | A foreign owner token is rejected **from either replica**, and the surviving token is A's — isolation follows the store, not the instance | Supabase |
| 3 | Replica A consumes the rate-limit budget and replica B is throttled with `retryAfterSec`, both hitting the same Upstash URL with `backend: 'upstash'` | Redis (shared stand-in) |
| 4 | Without Redis the backend is labelled `memory` and `isDistributedRateLimitConfigured()` is false — per-instance limits are stated, never dressed up as distributed | (boundary) |
