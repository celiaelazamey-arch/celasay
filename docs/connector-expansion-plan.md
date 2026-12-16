# Connector Expansion Plan (Unified Contract)

## 1. Unified Route Contract
- `GET /api/connectors/<name>/status` — returns normalized connection state for the current user.
- `GET /api/connectors/<name>/connect` — initiates OAuth/PKCE flow and sets an encrypted state cookie (`v1:iv:tag:ct`).
- `GET /api/connectors/<name>/callback` — validates state, timestamp/TTL, and PKCE verifier; encrypts tokens (`v1:iv:tag:ct`); persists in `user_connectors`.
- `POST /api/connectors/<name>/disconnect` — revokes/clears stored connector state for the current user.

## 2. Single Source of Truth for UI Badges
- `ConnectorsModal` derives badge labels, connected states, and actions from a single normalized state source.
- Hardcoded per-connector status strings in UI components are prohibited.

## 3. Demo vs. Production Isolation
- Gate demo/mock behavior behind explicit environment/mode flags.
- Include leak-prevention tests ensuring demo fixtures or mock tokens never surface in production paths.

## 4. Fixed Implementation Sequence
1. **Library / Core:** token encryption (`v1:iv:tag:ct`), PKCE/state helpers, and `user_connectors` data access.
2. **Routes:** `status`, `connect`, `callback`, and `disconnect` handlers + route tests.
3. **UI:** `ConnectorsModal` integration using the single state source + preview/message guards.
4. **Docs:** update connector documentation and environment variable notes.
5. **Merge:** pass `lint`, `typecheck`, the full suite with zero failures + new tests, deploy, verify `/api/health` and live route on `celasay.vercel.app`, then merge PR.

> آخر قياس: 2026-12-16 · النوع: **مُنفَّذ** · المصدر: `npm test` — لا يُثبَّت عدد
> الاختبارات في خطة تُقرأ لاحقًا؛ الحارس: `tests/liveDocNumbers.test.ts`.

## 5. Modular Structure for Any New Connector (2027 detail)

- **Library layer (`src/lib/connectors/<name>.ts`):**
  - Wraps provider settings (scopes, authorize/token endpoints, required env vars).
  - Uses `src/lib/connectorAuth.ts` for sealing/opening the OAuth state (`v1:iv:tag:ct`, userId binding, TTL, timing-safe compare, PKCE when the provider supports it).
  - Reads/writes/deletes `user_connectors` via `src/lib/userConnectorsStore.ts` with encrypted tokens (`v1:iv:tag:ct`); no key, access_token, or refresh_token may ever appear in UI responses.
- **The four routes (`src/app/api/connectors/<name>/...`):**
  - `GET .../status` — normalized state (`connected`, expiry/health, non-sensitive account/workspace identity), deny-default without a session.
  - `GET .../connect` — session check, state (+ `code_verifier`/`code_challenge` when using PKCE), encrypted state cookie (`v1:iv:tag:ct`), redirect to the provider's authorize URL.
  - `GET .../callback` — shared-layer state validation, code exchange, encrypted persistence, honest error redirects.
  - `POST .../disconnect` — clear stored state (and revoke at the provider where an endpoint exists), reporting the true outcome.
- **UI & single state source:** the `ConnectorsModal` card and badges bind to the status endpoint only — no hardcoded status strings, no demo data in live paths.
- **Docs & verification:** setup doc + README honesty row, full gates (`lint`, `typecheck`, suite + new tests), PR, then live verification of `/api/health` and the connector's routes on `celasay.vercel.app`.
- **P1 wiring status (updated):** token-renewal is now WIRED through `resolveLinearAccessToken` (PR #47 — Linear issues consumer) and `resolveDropboxAccessToken` (this change — Dropbox account read): both return the fresh stored token, rotate + reseal the pair on expiry, and answer `null` (honest reconnect) when the refresh slot is sealed-empty. Google Drive had `resolveValidDriveAccessToken` from the start. Future consumers MUST reuse these resolvers; the pattern is proven by rotation tests in `tests/linearIssues.test.ts` and `tests/dropboxResolver.test.ts`.
