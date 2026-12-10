#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""env_matrix_audit.py — «سحر بايثون»: يقارن ما يقرأه الكود بما توثّقه المصفوفة.

الفكرة: `docs/ENV-MATRIX.md` مرجع بشري، والمراجع البشرية تتقادم بصمت.
هذه الأداة تجعل التقادم فشلًا: كل `process.env.X` في `src/` يجب أن يظهر
باسمه في المصفوفة. والقيمة السرّية نفسها لا تُفحص هنا — تُرفض إن ظهرت.

بلا اعتماديات، بلا شبكة، قراءة فقط.

الاستخدام:
  python3 tools/env_matrix_audit.py            # فحص (exit 1 عند الانحراف)
  python3 tools/env_matrix_audit.py --json     # نفس النتيجة بصيغة JSON
  python3 tools/env_matrix_audit.py --list     # عرض المتغيّرات المرصودة فقط
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
DOC = ROOT / "docs" / "ENV-MATRIX.md"

ENV_PATTERNS = (
    re.compile(r"process\.env\.([A-Z][A-Z0-9_]*)"),
    re.compile(r"""process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]"""),
)

# أنماط قيم تشبه الأسرار — وجودها في مستند توثيق يعني تسريبًا.
SECRET_LIKE = (
    re.compile(r"sb_secret_[A-Za-z0-9_-]{6,}"),
    re.compile(r"sb_publishable_[A-Za-z0-9_-]{6,}"),
    re.compile(r"sk-[A-Za-z0-9_-]{16,}"),
    re.compile(r"eyJ[A-Za-z0-9_-]{10,}\."),
)


def env_names(src: Path = SRC) -> list[str]:
    names: set[str] = set()
    for path in sorted(src.rglob("*")):
        if path.suffix not in {".ts", ".tsx"} or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for pattern in ENV_PATTERNS:
            names.update(pattern.findall(text))
    return sorted(names)


def audit() -> dict:
    if not DOC.exists():  # لا مستند = لا مرجع = فشل صريح لا صمت
        return {"ok": False, "error": f"missing {DOC.relative_to(ROOT)}", "missing": [], "leaks": []}

    doc = DOC.read_text(encoding="utf-8")
    names = env_names()
    missing = [name for name in names if name not in doc]
    leaks = [pattern.pattern for pattern in SECRET_LIKE if pattern.search(doc)]
    return {
        "ok": not missing and not leaks,
        "documented": len(names) - len(missing),
        "observed": len(names),
        "missing": missing,
        "leaks": leaks,
        "doc": str(DOC.relative_to(ROOT)),
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="يضمن أن مصفوفة البيئة تطابق الشيفرة")
    parser.add_argument("--json", action="store_true", help="إخراج JSON")
    parser.add_argument("--list", action="store_true", help="عرض المتغيّرات المرصودة فقط")
    args = parser.parse_args(argv[1:])

    if args.list:
        for name in env_names():
            print(name)
        return 0

    result = audit()
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    elif result["ok"]:
        print(f"مطابق — {result['documented']}/{result['observed']} متغيّرًا موثّقًا في {result['doc']}")
    else:
        if "error" in result:
            print(f"⛔ {result['error']}")
        if result["missing"]:
            print(f"⛔ غير موثّق: {', '.join(result['missing'])}")
        if result["leaks"]:
            print(f"⛔ قيمة تشبه سرًّا داخل المستند: {', '.join(result['leaks'])}")
        print("أصلح docs/ENV-MATRIX.md — لا تخفِض الحارس.")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
