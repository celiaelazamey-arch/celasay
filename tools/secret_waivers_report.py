#!/usr/bin/env python3
"""Human-readable review of every secret-scan waiver.

The audit tool asks "is the ledger current?". This one asks the question a
reviewer actually needs: "what is each waiver really covering, and does any of
it look generated rather than hand-written?"

Run before merging a change that touches the ledger:

    python3 tools/secret_waivers_report.py
"""
from __future__ import annotations

import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from tools.auto_ship import ASSIGNMENT, ROOT, SECRET_PATTERNS, value_hash  # noqa: E402

WORD = re.compile(r"[a-z]{4,}", re.IGNORECASE)


def looks_generated(value: str) -> bool:
    """True when a segment looks machine-generated rather than written by hand.

    This is a *review aid*, never a scanner rule: nothing is waived or failed on
    this basis. It only orders the report so a human looks there first.
    """
    for chunk in re.split(r"[-_.:/]", value):
        if len(chunk) < 20:
            continue
        if len(WORD.findall(chunk)) >= 3:  # a sentence, not a key
            continue
        if sum(c.isupper() for c in chunk) >= 3 and sum(c.isdigit() for c in chunk) >= 3:
            return True
    return False


def main() -> int:
    ledger = (ROOT / "tools/secret-waivers.tsv").read_text(encoding="utf-8")
    rows = [
        line.split("\t")
        for line in ledger.splitlines()
        if line and not line.startswith("#") and not line.startswith("path\t")
    ]
    print(f"{len(rows)} waivers\n")

    flagged: list[tuple[str, int, str]] = []
    missing: list[tuple[str, str]] = []

    for path, digest, _reason in rows:
        lines = (ROOT / path).read_text(errors="ignore").splitlines()
        hit = None
        for number, line in enumerate(lines, 1):
            values = [m.group(0) for p in SECRET_PATTERNS for m in p.finditer(line.encode())]
            values += [m.group(1) for m in ASSIGNMENT.finditer(line.encode())]
            for value in values:
                if value_hash(value) == digest:
                    hit = (number, value.decode("utf-8", "ignore"))
                    break
            if hit:
                break
        if hit is None:
            missing.append((path, digest))
        elif looks_generated(hit[1]):
            flagged.append((path, hit[0], hit[1]))

    print(f"  lines not found in the tree: {len(missing)}")
    for path, digest in missing:
        print(f"    MISSING {path} {digest}")
    print(f"  worth a human look (generated-looking): {len(flagged)}")
    for path, number, value in flagged:
        print(f"    {path}:{number}  {value}")
    print("\nNothing above is decision-bearing: the scanner ignores this report.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
