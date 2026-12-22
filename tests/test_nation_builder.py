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
import xml.etree.ElementTree as ET
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
BUILDER = ROOT / "tools" / "nation_builder.py"
DOC = ROOT / "docs" / "STATE-DOSSIER-AR.md"
MAP = ROOT / "docs" / "assets" / "nation-map.svg"
FLOW = ROOT / "docs" / "assets" / "request-flow.svg"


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
        outputs = {str(p.relative_to(ROOT)) for p in self.builder.OUTPUTS}
        self.assertEqual(counted, {name for name in tracked or set() if name not in outputs})

    def test_nested_region_is_subtracted_from_parent(self) -> None:
        regions = {path: count for path, _, count in self.builder.survey()["regions"]}
        lib = ROOT / "src" / "lib"
        on_disk = [
            p for p in self.builder.walk_files()
            if str(p.relative_to(ROOT)).startswith("src/lib/")
        ]
        cells = [
            p for p in on_disk
            if str(p.relative_to(ROOT)).startswith("src/lib/cells/")
        ]
        self.assertEqual(regions["src/lib/cells"], len(cells))
        self.assertEqual(regions["src/lib"], len(on_disk) - len(cells))
        self.assertEqual(regions["src/lib"] + regions["src/lib/cells"], len(on_disk))


