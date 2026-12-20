<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Agent Constitution (supreme law for agents in this repo)

- `AGENT_CONSTITUTION.md` is the binding charter: branch/merge law, secrets,
  data sovereignty and migrations, production deploy & rollback, the
  zero-defect gate stack, grounded-evidence rules, and the owner-exclusive
  actions list. This file operationalizes it (auto-ship law below); on any
  conflict the constitution prevails and the agent must stop and report.
- Guarded by `tests/agentConstitution.test.ts`: every repo path the
  constitution cites must exist, and this pointer must remain.

## Autonomous Verified Auto-Ship Law

- After completing a requested implementation and once local validation is clean, run `npm run ship -- --msg "<type>(<scope>): <description>"` to execute the repository's ordered security, CI-mirror, build, commit, and push workflow.
- `tools/auto_ship.py` is fail-closed. It must never switch branches and may push **only the branch already checked out**; never target `main` from a feature branch, never rewrite Git remotes, and never bypass a failed scanner, gate, rebase, or push check.
- If a gate fails, report the exact failing gate, fix the underlying cause, and rerun the full ship command. Do not claim success or deployment without the final `SHIP_RECEIPT` and independent deployment evidence. Stop on non-repairable failures or merge conflicts; do not create an unbounded retry loop.
- Never stage environment files or credentials. The scanner is a boundary, not permission to expose secrets or weaken security checks. Preserve existing authentication, `requireUser` protections, preview isolation, and Demo labels.

