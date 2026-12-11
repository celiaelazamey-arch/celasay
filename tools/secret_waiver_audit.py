#!/usr/bin/env python3
"""Audit the secret-scan waiver ledger.

A waiver is a promise that one specific value in one specific file is not a
credential. Promises rot: files move, values change, and a waiver that no longer
matches anything is dead weight that hides the next real match.

This tool answers three questions and exits non-zero when the ledger is stale:

  1. Which waivers match no value any more?  (stale — delete them)
  2. Which values have no waiver?            (new — the scanner fails on these)
  3. Which waivers point at deleted files?   (dangling — delete them)

It never edits the ledger implicitly. `--write` regenerates it, which is a
reviewable diff: the human reads it before committing.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools.auto_ship import (  # noqa: E402
    ASSIGNMENT,
    ROOT,
    SECRET_PATTERNS,
    WAIVERS_PATH,
    load_waivers,
    value_hash,
)

SCAN_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".py", ".json", ".md", ".yml", ".yaml", ".sql", ".css"}
SKIP_PARTS = {".git", "node_modules", ".next", "dist", "build", "coverage", "__pycache__"}


def live_values() -> dict[tuple[str, str], bytes]:
    """Every value in the tree that the scanner would report, by (path, hash)."""
    found: dict[tuple[str, str], bytes] = {}
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix not in SCAN_SUFFIXES:
            continue
        if any(part in SKIP_PARTS for part in path.parts):
            continue
        try:
            if path.stat().st_size > 2_000_000:
                continue
            data = path.read_bytes()
        except OSError:
            continue
        rel = path.relative_to(ROOT).as_posix()
        for pattern in SECRET_PATTERNS:
            for match in pattern.finditer(data):
                value = match.group(0)
                found[(rel, value_hash(value))] = value
        for match in ASSIGNMENT.finditer(data):
            value = match.group(1)
            found[(rel, value_hash(value))] = value
    return found


def audit() -> dict[str, list]:
    waivers = load_waivers()
    live = live_values()
    return {
        "unwaived": sorted(k for k in live if k not in waivers),
        "stale": sorted(k for k in waivers if k not in live),
        "missing_files": sorted({rel for rel, _ in waivers if not (ROOT / rel).is_file()}),
    }


def main(argv: list[str]) -> int:
    result = audit()
    clean = not any(result.values())
    print(f"waivers: {len(load_waivers())}  live matches: {len(live_values())}")
    for rel, digest in result["unwaived"]:
        print(f"  UNWAIVED  {rel}  sha256:{digest}")
    for rel, digest in result["stale"]:
        print(f"  STALE     {rel}  sha256:{digest}")
    for rel in result["missing_files"]:
        print(f"  GONE      {rel}")
    print("ledger is current" if clean else "ledger needs review")
    return 0 if clean else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
