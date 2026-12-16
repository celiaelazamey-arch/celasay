# PR Verification Checklist

- **Baseline SHA:** `6c069ab` (`main` post-PR #30) — all regressions and rollbacks reference this commit.
- **Five Red Lines:**
  1. Zero secret leaks in logs, responses, client bundles, or diffs.
  2. Deny-default on unauthenticated or unauthorized access.
  3. Strict `postMessage` origin/payload guards and preview isolation.
  4. Honest labels and UI states (no fake success or unverified status).
  5. Encryption format `v1:iv:tag:ct` for sensitive persisted/cookie payloads.
- **Merge Gates:**
  - `lint`, `typecheck`, and the full test suite (**zero failures — read the count Vitest prints**) pass.
  - آخر قياس: 2026-12-16 · النوع: **مُنفَّذ** · المصدر: `npm test` (العدد المُعلَن من نوع آخر: `node tools/readinessScore.mjs`). لا رقم ثابت داخل قائمة تُنسخ.
  - Dedicated test coverage added for every new or modified route/handler (success, failure, deny-default, edge cases).
  - **Security audit — prompt-injection aware (adapted from `continue`):** review the PR diff ONLY for newly introduced vulnerabilities: prompt-injection surfaces (new LLM inputs/tool outputs reaching a model), secret or context leaks (logs, responses, client bundles, diffs), new network paths, or weakened trust boundaries. Do not re-audit untouched code. Fix what you find before merge.
- **Post-Deploy Verification (`celasay.vercel.app`):**
  - Verify `/api/health` returns healthy status.
  - Verify the affected live route/flow end-to-end after deployment.
