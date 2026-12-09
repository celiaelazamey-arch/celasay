#!/usr/bin/env python3
"""Local text/code diff engine, mirroring src/lib/diffEngine.ts.

Usage: python tools/text_diff.py before.txt after.txt [--word] [--ignore-case] [--trim-whitespace]
No network calls or file writes are performed; inputs are read only.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

Kind = Literal["equal", "added", "removed", "changed"]
MAX_LINES = 20_000


@dataclass(frozen=True)
class TokenPart:
    text: str
    changed: bool


@dataclass(frozen=True)
class DiffRow:
    kind: Kind
    old_line: str | None
    new_line: str | None
    old_line_number: int | None
    new_line_number: int | None
    old_parts: tuple[TokenPart, ...] = ()
    new_parts: tuple[TokenPart, ...] = ()


@dataclass(frozen=True)
class DiffResult:
    rows: tuple[DiffRow, ...]
    added: int
    removed: int
    unchanged: int
    changed: int
    truncated: bool


def _canonical(value: str, ignore_case: bool, trim_whitespace: bool) -> str:
    if trim_whitespace:
        value = value.strip()
    return value.casefold() if ignore_case else value


def _parts(old: str, new: str, ignore_case: bool, trim_whitespace: bool) -> tuple[tuple[TokenPart, ...], tuple[TokenPart, ...]]:
    left = re.findall(r"\w+|\s+|[^\w\s]", old, flags=re.UNICODE)
    right = re.findall(r"\w+|\s+|[^\w\s]", new, flags=re.UNICODE)
    matcher = difflib.SequenceMatcher(
        None,
        [_canonical(x, ignore_case, trim_whitespace) for x in left],
        [_canonical(x, ignore_case, trim_whitespace) for x in right],
        autojunk=False,
    )
    old_parts: list[TokenPart] = []
    new_parts: list[TokenPart] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            old_parts.extend(TokenPart(x, False) for x in left[i1:i2])
            new_parts.extend(TokenPart(x, False) for x in right[j1:j2])
        else:
            old_parts.extend(TokenPart(x, True) for x in left[i1:i2])
            new_parts.extend(TokenPart(x, True) for x in right[j1:j2])
    return tuple(old_parts), tuple(new_parts)


def compare_text(
    original: str,
    modified: str,
    *,
    ignore_case: bool = False,
    trim_whitespace: bool = False,
) -> DiffResult:
    all_old = original.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    all_new = modified.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    truncated = len(all_old) > MAX_LINES or len(all_new) > MAX_LINES
    old_lines, new_lines = all_old[:MAX_LINES], all_new[:MAX_LINES]
    old_keys = [_canonical(x, ignore_case, trim_whitespace) for x in old_lines]
    new_keys = [_canonical(x, ignore_case, trim_whitespace) for x in new_lines]
    matcher = difflib.SequenceMatcher(None, old_keys, new_keys, autojunk=False)
    rows: list[DiffRow] = []
    added = removed = unchanged = changed = 0
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for offset in range(i2 - i1):
                rows.append(DiffRow("equal", old_lines[i1 + offset], new_lines[j1 + offset], i1 + offset + 1, j1 + offset + 1))
                unchanged += 1
        elif tag == "replace":
            old_block, new_block = old_lines[i1:i2], new_lines[j1:j2]
            paired = min(len(old_block), len(new_block))
            for offset in range(paired):
                old_parts, new_parts = _parts(old_block[offset], new_block[offset], ignore_case, trim_whitespace)
                rows.append(DiffRow("changed", old_block[offset], new_block[offset], i1 + offset + 1, j1 + offset + 1, old_parts, new_parts))
                changed += 1
                removed += 1
                added += 1
            for offset in range(paired, len(old_block)):
                rows.append(DiffRow("removed", old_block[offset], None, i1 + offset + 1, None))
                removed += 1
            for offset in range(paired, len(new_block)):
                rows.append(DiffRow("added", None, new_block[offset], None, j1 + offset + 1))
                added += 1
        elif tag == "delete":
            for offset, line in enumerate(old_lines[i1:i2]):
                rows.append(DiffRow("removed", line, None, i1 + offset + 1, None))
                removed += 1
        else:
            for offset, line in enumerate(new_lines[j1:j2]):
                rows.append(DiffRow("added", None, line, None, j1 + offset + 1))
                added += 1
    if truncated:
        rows.append(DiffRow("added", None, "… truncated at 20,000 lines …", None, None))
    return DiffResult(tuple(rows), added, removed, unchanged, changed, truncated)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("modified", type=Path)
    parser.add_argument("--word", action="store_true", help="include word-level highlights on changed lines")
    parser.add_argument("--ignore-case", action="store_true")
    parser.add_argument("--trim-whitespace", action="store_true")
    args = parser.parse_args()
    result = compare_text(args.original.read_text(encoding="utf-8"), args.modified.read_text(encoding="utf-8"), ignore_case=args.ignore_case, trim_whitespace=args.trim_whitespace)
    payload = asdict(result)
    if not args.word:
        for row in payload["rows"]:
            row["old_parts"] = []
            row["new_parts"] = []
    print(json.dumps(payload, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
