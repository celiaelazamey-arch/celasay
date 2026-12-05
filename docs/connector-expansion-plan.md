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
5. **Merge:** pass `lint`, `typecheck`, `168/168` + new tests, deploy, verify `/api/health` and live route on `celasay.vercel.app`, then merge PR.
