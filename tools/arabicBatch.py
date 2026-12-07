#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""arabicBatch.py — يطبّع ملف نص عربي كبير ويعطي تقريرًا يمكن الدفاع عنه.

ما يفعله: يقرأ ملف UTF-8 سطرًا سطرًا، يطبّعه بالقواعد نفسها المستخدمة في
``src/lib/cells/arabicNormalizer.ts``، ويكتب ملفًا مخرجًا + تقريرًا يعرض **ما
تغيّر وكم مرّة**، وأول 20 سطرًا مختلفًا كي يقرأه إنسان.

ما لا يفعله: لا يصحّح إملاءً، ولا يترجم، ولا يخمّن، ولا ينادي شبكة. الناتج نفسه
في كل تشغيل — وهذا سبب استخدامه أصلًا.

لماذا الدفعات مهمّة: مقارنة الملف قبل/بعد تُظهر أثر القاعدة على بيانات العميل
الحقيقية قبل أن يُسلَّم أي شيء. تقرير بلا أثر قابل للعرض = لا شيء.

الاستخدام:
    python3 tools/arabicBatch.py client.txt --out client.clean.txt
    python3 tools/arabicBatch.py client.txt --sample 5      # بلا كتابة ملف
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from arabic_normalizer import normalize_arabic, to_western_digits  # noqa: E402

SAMPLE_ROWS = 20


def diff_kinds(original: str, cleaned: str) -> list[str]:
    """Why did this line change? Named causes, not a boolean."""
    kinds: list[str] = []
    if original.rstrip() != original.lstrip() or "  " in original:
        kinds.append("whitespace")
    if to_western_digits(original) != original:
        kinds.append("digits")
    if any("\u064b" <= ch <= "\u0652" or ch == "\u0640" for ch in original):
        kinds.append("diacritics/tatweel")
    if normalize_arabic(original) != original and not kinds:
        kinds.append("letters")
    elif normalize_arabic(original) != original and "letters" not in kinds:
        kinds.append("letters")
    return kinds


def run(src: Path, out: Path | None, sample: int) -> int:
    total = changed = 0
    causes: Counter[str] = Counter()
    shown = 0
    lines_out: list[str] = []

    with src.open(encoding="utf-8") as fh:
        for number, raw in enumerate(fh, start=1):
            line = raw.rstrip("\n")
            total += 1
            cleaned = normalize_arabic(line)
            lines_out.append(cleaned)
            if cleaned == line:
                continue
            changed += 1
            kinds = diff_kinds(line, cleaned)
            causes.update(kinds or ["letters"])
            if shown < sample:
                shown += 1
                print(f"  {number:>6}: {line!r}")
                print(f"          → {cleaned!r}   [{', '.join(kinds or ['letters'])}]")

    if out is not None:
        out.write_text("\n".join(lines_out) + "\n", encoding="utf-8")

    pct = (100.0 * changed / total) if total else 0.0
    print()
    print(f"lines      : {total}")
    print(f"changed    : {changed}  ({pct:.2f}%)")
    if causes:
        print("causes     : " + ", ".join(f"{k}={v}" for k, v in causes.most_common()))
    print(f"output     : {out if out else '(not written)'}")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Normalize an Arabic UTF-8 file deterministically.")
    ap.add_argument("source", type=Path)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--sample", type=int, default=SAMPLE_ROWS)
    args = ap.parse_args(argv)
    if not args.source.is_file():
        print(f"missing file: {args.source}", file=sys.stderr)
        return 2
    return run(args.source, args.out, args.sample)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