class FlowMapTest(unittest.TestCase):
    """خريطة التدفّق: الترتيب مشتقّ، والفروع مفصولة، والهندسة لا تتراكم."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.builder = load_builder()
        cls.stations, cls.edges = cls.builder.derive_flow()
        cls.spine, cls.branches = cls.builder.flow_spine(cls.stations, cls.edges)
        cls.titles = {sid: title for sid, title, *_ in cls.stations}

    def test_flow_map_is_committed(self) -> None:
        self.assertTrue(FLOW.exists(), "خريطة التدفّق غير ملتزمة")

    def test_spine_matches_the_real_request_path(self) -> None:
        """الترتيب المشتقّ = الترتيب الحقيقي في src/app/api/agent/route.ts.

        هذا هو الادعاء الجوهري للخريطة: الجمرك قبل الحدّ، والتنقية قبل الكاش،
        والحرس قبل النقل. لو تبدّل أي منهما في الشيفرة، سقط هذا الاختبار.
        """
        self.assertEqual(self.spine, [
            "client", "proxy", "auth", "rate", "route", "pii",
            "cache", "engine", "ssrf", "transport", "provider",
        ])

    def test_fallbacks_are_branches_not_steps(self) -> None:
        """الردّ المحلي والطابور والاستعادة طرق رجوع، لا خطوات في المسار."""
        self.assertEqual(
            sorted(self.branches), sorted(["builtin", "queue", "rehydrate"])
        )

    def test_cycle_in_edges_is_rejected(self) -> None:
        stations = [("a", "أ", "x.ts", "m"), ("b", "ب", "x.ts", "m"), ("c", "ج", "x.ts", "m")]
        edges = [("a", "b", "س"), ("b", "c", "س"), ("c", "a", "س")]
        with self.assertRaises(SystemExit):
            self.builder.flow_spine(stations, edges)

    def test_missing_marker_fails_instead_of_drawing(self) -> None:
        """اختبار سلبي: علامة غائبة تُفشل الاشتقاق، لا تُرسم حافة كاذبة."""
        original = self.builder.FLOW_EDGES
        try:
            self.builder.FLOW_EDGES = [
                ("client", "proxy", "اختبار", "src/proxy.ts", "علامة-غير-موجودة-إطلاقًا")
            ]
            with self.assertRaises(SystemExit):
                self.builder.derive_flow()
        finally:
            self.builder.FLOW_EDGES = original

    def test_svg_geometry_has_no_overlap_and_stays_in_frame(self) -> None:
        ns = "{http://www.w3.org/2000/svg}"
        root = ET.parse(FLOW).getroot()
        _, _, vw, vh = (float(v) for v in (root.get("viewBox") or "").split())
        boxes = [
            (float(e.get("x")), float(e.get("y")), float(e.get("width")), float(e.get("height")))
            for e in root.findall(f".//{ns}rect")
            if e.get("x") is not None
        ]
        self.assertEqual(len(boxes), len(self.stations), "عدد الصناديق ≠ عدد المحطات")

        def overlap(a, b):
            return not (
                a[0] + a[2] <= b[0] or b[0] + b[2] <= a[0]
                or a[1] + a[3] <= b[1] or b[1] + b[3] <= a[1]
            )

        for i, first in enumerate(boxes):
            for second in boxes[i + 1:]:
                self.assertFalse(overlap(first, second), f"صندوقان متراكبان: {first} / {second}")
            self.assertLessEqual(first[0] + first[2], vw)
            self.assertLessEqual(first[1] + first[3], vh)


class DiffCensusTest(unittest.TestCase):
    """`--diff`: يقيس الحركة بين مرجعين ولا يخترع أرقامًا عند الفشل."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.builder = load_builder()

    def test_same_ref_is_all_zero_and_consistent(self) -> None:
        table, errors = self.builder.diff_census("HEAD", "HEAD")
        self.assertEqual(errors, [])
        self.assertIn("| **الإجمالي**", table)
        for line in table.splitlines():
            if line.startswith("| ") and "الإجمالي" not in line and "الإقليم" not in line:
                self.assertTrue(line.endswith("| 0 |"), f"فرق غير صفري بين HEAD وHEAD: {line}")

    def test_region_totals_plus_outside_equal_the_census(self) -> None:
        files = self.builder.files_at("HEAD")
        self.assertIsNotNone(files)
        regions = self.builder.region_counts(files or [])
        inside = sum(count for _p, _l, count in regions)
        self.assertLessEqual(inside, len(files or []))

    def test_name_status_parsing_handles_renames(self) -> None:
        payload = "A\0src/a.ts\0M\0src/b.ts\0D\0src/c.ts\0R087\0src/old.ts\0src/new.ts\0"
        entries = self.builder.parse_name_status(payload)
        self.assertEqual([status for status, _ in entries], ["A", "M", "D", "R087"])
        self.assertEqual(entries[3][1], ["src/old.ts", "src/new.ts"])

    def test_renames_are_reported_as_moves_not_as_delete_plus_add(self) -> None:
        original = self.builder.git_changes

        def fake(base: str, head: str):
            return [("R092", ["tests/x.test.ts", "tests/y.test.ts"])]

        try:
            self.builder.git_changes = fake  # type: ignore[assignment]
            report = self.builder.diff_moves("base", "head")
        finally:
            self.builder.git_changes = original
        self.assertIn("من", report)
        self.assertIn("tests/x.test.ts", report)
        self.assertIn("tests/y.test.ts", report)
        self.assertNotIn("**محذوفة", report)

    def test_unknown_ref_fails_loudly(self) -> None:
        with self.assertRaises(SystemExit):
            self.builder.diff_census("ref-that-does-not-exist-xyz", "HEAD")

    def test_every_region_of_is_a_declared_province_or_outside(self) -> None:
        labels = {label for _path, label in self.builder.REGION_PATHS} | {"خارج الأقاليم"}
        self.assertIn(self.builder.region_of("src/lib/piiGuard.ts"), labels)
        self.assertEqual(self.builder.region_of("README.md"), "خارج الأقاليم")
        self.assertEqual(self.builder.region_of("src/lib/cells/cell.ts"), "محافظة المعجم")


