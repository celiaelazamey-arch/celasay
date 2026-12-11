#!/usr/bin/env python3
"""Fail-closed local verification and current-branch Git shipper.

The shipper never changes branches and never pushes a branch other than the
branch checked out at invocation. Run from the repository root via ``npm run ship``.
"""
from __future__ import annotations

import argparse
import json
import math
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
    rb"\s*[:=]\s*[\"']([A-Za-z0-9_\-+/=]{32,})[\"']",
    re.IGNORECASE,
)
# Names that describe a non-secret even when the value looks random.
NOT_A_SECRET_NAME = re.compile(
    rb"(?:sha|hash|digest|uuid|fingerprint|etag|nonce|checksum|testid|selector)",
    re.IGNORECASE,
)


def entropy(value: bytes) -> float:
    """Shannon entropy per character, in bits."""
    if not value:
        return 0.0
    counts = Counter(value)
    length = len(value)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


# Providers prefix keys with readable names ("prod-secret-key-...", "my-app-live-
# token-..."). That prefix says nothing about the secret part, so it is stripped
# before judging. Otherwise a hyphenated word launders a real key past the scan.
HERALD = re.compile(rb"^(?:[A-Za-z]{2,12}[-_]){1,6}")


def split_herald(value: bytes) -> tuple[bytes, bytes]:
    """Split a readable name prefix from the random-looking part of a value."""
    match = HERALD.match(value)
    if not match:
        return b"", value
    return value[: match.end()], value[match.end():]


def looks_like_secret(value: bytes) -> bool:
    """Random-looking enough to be a real key rather than a placeholder.

    Judged on the tail, after the readable name prefix: a prefix is naming, not
    entropy, and must never be enough to hide the key that follows it.

    Two shapes are accepted, because two real shapes exist:
      * opaque  — one unbroken run with digits mixed in (the normal case)
      * hex     — no lowercase letters at all (digests, hex secrets)
    Prose is excluded by structure, not by guessing at words: a hyphenated
    sentence has separator density and almost no digits.
    """
    lowered = value.lower()
    if any(
        marker in lowered
        for marker in (b"example", b"placeholder", b"changeme", b"fixture", b"dummy")
    ):
        return False

    _, tail = split_herald(value)
    if len(tail) < 12:
        return False
    # Repeated characters: AAAA..., xxxx, 0000 are placeholders.
    if len(set(tail)) < 8:
        return False

    separators = sum(1 for c in tail if c in b"-_")
    density = separators / len(tail)
    digits = sum(1 for c in tail if 0x30 <= c <= 0x39)
    has_digit = digits > 0

    if entropy(tail) < 3.2:
        return False

    # A word-per-segment value is a sentence. Real keys do not read as words.
    if density > 0.06 and sum(1 for c in tail if c in b"-_") >= 2:
        return False
    # An unbroken run needs digit variety to be a key rather than a word.
    if not has_digit and entropy(tail) < 3.7:
        return False
    return True


# Files whose purpose is to contain secret-shaped strings (redaction tests and
# the scanner's own fixtures). Named explicitly so the exception is reviewable.
SCAN_ALLOWLIST = {
    "tests/sentinelNotify.test.ts",
    "tests/piiGuard.test.ts",
    "tests/test_auto_ship.py",
}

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
        # The allowlist excuses a file from *credential* shapes only, because a
        # redaction test must contain them. It does not excuse a file from any
        # other check: an allowlisted file with an unisolated blob URL is still
        # a leak. Narrowing this was the point of the review.
        skip_credential_shapes = rel.as_posix() in SCAN_ALLOWLIST
        if not skip_credential_shapes:
            for pattern in SECRET_PATTERNS:
                if pattern.search(data):
                    findings.append(f"{rel.as_posix()}: forbidden credential marker detected")
                    break
            else:
                for match in ASSIGNMENT.finditer(data):
                    if NOT_A_SECRET_NAME.search(match.group(0)):
                        continue
                    if looks_like_secret(match.group(1)):
                        findings.append(
                            f"{rel.as_posix()}: high-entropy value assigned to a credential name"
                        )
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
        message = args.msg or generated_commit_message(paths)
        result = git_ship(message, gates)
        print("SHIP_RECEIPT " + json.dumps(result, ensure_ascii=False, separators=(",", ":")), flush=True)
        return 0
    except (ShipError, subprocess.CalledProcessError, OSError) as exc:
        print(f"AUTO_SHIP_ABORTED: {exc}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
