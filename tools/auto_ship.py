#!/usr/bin/env python3
"""Fail-closed local verification and current-branch Git shipper.

  [1/4] Zero-Leak scanner (every changed file, named credential shapes + waivers)
  [2/4] CI-mirror gates, in order
  [3/4] precommit --check (generated artefacts are current, by content)
  [4/4] clean tree after the commit (no generator ran behind the commit's back)

The shipper never changes branches and never pushes a branch other than the
branch checked out at invocation. Run from the repository root via ``npm run ship``.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Sequence

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_ORIGIN = "https://github.com/celiaelazamey-arch/celasay.git"
# Credential shapes, not bare prefixes. A bare prefix is not evidence: prefixes
# appear in scanner regexes (tools/verify_real.py) and inside ordinary words
# ("queue-microtask"). Each pattern below is the documented format of a real
# provider key, so a match is a credential, not a coincidence.
SECRET_PATTERNS = (
    # OpenAI / Anthropic / OpenRouter. Includes project and admin keys, which is
    # why the generic sk- rule must allow '-' inside the body.
    re.compile(rb"\bsk-(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{16,}"),
    # Stripe secret + restricted keys (live and test)
    re.compile(rb"\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b"),
    # GitHub: personal, oauth, user-to-server, server-to-server, refresh
    re.compile(rb"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    # GitHub fine-grained PATs: github_pat_<22>_<59>
    re.compile(rb"\bgithub_pat_[A-Za-z0-9_]{40,}\b"),
    # Google API keys
    re.compile(rb"\bAIza[0-9A-Za-z_-]{35}\b"),
    # AWS access key IDs (long-term AKIA + temporary ASIA)
    re.compile(rb"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    # Supabase secret keys
    re.compile(rb"\bsb_secret_[A-Za-z0-9_-]{16,}\b"),
    # Slack bot/user/app/refresh/legacy tokens
    re.compile(rb"\bxox[baprs]-[0-9A-Za-z-]{10,}\b"),
    # Twilio API keys
    re.compile(rb"\bSK[0-9a-f]{32}\b"),
    # JWTs: three base64url segments
    re.compile(rb"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
    # PEM private keys
    re.compile(rb"-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----"),
    # Credentials embedded in a URL. The password must look random and contain
    # a digit — doc comments write "scheme://user:password@host", real ones
    # carry generated secrets.
    re.compile(
        rb"\b[a-z][a-z0-9+.-]{1,12}://[^\s:/@]{2,40}:(?=[^\s/@]*[0-9])[A-Za-z0-9_-]{12,}[^\s/@]*@[^\s/@]+",
        re.I,
    ),
)

# Backstop for providers that are not in the list above, and for formats that
# change: a secret-looking literal assigned to a secret-looking name. This is
# deliberately narrow — quoted, 32+ chars, high entropy, and a name that says
# what it is — so commit hashes and fixture ids do not trip it.
ASSIGNMENT = re.compile(
    rb"[A-Za-z0-9_.]*(?:api[_-]?key|secret|token|passw(?:or)?d|credential)[A-Za-z0-9_.]*"
    rb"\s*[:=]\s*[\"']([A-Za-z0-9_\-+/=.]{8,})[\"']",
    re.IGNORECASE,
)
# Names that describe a non-secret even when the value looks random.
NOT_A_SECRET_NAME = re.compile(
    rb"(?:sha|hash|digest|uuid|fingerprint|etag|nonce|checksum|testid|selector)",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# Credential scanning
#
# Design rule, adopted after review: the scanner never skips a value because of
# how it *looks* ("reads like a word", "low entropy", "looks like a fixture").
# Any such rule is a bypass with extra steps — a real key shaped that way passes
# silently. Instead:
#
#   1. Named provider shapes are always reported.
#   2. Any literal assigned to a credential-sounding name is reported.
#   3. A specific value is silenced only by a recorded waiver: path + value
#      hash + reason. A waiver names one value in one file, so it can never
#      cover a key added later, and stale waivers are reported for review.
#
# The bias is deliberate: a false alarm costs minutes, a missed key costs the
# whole repository. GATE: a false alarm is cheap, a leak is not.
# ---------------------------------------------------------------------------

WAIVERS_PATH = "tools/secret-waivers.tsv"
WAIVER_HEADER = "path\tvalue_sha256\treason"  # ledger column order


BLOB_URI = re.compile(rb"\bblob:(?:https?|null)://[^\s\"'<>`]+", re.IGNORECASE)
COMMIT_PATTERN = re.compile(r"^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?: .{3,100}$")
GATES: tuple[tuple[str, ...], ...] = (
    ("npm", "run", "lint"),
    ("npm", "run", "typecheck"),
    ("npm", "test"),
    ("npm", "run", "verify:python"),
    ("python3", "tools/theories_gate.py", "--check"),
    # [5] — the readiness gate reads REAL Vitest output (--reporter=json):
    # a >5% shortfall against the declared count, or any failed test, exits 1.
    ("node", "tools/readinessScore.mjs", "--json", "--execute"),
    ("python3", "tools/nation_builder.py", "--write"),
    ("npm", "run", "build"),
    # A waiver that matches nothing is dead weight; a waiver that is missing is
    # a leak. Both must be caught before a push, not after.
    ("python3", "tools/secret_waiver_audit.py"),
)


class ShipError(RuntimeError):
    """A fail-closed precondition or verification gate failed."""


def run(command: Sequence[str], *, capture: bool = False, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        list(command), cwd=ROOT, text=True,
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.STDOUT if capture else None,
        check=check,
    )


def changed_paths() -> list[Path]:
    """Return staged/unstaged tracked changes and untracked non-ignored files."""
    result = run(("git", "diff", "--name-only", "-z", "HEAD"), capture=True)
    names = [item for item in result.stdout.split("\0") if item]
    untracked = run(("git", "ls-files", "--others", "--exclude-standard", "-z"), capture=True)
    names.extend(item for item in untracked.stdout.split("\0") if item)
    unique: dict[str, Path] = {}
    for name in names:
        path = Path(name)
        if path.is_absolute() or ".." in path.parts:
            raise ShipError(f"unsafe changed path from git: {name!r}")
        unique[name] = path
    return [unique[name] for name in sorted(unique)]


def value_hash(value: bytes) -> str:
    """Stable identity of one literal, so a waiver cannot cover its neighbours."""
    return hashlib.sha256(value).hexdigest()[:16]


def load_waivers(path: Path | None = None) -> dict[tuple[str, str], str]:
    """Read the waiver ledger. Missing file means no waivers, not a bypass."""
    source = path or (ROOT / WAIVERS_PATH)
    if not source.is_file():
        return {}
    waivers: dict[tuple[str, str], str] = {}
    for number, raw in enumerate(source.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.split("\t")[0] == "path":  # the documented header row
            continue
        parts = line.split("\t")
        if len(parts) < 3:
            raise ShipError(f"malformed waiver at {WAIVERS_PATH}:{number}")
        rel, digest, reason = parts[0], parts[1], parts[2]
        if not reason.strip():
            raise ShipError(f"waiver without a reason at {WAIVERS_PATH}:{number}")
        waivers[(rel, digest)] = reason
    return waivers


def candidate_assignments(data: bytes) -> list[bytes]:
    """Every literal assigned to a credential-sounding name, unjudged."""
    return [m.group(1) for m in ASSIGNMENT.finditer(data)]


def scan_files(paths: Sequence[Path]) -> list[str]:
    """Scan all changed files; return stable, actionable findings.

    Nothing is skipped on appearance. A value is silenced only by a waiver that
    names this exact path and this exact value hash.
    """
    findings: list[str] = []
    waivers = load_waivers()
    for rel in paths:
        name = rel.as_posix()
        # `.env.example` is the committed, valueless template (README, and the
        # [6] parity gate reads it) — it ships, and it still falls through to
        # the value scan below, so a credential pasted into it is caught.
        if rel.name.startswith(".env") and rel.name != ".env.example":
            findings.append(f"{name}: environment file is not shippable")
            continue
        full = ROOT / rel
        if full.is_symlink():
            findings.append(f"{name}: symlinked source is not shippable")
            continue
        if not full.exists() or not full.is_file():
            continue
        try:
            data = full.read_bytes()
        except OSError as exc:
            findings.append(f"{name}: cannot read changed file ({exc})")
            continue

        # 1. Named provider shapes. Always reported: a documented key shape is
        #    not a judgement call.
        for pattern in SECRET_PATTERNS:
            for match in pattern.finditer(data):
                value = match.group(0)
                digest = value_hash(value)
                if (name, digest) in waivers:
                    continue
                line = data[: match.start()].count(b"\n") + 1
                findings.append(
                    f"{name}:{line}: credential shape detected "
                    f"(sha256:{digest})"
                )

        # 2. Literal assigned to a credential-sounding name. No entropy floor,
        #    no word filter, no digit requirement: the name is the claim.
        for value in candidate_assignments(data):
            digest = value_hash(value)
            if (name, digest) in waivers:
                continue
            findings.append(
                f"{name}: value assigned to a credential name "
                f"(sha256:{digest})"
            )

        # 3. Unrelated safety checks are never waived by a credential waiver.
        if BLOB_URI.search(data):
            # Require a lifecycle variable created and revoked by the same module.
            source = data.decode("utf-8", errors="ignore")
            created = set(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*URL\.createObjectURL\s*\(", source))
            revoked = set(re.findall(r"\bURL\.revokeObjectURL\s*\(\s*([A-Za-z_$][\w$]*)\s*\)", source))
            if not created.intersection(revoked):
                findings.append(f"{name}: unisolated blob URL detected")

    # Findings for one file can repeat the same value; keep them stable.
    return findings



def secret_gate() -> list[str]:
    paths = changed_paths()
    findings = scan_files(paths)
    if findings:
        raise ShipError("Zero-Leak scanner blocked the ship:\n  - " + "\n  - ".join(findings))
    print(f"[1/4] Zero-Leak scanner: clean ({len(paths)} changed file(s))", flush=True)
    return [path.as_posix() for path in paths]


def run_gates() -> list[dict[str, object]]:
    results: list[dict[str, object]] = []
    total = len(GATES)
    print(f"[2/4] Running {total} deterministic CI-mirror gates in required order", flush=True)
    for index, command in enumerate(GATES, start=1):
        label = " ".join(command)
        # The counter is derived from GATES, never hard-coded. It read "x/8"
        # after the secret-waiver audit made the tuple nine gates long: the gate
        # ran, but its own progress line said otherwise — a small lie printed by
        # the component whose job is to refuse them.
        print(f"  [{index}/{total}] {label}", flush=True)
        try:
            completed = run(command, capture=True)
        except subprocess.CalledProcessError as exc:
            output = exc.stdout or ""
            if output:
                print(output[-12000:], file=sys.stderr, flush=True)
            raise ShipError(f"gate {index}/{total} failed ({label}), exit={exc.returncode}") from exc
        output = completed.stdout or ""
        if index == 6:
            try:
                report = json.loads(output)
            except json.JSONDecodeError as exc:
                raise ShipError("readinessScore returned invalid JSON") from exc
            if report.get("total") != report.get("max") or report.get("max") != 8:
                raise ShipError(f"readiness score must be 8/8; got {report.get('total')}/{report.get('max')}")
            print(f"      readiness: {report['total']}/{report['max']}", flush=True)
        elif output.strip():
            print(output[-2400:], flush=True)
        results.append({"gate": index, "command": label, "status": "passed"})
    return results


def generated_artefacts_gate() -> None:
    """[3/4] The same no-drift check CI owns, run before a commit exists.

    Why this is a gate and not a reminder: on 2026-12-12 the branch was pushed
    with a stale dossier (this very report changed the line count that
    nation_builder measures), so CI's "generated artefacts are current" step
    failed on a commit that had passed every local gate. The fix belongs in the
    shipper: a generator whose output would change must stop the ship while the
    change is still amendable, not after it is public.
    """
    completed = run(("node", "tools/precommit.mjs", "--check"), capture=True, check=False)
    if completed.returncode != 0:
        output = (completed.stdout or "").strip()
        if output:
            print(output[-8000:], file=sys.stderr, flush=True)
        raise ShipError(
            "generated artefacts are stale; run `npm run precommit` and re-run the ship"
        )
    print("[3/4] Generated artefacts are current (precommit --check)", flush=True)


def ensure_git_identity() -> None:
    name = run(("git", "config", "user.name"), capture=True, check=False).stdout.strip()
    email = run(("git", "config", "user.email"), capture=True, check=False).stdout.strip()
    if not name or not email:
        raise ShipError("git user.name and user.email must be configured before auto-ship")


def generated_commit_message(paths: Sequence[str]) -> str:
    if any(path.startswith(("src/", "public/")) for path in paths):
        return "feat(ui): refresh celasay spatial identity"
    if any(path.startswith(("tests/", "tools/")) for path in paths):
        return "chore(ship): add verified release automation"
    if any(path.endswith((".md", ".mdx")) for path in paths):
        return "docs: update repository guidance"
    return "chore: apply verified repository updates"


def current_branch_and_origin() -> str:
    branch = run(("git", "branch", "--show-current"), capture=True).stdout.strip()
    if not branch:
        raise ShipError("detached HEAD is not shippable")
    origin = run(("git", "remote", "get-url", "origin"), capture=True).stdout.strip()
    if origin != EXPECTED_ORIGIN:
        raise ShipError(f"origin mismatch: expected {EXPECTED_ORIGIN}, got {origin or '(missing)'}")
    return branch


def git_ship(message: str, gate_results: list[dict[str, object]]) -> dict[str, object]:
    branch = current_branch_and_origin()
    if not COMMIT_PATTERN.fullmatch(message):
        raise ShipError("commit message must follow Conventional Commits (type(scope): description)")
    ensure_git_identity()
    # Generated outputs are included in the final scan; never stage first and
    # accidentally overlook a generated secret or a .env file.
    final_paths = changed_paths()
    findings = scan_files(final_paths)
    if findings:
        raise ShipError("post-gate Zero-Leak scan blocked the ship:\n  - " + "\n  - ".join(findings))
    run(("git", "add", "-A"))
    staged = run(("git", "diff", "--cached", "--name-only", "-z"), capture=True)
    staged_paths = [name for name in staged.stdout.split("\0") if name]
    if not staged_paths:
        return {"status": "no_changes", "branch": branch, "commit": run(("git", "rev-parse", "HEAD"), capture=True).stdout.strip(), "files": [], "gates": gate_results, "push_attempts": 0}
    run(("git", "commit", "-m", message))
    # Committing while a hook is bypassed can still leave generators that only
    # run on commit (e.g. the pre-commit hook's staging) behind. Prove the
    # committed tree is clean, not just the pre-commit worktree: a rebase onto a
    # newer origin follows below, and it must not merge a stale artefact.
    committed = run(("git", "status", "--porcelain"), capture=True, check=False)
    if (committed.stdout or "").strip():
        raise ShipError(
            "working tree is not clean after commit — a generator changed files during the ship; "
            "run `npm run precommit` and re-run"
        )
    print("[4/4] Committed tree is clean (no post-commit drift)", flush=True)
    # A first push of a new branch has no remote ref yet: fetching it would fail.
    remote_ref = run(
        ("git", "ls-remote", "--heads", "origin", branch), capture=True, check=False
    )
    if remote_ref.returncode != 0:
        stderr = (remote_ref.stderr or "").strip()[-300:]
        raise ShipError(f"cannot reach origin to confirm branch state: {stderr}")
    has_remote = bool(remote_ref.stdout.strip())
    if has_remote:
        run(("git", "fetch", "origin", branch))
        # Deliberately target the checked-out branch, never main or a caller-selected branch.
        try:
            run(("git", "pull", "--rebase", "origin", branch))
        except subprocess.CalledProcessError:
            run(("git", "rebase", "--abort"), check=False)
            raise
    commit = run(("git", "rev-parse", "HEAD"), capture=True).stdout.strip()
    last_error = ""
    for attempt in range(1, 4):
        print(f"  push attempt {attempt}/3 → origin/{branch}", flush=True)
        pushed = run(("git", "push", "origin", branch), capture=True, check=False)
        if pushed.returncode == 0:
            if pushed.stdout:
                print(pushed.stdout.strip(), flush=True)
            return {
                "status": "pushed", "branch": branch, "commit": commit,
                "files": staged_paths, "gates": gate_results, "push_attempts": attempt,
            }
        last_error = pushed.stdout.strip()[-3000:]
        print(f"  push failed: {last_error}", file=sys.stderr, flush=True)
        if attempt < 3:
            time.sleep(attempt)
            probe = run(("git", "ls-remote", "--heads", "origin", branch), capture=True, check=False)
            if probe.returncode == 0 and probe.stdout.strip():
                run(("git", "fetch", "origin", branch))
            try:
                run(("git", "pull", "--rebase", "origin", branch))
            except subprocess.CalledProcessError:
                run(("git", "rebase", "--abort"), check=False)
                raise
    raise ShipError(f"push failed after 3 attempts: {last_error}")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--msg", help="Conventional Commit message")
    args = parser.parse_args(argv)
    os.chdir(ROOT)
    try:
        paths = secret_gate()
        gates = run_gates()
        generated_artefacts_gate()
        message = args.msg or generated_commit_message(paths)
        result = git_ship(message, gates + [{"gate": "precommit", "command": "node tools/precommit.mjs --check", "status": "passed"}])
        print("SHIP_RECEIPT " + json.dumps(result, ensure_ascii=False, separators=(",", ":")), flush=True)
        return 0
    except (ShipError, subprocess.CalledProcessError, OSError) as exc:
        print(f"AUTO_SHIP_ABORTED: {exc}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
