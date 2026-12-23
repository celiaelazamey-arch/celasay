# ADR-001: Governance, Fail-Closed CI & Release Discipline for celasay

- Status: Proposed
- Scope: Repository governance, branch protection, CI concurrency, artefact drift guards, security alerts
- Baseline: main @ f472b4d (2026-12-23), planCardEnabled: false, D1-D4 gates inactive

## Decisions
1. Fail-Closed merge authority: No merge, deploy, or settings change without explicit per-item owner approval. No --admin except a one-time, cause-documented exception recorded on the PR itself; no auto-merge.
2. CODEOWNERS (measured fact): /.github/ is owned by @celiaelazamey-arch, but branch protection currently requires no approvals (verified on PR #292 UI: "No approvals required"). Enforcing code-owner review is a separate explicit protection decision, not current policy.
3. Concurrency & rerun protocol: Unified group github.head_ref || github.ref_name with cancel-in-progress: true (merged via #292). Cancelled push-run instances can fail the required-check rollup (measured on #292): rerun the cancelled push run's failed jobs and verify rollup SUCCESS before merging. Any change to this design requires its own spec and PR.
4. Artefact integrity: Regenerate artefacts only via official generators (precommit + eval:retrieval loop, precedent: artefacts commit fbd2162 in #291); precommit --check must be clean and drift guards green. No hand-editing generated results; hand-maintained reference docs are updated numerically from live counts only.
5. Security alerts: Dismiss only with a per-alert, code-verified rationale (false positive / used in tests); no blanket dismissals.
6. Signed commits: Governance and core commits must be SSH-signed and GitHub-verified; an unsigned commit stops the line.
7. Gate progression: D1 (approved policies) -> D2 (independent inventory) -> D3 (approved collector; SA-1 core merged inert in #291 and not wired to any src path) -> D4 (surface). planCardEnabled stays false until gate evidence exists. Section 10 phases 0-3 are merged; phase 4 ordering vs SA-1 remains an open owner decision and is not codified here.