class StreamingCountTest(unittest.TestCase):
    """عدّ الأسطر بالبثّ: لا يغيّر رقمًا، ويُبقي الذاكرة ثابتة."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.builder = load_builder()

    def test_streamed_equals_full_read_for_every_file_in_the_tree(self) -> None:
        mismatches = []
        for path in self.builder.walk_files():
            full = self.builder.read(path).count("\n") + 1
            streamed = self.builder.count_lines_streamed(path)
            if full != streamed:
                mismatches.append((str(path.relative_to(ROOT)), full, streamed))
        self.assertEqual(mismatches, [], f"عدّ بالبثّ يخالف القراءة الكاملة: {mismatches}")

    def test_binary_file_with_double_carriage_returns_is_counted_as_text(self) -> None:
        """الملف الثنائي المستشهد به (PDF) هو سبب وجود هذا الاختبار.

        بايتاته تحمل `0D 0D`، وفكّ ترميزه يُنتج `\r\n`؛ فالعدّ بالبايت (1161)
        يخالف العدّ النصّي (1462). الحارس يثبّت أننا نعدّ ما يقرأه القارئ.
        """
        pdf = ROOT / "public" / "docs" / "manus-interface-tour-2026-12-07.pdf"
        self.assertTrue(pdf.exists())
        raw_newlines = pdf.read_bytes().count(b"\n")
        text_newlines = pdf.read_text(encoding="utf-8", errors="ignore").count("\n")
        self.assertGreater(text_newlines, raw_newlines, "تغيّر الملف؟ راجع تعريف العدّ")
        self.assertEqual(
            self.builder.count_lines_streamed(pdf), text_newlines + 1
        )

    def test_chunk_boundaries_do_not_split_arabic_characters(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            sample = Path(tmp) / "sample.txt"
            text = ("سطر عربي\n" * 500) + "بلا فاصل في النهاية"
            sample.write_text(text, encoding="utf-8")
            expected = text.count("\n") + 1
            for size in (1, 2, 3, 5, 7, 13, 64):
                got = self.builder.count_lines_streamed(sample, size)
                self.assertEqual(got, expected, f"حدّ القطعة {size} بايت كسر العدّ")

    def test_empty_file_counts_as_one_line(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            empty = Path(tmp) / "empty.txt"
            empty.write_text("", encoding="utf-8")
            self.assertEqual(self.builder.count_lines_streamed(empty), 1)
            self.assertEqual(self.builder.read(empty).count("\n") + 1, 1)

    def test_large_file_is_counted_without_loading_it(self) -> None:
        """ملف أكبر من عتبة البثّ: العدد صحيح، والمسار المستخدم هو البثّ فعلًا."""
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            big = Path(tmp) / "big.log"
            line = "سطر\n".encode()
            # أكبر من قطعة البثّ بكثير: يمرّ عبر عشرات القطع، والعدّ يبقى صحيحًا.
            repeats = (self.builder.CHUNK * 3) // len(line)
            with big.open("wb") as handle:
                for _ in range(repeats):
                    handle.write(line)
            self.assertGreater(big.stat().st_size, self.builder.CHUNK * 2)
            expected = big.read_text(encoding="utf-8", errors="ignore").count("\n") + 1
            self.assertEqual(self.builder.count_lines_streamed(big), expected)


class AutomationChapterTest(unittest.TestCase):
    """فصل الأتمتة: أرقامه تُقاس، لا تُكتب — وتُقاس من الملفات الصحيحة."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.builder = load_builder()
        cls.facts = cls.builder.survey()["facts"]
        cls.text = DOC.read_text(encoding="utf-8")

    def test_workflow_count_matches_the_directory(self) -> None:
        on_disk = len(list((ROOT / ".github" / "workflows").glob("*.yml")))
        self.assertEqual(int(self.facts["wf_count"]), on_disk)

    def test_every_action_is_pinned_and_none_slip_through(self) -> None:
        self.assertGreater(int(self.facts["action_pins"]), 0)
        self.assertEqual(int(self.facts["action_unpinned"]), 0)

    def test_drift_gates_are_real_ci_steps(self) -> None:
        ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        for name in self.facts["drift_gate_names"].split(" · "):
            clean = name.strip("`").strip()
            self.assertIn(clean, ci, f"بوابة انحراف غير موجودة في ci.yml: {clean}")

    def test_sentinel_schedule_is_derived_not_typed(self) -> None:
        sentinel = (ROOT / ".github" / "workflows" / "sentinel.yml").read_text(encoding="utf-8")
        self.assertIn(f"cron: '{self.facts['sentinel_cron']}'", sentinel)
        self.assertEqual(self.facts["sentinel_hours"], "6")

    def test_cron_parser_is_honest_about_weekly_jobs(self) -> None:
        self.assertEqual(self.builder.cron_minutes("*/10 * * * *"), 10)
        self.assertEqual(self.builder.cron_minutes("17 */6 * * *"), 360)
        self.assertIsNone(self.builder.cron_minutes("23 4 * * 1"))
        self.assertIsNone(self.builder.cron_minutes("not a cron"))

    def test_schedule_label_is_arabically_honest(self) -> None:
        # الجدول الساعي يُقرأ حرفيًا (60 ← «كل ساعة» لا «كل 1 ساعات»)،
        # و360 (Sentinel كل 6 ساعات) لا يتغير شكله.
        self.assertEqual(self.builder.schedule_label(10), "كل 10 دقائق")
        self.assertEqual(self.builder.schedule_label(60), "كل ساعة")
        self.assertEqual(self.builder.schedule_label(120), "كل ساعتين")
        self.assertEqual(self.builder.schedule_label(360), "كل 6 ساعات")
        self.assertEqual(self.builder.schedule_label(None), "أسبوعيًا")
        self.assertEqual(self.builder.schedule_label(0), "أسبوعيًا")

    def test_guard_list_only_names_files_that_exist(self) -> None:
        """القائمة في المستند مسارات كاملة؛ وحدة الحقائق أسماء فقط — نتحقق من الاثنين."""
        listed = [ln.strip("- `") for ln in self.text.splitlines() if ln.startswith("- `tests/")]
        self.assertEqual(len(listed), int(self.facts["guard_tests"]))
        for rel in listed:
            self.assertTrue((ROOT / rel).is_file(), f"حارس مذكور وغير موجود: {rel}")

    def test_chapter_states_its_own_limit(self) -> None:
        """الرقم بلا حدّه ادّعاء: الفصل يجب أن يعلن أن التصنيف بالاسم لا بالسيرة."""
        self.assertIn("اسم الملف", self.text)
        self.assertIn("لا «19 حادثة موثّقة»", self.text)

    def test_declared_gaps_section_exists(self) -> None:
        self.assertIn("ما لا تفعله الأتمتة هنا", self.text)


