"""Every tool is standard-library only, and the one exception says so.

The repository's stated posture (README, §1 of the state dossier) is that
`tools/*.py` run with no third-party dependencies, so CI needs no `pip install`
and the gates work in a bare sandbox. Until 2026-12-12 nothing checked that
claim: a contributor could `import requests` at the top of a tool, and the
first sign would be a green local run and a red CI, or — worse — a tool that
silently degrades when the import is wrapped in `try/except`.

The exception is declared, not accidental: `tools/solve_lock2_ecm.py` imports
`sympy` on purpose and must keep failing with exit code 2 ("not configured",
not "failed") when sympy is absent. That behaviour is pinned here too, because
it is the repository's convention for every optional capability.
"""
from __future__ import annotations

import ast
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools"

# path -> the third-party module it is allowed to import, and why.
DECLARED_EXCEPTIONS = {
    "solve_lock2_ecm.py": {
        "module": "sympy",
        "why": "optional ECM factorint run in a /tmp venv; never imported by "
        "another tool, never in CI, exits 2 when sympy is missing",
    },
    "backup_workspace.py": {
        "module": "pyrage",
        "why": "lazy import inside the export path only; the documented venv "
        "installs pyrage==1.4.0 (docs/TENANT-ROLLOUT-AR.md) and the tool "
        "exits with a clear 'not confirmed' message when it is absent",
    },
}

# Local modules: the tools themselves, plus the `tools` package whose qualified
# form (`from tools.auto_ship import …`) is how the audit scripts reach the
# scanner. Both are this repository, not third-party code.
OWN_MODULES = {p.stem for p in TOOLS.glob("*.py")} | {"tools"}


def external_imports(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            if node.level == 0 and node.module:
                found.add(node.module.split(".")[0])
    return found - set(sys.stdlib_module_names) - OWN_MODULES - {"__future__"}


class StdlibOnlyTests(unittest.TestCase):
    def test_no_tool_imports_an_undeclared_third_party_module(self) -> None:
        allowed = {name: {spec["module"]} for name, spec in DECLARED_EXCEPTIONS.items()}
        offenders: dict[str, list[str]] = {}
        for path in sorted(TOOLS.glob("*.py")):
            extra = external_imports(path) - allowed.get(path.name, set())
            if extra:
                offenders[path.name] = sorted(extra)
        self.assertEqual(
            offenders,
            {},
            "أدوات تستورد مكتبات خارجية غير معلَنة — إما أزلها أو أعلنها في "
            f"DECLARED_EXCEPTIONS مع السبب: {offenders}",
        )

    def test_the_declaration_names_files_that_exist_and_import_it(self) -> None:
        # بيان عن ملف غير موجود، أو ملف لا يستورد ما نُسب إليه، يصير تعليقًا
        # كاذبًا مع الوقت — وهذا ما تمنعه هذه الحزمة نفسها في بقية المستودع.
        for name, spec in DECLARED_EXCEPTIONS.items():
            path = TOOLS / name
            self.assertTrue(path.is_file(), f"الاستثناء المعلَن يشير إلى ملف مفقود: {name}")
            self.assertIn(
                spec["module"],
                external_imports(path),
                f"{name} لم يعد يستورد {spec['module']} — أزل الاستثناء",
            )
            self.assertTrue(spec["why"].strip(), "الاستثناء بلا سبب مكتوب")

    def test_the_optional_tool_reports_not_configured_as_exit_2(self) -> None:
        # العُرف: 2 = غير مهيّأ، 1 = فشل. سكربت اختياري يعود 1 عند غياب مكوّنه
        # يجعل غيابًا بيئيًا يبدو عطلًا برمجيًا في السجلات.
        result = subprocess.run(
            [sys.executable, "tools/solve_lock2_ecm.py"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=120,
        )
        if "sympy" in result.stderr and "غير متوفّرة" in result.stderr:
            self.assertEqual(result.returncode, 2, "غياب sympy يجب أن يكون 2 لا 1")
            self.assertIn("venv", result.stderr, "الرسالة يجب أن تدل على بيئة معزولة")
        else:
            # sympy موجودة في هذه البيئة: السكربت يعمل فعلًا، وهو نجاح لا تخطٍّ.
            self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
