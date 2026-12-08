#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حراسة ملف الدولة: البوابة نفسها لا بد أن تكون مفحوصة.

ثلاثة ادعاءات يفحصها هذا الملف، بلا شبكة وبلا اعتماديات:

1. الملفات الملتزمة في `docs/STATE-DOSSIER-AR.md` و`docs/assets/nation-map.svg`
   مطابقة تمامًا لما تُنتجه الشجرة الآن (`--check`) — فلا وثيقة تتقادم بصمت.
2. لا يوجد أي حامل مكان `<<...>>` غير محلول في المخرجات.
3. كل مسار بين علامتَي backtick في المستند موجود فعلًا، والعدّاد ليس صفرًا
   (فحص لا يفحص شيئًا = فحص ناجح كاذب).
"""

from __future__ import annotations

import importlib.util
import re
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILDER = ROOT / "tools" / "nation_builder.py"
DOC = ROOT / "docs" / "STATE-DOSSIER-AR.md"
MAP = ROOT / "docs" / "assets" / "nation-map.svg"


def load_builder():
    spec = importlib.util.spec_from_file_location("nation_builder", BUILDER)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["nation_builder"] = module
    spec.loader.exec_module(module)
    return module


class NationDossierTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.builder = load_builder()
        cls.data = cls.builder.survey()
        cls.doc = cls.builder.render(cls.data)

    def test_committed_dossier_matches_the_tree(self) -> None:
        result = subprocess.run(
            [sys.executable, str(BUILDER), "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        self.assertEqual(
            result.returncode,
            0,
            "انحراف في ملف الدولة — أعد التوليد بـ python3 tools/nation_builder.py --write\n"
            + result.stderr,
        )

    def test_no_unresolved_placeholders(self) -> None:
        leftover = re.findall(r"<<[a-z0-9_]+>>", self.doc)
        self.assertEqual(leftover, [], f"حاملات مكان غير محلولة: {leftover}")

    def test_every_cited_path_exists(self) -> None:
        missing, checked = self.builder.evidence_report(self.doc, self.data["rel_paths"])
        self.assertEqual(missing, [], f"مسارات غير موجودة: {missing}")
        self.assertGreater(checked, 40, "عدد المسارات المفحوصة صغير بشكل مريب")

    def test_counted_files_really_exist(self) -> None:
        self.assertTrue(DOC.exists(), "المستند المولَّد غير ملتزم")
        self.assertTrue(MAP.exists(), "الخريطة المولَّدة غير ملتزمة")

    def test_measurements_are_not_hardcoded(self) -> None:
        """تغيير ملف حقيقي يجب أن يغيّر الأرقام المقيسة."""
        facts = self.data["facts"]
        real_total = len(self.builder.walk_files())
        self.assertEqual(facts["files_total"], f"{real_total:,}")
        self.assertNotIn("1442", self.doc, "رقم مثبت يدويًا تسلل إلى المستند")
        self.assertIn(f"{real_total:,}", facts["files_total"])


class CountingIsDeterministicTest(unittest.TestCase):
    """العدّ لا يتغيّر حسب من شغّل `unittest` قبلك.

    المشي على القرص كان يحصي `tests/__pycache__/*.pyc`، فيزيد «سكان الدولة»
    بكل تشغيل. الآن المصدر هو `git ls-files`، وهذا الملف يفرضه.
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.builder = load_builder()

    def test_pycache_artifacts_are_never_counted(self) -> None:
        pyc = [p for p in self.builder.walk_files() if p.suffix == ".pyc"]
        self.assertEqual(pyc, [], "ملفات .pyc تسللت إلى سكان الدولة — عدّ غير حتمي")

    def test_counted_files_are_exactly_the_git_visible_ones(self) -> None:
        tracked = self.builder.git_tracked()
        self.assertIsNotNone(tracked, "git غير متاح في هذه البيئة")
        counted = {str(p.relative_to(ROOT)) for p in self.builder.walk_files()}
        # المخرجات المولَّدة مستثناة من العدّ عن قصد (وإلا غيّرت نفسها).
        self.assertEqual(
            counted,
            {name for name in tracked or set()
             if name not in {"docs/STATE-DOSSIER-AR.md", "docs/assets/nation-map.svg"}},
        )

    def test_nested_region_is_subtracted_from_parent(self) -> None:
        regions = {path: count for path, _, count in self.builder.survey()["regions"]}
        on_disk = [p for p in self.builder.walk_files() if "src/lib/" in str(p)]
        cells = [p for p in on_disk if "/src/lib/cells/" in str(p)]
        self.assertEqual(regions["src/lib/cells"], len(cells))
        self.assertEqual(regions["src/lib"], len(on_disk) - len(cells))
        self.assertEqual(regions["src/lib"] + regions["src/lib/cells"], len(on_disk))


if __name__ == "__main__":
    unittest.main()
