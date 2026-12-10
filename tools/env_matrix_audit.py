#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""env_matrix_audit.py — «سحر بايثون»: يضمن أن مصفوفة البيئة تطابق الشيفرة في الاتجاهين.

الاتجاه الأول: أي متغيّر يقرأه الكود ولا صف له في `docs/ENV-MATRIX.md` ⇒ فشل.
الاتجاه الثاني: أي اسم مذكور في المستند ولا يقرأه الكود ⇒ فشل، إلا إن كان في
`tools/env_matrix_allowlist.json` بسببه (يُقرأ في tools/ أو workflows أو عبر
معامل `env`، أو موثّق بهدف الحذف).

ما يُمسَح: `src/` + `next.config.mjs` + `middleware.ts` إن وُجد. أنماط القراءة:
  process.env.X  ·  process.env['X']  ·  import.meta.env.X  ·  const { X } = process.env
والوصول الديناميكي `process.env[key]` **يُرفض** لأنه لا يُعدّ أسماءً يمكن تدقيقها.

بلا اعتماديات، بلا شبكة، قراءة فقط.

الاستخدام:
  python3 tools/env_matrix_audit.py            # فحص (exit 1 عند الانحراف)
  python3 tools/env_matrix_audit.py --json
  python3 tools/env_matrix_audit.py --list
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOC = ROOT / "docs" / "ENV-MATRIX.md"
ALLOW = ROOT / "tools" / "env_matrix_allowlist.json"
EXTRA_FILES = ("next.config.mjs", "middleware.ts")

LITERAL_PATTERNS = (
    re.compile(r"process\.env\.([A-Z][A-Z0-9_]*)"),
    re.compile(r"""process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]"""),
    re.compile(r"import\.meta\.env\.([A-Z][A-Z0-9_]*)"),
)
DESTRUCTURE = re.compile(r"\{([^{}]*)\}\s*=\s*process\.env\b")
DYNAMIC = re.compile(r"process\.env\[\s*(?!['\"])[^\]]+\]")
DOC_NAME = re.compile(r"`([A-Z][A-Z0-9_]*_[A-Z0-9_]+)`")

# أنماط قيم تشبه الأسرار — وجودها في مستند توثيق يعني تسريبًا.
SECRET_LIKE = (
    ("supabase secret", re.compile(r"sb_secret_[A-Za-z0-9_-]{6,}")),
    ("supabase publishable value", re.compile(r"sb_publishable_[A-Za-z0-9_-]{6,}")),
    ("openai", re.compile(r"sk-[A-Za-z0-9_-]{16,}")),
    ("groq style", re.compile(r"gsk_[A-Za-z0-9]{20,}")),
    ("github classic", re.compile(r"ghp_[A-Za-z0-9]{20,}")),
    ("github fine-grained", re.compile(r"github_pat_[A-Za-z0-9_]{20,}")),
    ("google api key", re.compile(r"AIza[0-9A-Za-z_-]{30,}")),
    ("jwt", re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.")),
    ("private key block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
)


def source_files(root: Path = ROOT) -> list[Path]:
    files = [p for p in (root / "src").rglob("*") if p.is_file() and p.suffix in {".ts", ".tsx"}]
    files += [root / name for name in EXTRA_FILES if (root / name).is_file()]
    return sorted(files)


def scan(files: list[Path]) -> tuple[list[str], list[str]]:
    names: set[str] = set()
    dynamic: list[str] = []
    for path in files:
        text = path.read_text(encoding="utf-8", errors="ignore")
        for pattern in LITERAL_PATTERNS:
            names.update(pattern.findall(text))
        for block in DESTRUCTURE.findall(text):
            for part in block.split(","):
                key = part.split(":")[0].strip().lstrip(".")
                if re.fullmatch(r"[A-Z][A-Z0-9_]*", key):
                    names.add(key)
        for hit in DYNAMIC.findall(text):
            dynamic.append(f"{path.relative_to(ROOT)}: {hit}")
    return sorted(names), dynamic


def audit() -> dict:
    if not DOC.exists():  # لا مستند = لا مرجع = فشل صريح لا صمت
        return {"ok": False, "error": f"missing {DOC.relative_to(ROOT)}", "missing": [], "stale": []}

    doc = DOC.read_text(encoding="utf-8")
    allowlist = json.loads(ALLOW.read_text(encoding="utf-8"))["allowedWithoutSrcRead"]
    code_names, dynamic = scan(source_files())
    doc_names = sorted(set(DOC_NAME.findall(doc)))

    missing = [name for name in code_names if name not in doc]
    stale = [name for name in doc_names if name not in code_names and name not in allowlist]
    bad_allow = [name for name in allowlist if len(str(allowlist[name])) <= 15 or name not in doc]
    leaks = [label for label, pattern in SECRET_LIKE if pattern.search(doc)]

    return {
        "ok": not (missing or stale or bad_allow or leaks or dynamic),
        "observed": len(code_names),
        "documented": len(code_names) - len(missing),
        "doc_names": len(doc_names),
        "missing": missing,
        "stale": stale,
        "allowlist_problems": bad_allow,
        "dynamic_access": dynamic,
        "leaks": leaks,
        "doc": str(DOC.relative_to(ROOT)),
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="يضمن أن مصفوفة البيئة تطابق الشيفرة في الاتجاهين")
    parser.add_argument("--json", action="store_true", help="إخراج JSON")
    parser.add_argument("--list", action="store_true", help="عرض المتغيّرات المرصودة فقط")
    args = parser.parse_args(argv[1:])

    if args.list:
        names, _ = scan(source_files())
        for name in names:
            print(name)
        return 0

    result = audit()
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    elif result["ok"]:
        print(
            f"مطابق — {result['documented']}/{result['observed']} متغيّرًا مقروءًا، "
            f"{result['doc_names']} اسمًا موثّقًا، بلا وصول ديناميكي وبلا أسرار: {result['doc']}"
        )
    else:
        if "error" in result:
            print(f"⛔ {result['error']}")
        if result["missing"]:
            print(f"⛔ غير موثّق: {', '.join(result['missing'])}")
        if result["stale"]:
            print(f"⛔ موثّق وغير مقروء (أضف سببًا في env_matrix_allowlist.json): {', '.join(result['stale'])}")
        if result["allowlist_problems"]:
            print(f"⛔ مدخلات allowlist بلا سبب أو خارج المستند: {', '.join(result['allowlist_problems'])}")
        if result["dynamic_access"]:
            print(f"⛔ وصول ديناميكي لا يُدقَّق: {' | '.join(result['dynamic_access'])}")
        if result["leaks"]:
            print(f"⛔ قيمة تشبه سرًّا داخل المستند: {', '.join(result['leaks'])}")
        print("أصلح docs/ENV-MATRIX.md — لا تخفِض الحارس.")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
