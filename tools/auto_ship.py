#!/usr/bin/env python3
"""Fail-closed local verification and current-branch Git shipper.

The shipper never changes branches and never pushes a branch other than the
branch checked out at invocation. Run from the repository root via ``npm run ship``.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Sequence

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_ORIGIN = "https://github.com/celiaelazamey-arch/celasay.git"
# Credential shapes, not bare prefixes. Prefixes alone appear in scanner regexes
# (tools/verify_real.py) and inside ordinary words ("queue-microtask", "sk-...").
SECRET_PATTERNS = (
    # OpenAI/Anthropic style
    re.compile(rb"\bsk-[A-Za-z0-9_-]{16,}\b"),
    re.compile(rb"\bsk-ant-[A-Za-z0-9_-]{16,}\b"),
    # GitHub tokens
    re.compile(rb"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    # Google API keys
    re.compile(rb"\bAIza[0-9A-Za-z_-]{35}\b"),
    # Supabase secret keys
    re.compile(rb"\bsb_secret_[A-Za-z0-9_-]{16,}\b"),
    # JWTs (three base64url segments; header must decode to a JOSE header)
    re.compile(rb"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
    # Private keys
    re.compile(rb"-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----"),
)
# Documentation placeholders are not credentials.
PLACEHOLDER = re.compile(rb"sk-\.\.\.|sk-x{4,}|sk-\*{3,}")

BLOB_URI = re.compile(rb"\bblob:(?:https?|null)://[^\s\"'<>`]+", re.IGNORECASE)
COMMIT_PATTERN = re.compile(r"^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?: .{3,100}$")
GATES: tuple[tuple[str, ...], ...] = (
    ("npm", "run", "lint"),
    ("npm", "run", "typecheck"),
    ("npm", "test"),
    ("npm", "run", "verify:python"),
    ("python3", "tools/theories_gate.py", "--check"),
    ("node", "tools/readinessScore.mjs", "--json"),
    ("python3", "tools/nation_builder.py", "--write"),
    ("npm", "run", "build"),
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


def scan_files(paths: Sequence[Path]) -> list[str]:
    """Scan all changed files; return stable, actionable findings."""
    findings: list[str] = []
    for rel in paths:
        if rel.name.startswith(".env"):
            findings.append(f"{rel.as_posix()}: environment file is not shippable")
            continue
        full = ROOT / rel
        if full.is_symlink():
            findings.append(f"{rel.as_posix()}: symlinked source is not shippable")
            continue
        if not full.exists() or not full.is_file():
            continue
        try:
            data = full.read_bytes()
        except OSError as exc:
            findings.append(f"{rel.as_posix()}: cannot read changed file ({exc})")
            continue
        # Quoted placeholders are documentation, not credentials.
        body = PLACEHOLDER.sub(b"", data)
        for pattern in SECRET_PATTERNS:
            if pattern.search(body):
                findings.append(f"{rel.as_posix()}: forbidden credential marker detected")
                break
        if BLOB_URI.search(data):
            # Require a lifecycle variable created and revoked by the same module.
            source = data.decode("utf-8", errors="ignore")
            created = set(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*URL\.createObjectURL\s*\(", source))
            revoked = set(re.findall(r"\bURL\.revokeObjectURL\s*\(\s*([A-Za-z_$][\w$]*)\s*\)", source))
            if not created.intersection(revoked):
                findings.append(f"{rel.as_posix()}: unisolated blob URL detected")
    return findings


def secret_gate() -> list[str]:
    paths = changed_paths()
    findings = scan_files(paths)
    if findings:
        raise ShipError("Zero-Leak scanner blocked the ship:\n  - " + "\n  - ".join(findings))
    print(f"[1/3] Zero-Leak scanner: clean ({len(paths)} changed file(s))", flush=True)
    return [path.as_posix() for path in paths]


def run_gates() -> list[dict[str, object]]:
    results: list[dict[str, object]] = []
    print("[2/3] Running deterministic CI-mirror gates in required order", flush=True)
    for index, command in enumerate(GATES, start=1):
        label = " ".join(command)
        print(f"  [{index}/8] {label}", flush=True)
        try:
            completed = run(command, capture=True)
        except subprocess.CalledProcessError as exc:
            output = exc.stdout or ""
            if output:
                print(output[-12000:], file=sys.stderr, flush=True)
            raise ShipError(f"gate {index}/8 failed ({label}), exit={exc.returncode}") from exc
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
    # A first push of a new branch has no remote ref yet: fetching it would fail.
    remote_ref = run(
        ("git", "ls-remote", "--heads", "origin", branch), capture=True, check=False
    )
    has_remote = bool(remote_ref.returncode == 0 and remote_ref.stdout.strip())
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
            if run(("git", "ls-remote", "--heads", "origin", branch), capture=True, check=False).stdout.strip():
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
        message = args.msg or generated_commit_message(paths)
        result = git_ship(message, gates)
        print("SHIP_RECEIPT " + json.dumps(result, ensure_ascii=False, separators=(",", ":")), flush=True)
        return 0
    except (ShipError, subprocess.CalledProcessError, OSError) as exc:
        print(f"AUTO_SHIP_ABORTED: {exc}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
