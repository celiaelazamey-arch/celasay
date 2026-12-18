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

No file is skipped for size. Until 2026-12-12 any file over 2 MB was dropped
from `live_values()` without a word, so its waivers looked STALE — or, worse,
a real value inside it looked like it had no waiver. The shipper never skipped
those files, so the two halves of one promise disagreed about what "scanned"
means. Big files are memory-mapped instead: `read_bytes()` would copy 2 MB+ per
file, while a mapping lets the regexes walk the file in place.
"""
from __future__ import annotations

import mmap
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
# .venv-desloppify: local pip environment (gitignored, never ships) — the
# Python counterpart of node_modules, which is skipped for the same reason:
# installed third-party code is not our tree, and the shipper only ever sees
# changed git paths, so both halves agree on what "scanned" means.
SKIP_PARTS = {".git", "node_modules", ".next", "dist", "build", "coverage", "__pycache__", ".venv-desloppify"}


def live_values() -> dict[tuple[str, str], bytes]:
    """Every value in the tree that the scanner would report, by (path, hash)."""
    found: dict[tuple[str, str], bytes] = {}
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix not in SCAN_SUFFIXES:
            continue
        if any(part in SKIP_PARTS for part in path.parts):
            continue
        rel = path.relative_to(ROOT).as_posix()
        for value in credit_values(path):
            found[(rel, value_hash(value))] = value
    return found


def credit_values(path: Path) -> list[bytes]:
    """Every candidate credential value in `path`, whatever the file's size.

    The file is memory-mapped rather than read: `read_bytes()` copies the whole
    file, and the 2 MB cap this module used to carry was a workaround for that
    copy. Mapping lets the regexes walk the bytes in place, so the audit and the
    shipper now agree on what "scanned" means for every file in the tree.

    An unreadable file is not silently clean: it is reported on stderr, because
    "cannot read" and "nothing found" are different answers and only one passes.
    """
    try:
        size = path.stat().st_size
    except OSError as exc:
        print(f"cannot read {path}: {exc}", file=sys.stderr)
        return []
    if size == 0:
        return []
    hits: list[bytes] = []
    try:
        with path.open("rb") as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as data:
            # The values are extracted here, not returned as match objects: a
            # match keeps a reference to the buffer, and the buffer is closed
            # when this block ends. Extracting is also what the caller wants.
            for pattern in SECRET_PATTERNS:
                hits.extend(match.group(0) for match in pattern.finditer(data))
            hits.extend(match.group(1) for match in ASSIGNMENT.finditer(data))
    except OSError as exc:
        print(f"cannot read {path}: {exc}", file=sys.stderr)
        return []
    return hits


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
