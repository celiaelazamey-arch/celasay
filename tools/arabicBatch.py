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
    python3 tools/arabicBatch.py client.txt --out c.txt --report report.md
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from arabic_normalizer import normalize_arabic, to_western_digits  # noqa: E402

SAMPLE_ROWS = 20

RULES = """- تطبيع الألف والهمزة إلى أ
- حذف التشكيل والتطويل
- تاء مربوطة وى/ي موحّدتان لمفتاح البحث
- أرقام عربية-هندية (٠١٢…) إلى غربية (012…)
- تقليص المسافات الزائدة وحذف الأطراف"""

LIMITS = """- **لا يصحّح إملاءً ولا نحواً.** «انشاء» تبقى «انشاء»؛ التصحيح مهمة محرّر لا قاعدة.
- **لا يترجم ولا يلخّص ولا يفهم المعنى.** عملية حرفية بحتة.
- **لا ينادي الشبكة.** لا شيء يخرج من الجهاز.
- **لا يُعيد ترتيب أسطر ولا يحذفها.** عدد الأسطر قبل = عدد الأسطر بعد."""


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


def build_report(src: Path, total: int, changed: int, causes: Counter[str],
                 samples: list[tuple[int, str, str, list[str]]]) -> str:
    """A delivery note a client can read without being taught the tool.

    Deliberately carries no price, no scope and no promise of turnaround: those
    belong in a message between two people, not in an artifact that gets
    archived and quoted back later.
    """
    pct = (100.0 * changed / total) if total else 0.0
    lines = [
        f"# تقرير تطبيع نص عربي — {src.name}",
        "",
        "## الأرقام",
        "",
        "| | |",
        "|---|---|",
        f"| الأسطر المقروءة | {total} |",
        f"| الأسطر التي تغيّرت | {changed} |",
        f"| النسبة | {pct:.2f}% |",
        f"| الأسطر التي لم تتغيّر | {total - changed} |",
        "",
        "## لماذا تغيّر كل سطر",
        "",
    ]
    if causes:
        lines += ["| السبب | عدد الأسطر |", "|---|---|"]
        lines += [f"| {k} | {v} |" for k, v in causes.most_common()]
    else:
        lines.append("لا تغيير — الملف مطابق للقواعد مسبقًا.")
    lines += ["", "## القواعد المطبَّقة", ""] + [RULES, ""]
    if samples:
        lines += ["## عيّنة قبل/بعد", "", "```"]
        for number, before, after, kinds in samples:
            lines.append(f"{number:>6}: {before}")
            lines.append(f"        -> {after}   [{', '.join(kinds or ['letters'])}]")
        lines += ["```", ""]
    else:
        lines += ["## عيّنة قبل/بعد", "", "لم تُرفق عيّنة (`--sample 0`) — الأسطر نفسها لم تُطبع.", ""]
    lines += [
        "## ما لا يفعله هذا التقرير",
        "",
        LIMITS,
        "",
        "## إعادة الإنتاج",
        "",
        "تشغيل الأداة على الملف نفسه يعطي المخرَج نفسه حرفًا بحرف، مهما تكرّر.",
        "لا يوجد نموذج لغوي في المسار، ولا جزء عشوائي، ولا شبكة.",
        "",
    ]
    return "\n".join(lines)


def run(src: Path, out: Path | None, sample: int, report: Path | None = None) -> int:
    total = changed = 0
    causes: Counter[str] = Counter()
    shown = 0
    lines_out: list[str] = []
    samples: list[tuple[int, str, str, list[str]]] = []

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
            if len(samples) < SAMPLE_ROWS:
                samples.append((number, line, cleaned, kinds))
            if shown < sample:
                shown += 1
                print(f"  {number:>6}: {line!r}")
                print(f"          → {cleaned!r}   [{', '.join(kinds or ['letters'])}]")

    if out is not None:
        out.write_text("\n".join(lines_out) + "\n", encoding="utf-8")

    if report is not None:
        report.write_text(
            build_report(src, total, changed, causes, samples if sample else []),
            encoding="utf-8",
        )

    pct = (100.0 * changed / total) if total else 0.0
    print()
    print(f"lines      : {total}")
    print(f"changed    : {changed}  ({pct:.2f}%)")
    if causes:
        print("causes     : " + ", ".join(f"{k}={v}" for k, v in causes.most_common()))
    print(f"output     : {out if out else '(not written)'}")
    if report is not None:
        print(f"report     : {report}")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Normalize an Arabic UTF-8 file deterministically.")
    ap.add_argument("source", type=Path)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--sample", type=int, default=SAMPLE_ROWS)
    ap.add_argument("--report", type=Path, default=None,
                    help="write a delivery report (markdown) next to the output")
    args = ap.parse_args(argv)
    if not args.source.is_file():
        print(f"missing file: {args.source}", file=sys.stderr)
        return 2
    return run(args.source, args.out, args.sample, args.report)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