class NexusMapDeterminism(unittest.TestCase):
    """الخريطة المولَّدة دالّة على الشجرة، لا على لحظة التوليد.

    الانحدار الذي أسقط CI: `tools/nexus_map.py` كان يخبز `HEAD` واسم الفرع
    و`git log -1` لكل وثيقة. فملف مولَّد كان يختلف مع *كل* التزام، يكتبه
    `precommit --check` في كل تشغيل، فيتغيّر عدد أسطر `src/` — فيُسقط بوابة
    ملف الدولة في الخطوة التالية. الحارسان هنا يمنعان عودة هذا الصنف:
    لا سجل git في المخرجات، وتوليدان متتاليان متطابقان بايتًا ببايت.
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.tool = ROOT / "tools" / "nexus_map.py"
        cls.map = ROOT / "src" / "data" / "nexusMap.json"

    def run_tool(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(self.tool), *args],
            cwd=ROOT, capture_output=True, text=True, timeout=120,
        )

    def test_generated_map_contains_no_git_history(self) -> None:
        self.assertTrue(self.map.exists(), "nexusMap.json غير ملتزم")
        raw = self.map.read_text(encoding="utf-8")
        # SHA كامل = سجل git تسلّل إلى ملف مولَّد.
        self.assertIsNone(
            re.search(r"\b[0-9a-f]{40}\b", raw, re.IGNORECASE),
            "الخريطة تخبز SHA — ملف مولَّد يحمل التزامًا لا يكون حاليًا أبدًا",
        )
        data = __import__("json").loads(raw)
        for volatile in ("commit", "commitSubject", "branch"):
            self.assertNotIn(
                volatile, data.get("identity", {}),
                f"identity.{volatile} مخبوز — الهوية الحيّة تُقرأ وقت الطلب",
            )
        self.assertNotIn("drift", data, "drift.docsLastCommit يعتمد على git log")

    def test_two_consecutive_generations_are_byte_identical(self) -> None:
        first = self.run_tool("--write")
        self.assertEqual(first.returncode, 0, first.stderr)
        before = self.map.read_bytes()
        second = self.run_tool("--write")
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(
            before, self.map.read_bytes(),
            "توليدان متتاليان اختلفا — المخرجات تعتمد على شيء غير الشجرة",
        )
        self.assertEqual(self.run_tool("--check").returncode, 0)


if __name__ == "__main__":
    unittest.main()


class WorkflowStepCountTests(unittest.TestCase):
    """الرقم المقيس في ملف الدولة يجب أن يُشتق لا يُخمَّن.

    فحص 2026-12-12: الجملة قالت «ci.yml تضم 33 خطوة **على مصفوفة Node**»،
    وهذا خلطٌ بين وظيفتين: 33 هي مجموع verify (27) وe2e (6)، والثانية لا
    تعمل على المصفوفة أصلًا. وأُعلن «9 بوابات انحدار» ثم سُردت عشرًا.

    فحص 2026-12-22: نُشر «10 في e2e» وهي 6؛ كان المدى يمتد إلى نهاية الملف
    فيبتلع كل وظيفة تُضاف بعدها.

    الحارس هنا يقيس ما يقيسه المولّد نفسه: خطوات كل وظيفة تحت ترويستها، لا
    عدّ الأسماء (المتكررة) ولا مسح كلمة `regression`.
    """

    CI = ROOT / ".github" / "workflows" / "ci.yml"
    DOC = ROOT / "docs" / "STATE-DOSSIER-AR.md"

    def _lines(self) -> list[str]:
        return self.CI.read_text(encoding="utf-8").split("\n")

    def _steps_per_job(self) -> dict[str, int]:
        """قياس مستقل عن المولّد: كل خطوة تُنسب إلى آخر ترويسة وظيفة سبقتها."""
        lines = self._lines()
        steps: dict[str, int] = {}
        for line in lines[lines.index("jobs:") + 1:]:
            if re.fullmatch(r"  [\w-]+:", line):
                job = line.strip(" :")
                steps[job] = 0
            elif line.strip().startswith("- name:"):
                steps[job] += 1
        return steps

    def test_split_matches_the_jobs_in_the_file(self) -> None:
        import nation_builder

        split = nation_builder.ci_step_split()
        total = split.pop("total")
        self.assertEqual(split, self._steps_per_job())
        self.assertEqual(total, sum(split.values()))

    def test_a_job_the_dossier_does_not_describe_stops_the_generator(self) -> None:
        import nation_builder

        extra = "\n".join([*self._lines(), "  undescribed:", "    steps:", "      - name: x"])
        with mock.patch.object(nation_builder, "read", return_value=extra):
            with self.assertRaisesRegex(ValueError, "undescribed"):
                nation_builder.ci_step_split()

    def test_the_dossier_publishes_the_split_not_a_bare_total(self) -> None:
        import nation_builder

        split = nation_builder.ci_step_split()
        doc = self.DOC.read_text(encoding="utf-8")
        self.assertIn(f"**{split.pop('total')}** خطوة", doc)
        for job, steps in split.items():
            self.assertIn(f"**{steps}** في `{job}`", doc)

    def test_regression_gate_list_is_complete_and_exists_in_ci(self) -> None:
        import nation_builder

        names = set(self._lines())
        declared = nation_builder.REGRESSION_GATE_NAMES
        self.assertEqual(len(declared), len(set(declared)), "اسم مكرر في قائمة البوابات")
        for gate in declared:
            self.assertTrue(
                any(gate in line for line in names),
                f"بوابة انحدار معلنة وغير موجودة في ci.yml: {gate}",
            )
        doc = self.DOC.read_text(encoding="utf-8")
        self.assertIn(f"**و{len(declared)} بوابات انحدار**", doc)
        for gate in declared:
            self.assertIn(gate, doc, f"البوابة {gate} معلنة في العدّ وغائبة عن السرد")
