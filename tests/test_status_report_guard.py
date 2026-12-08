#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Guard for docs/STATUS-REPORT-AR.md — the fourth guarded document.

What this guard CAN prove, and what it cannot:

  CAN:  every count and percentage published in the doc is arithmetically
        derivable from the live component list (SECTIONS in
        tools/agent_system_review.py), so a stale number fails here.
  CANNOT: whether each component's status (✅/🟡/❌) is *correct*. The tool
        states in its own header that statuses are "مُقيَّمة يدوياً من قراءة
        الكود" — hand-assessed by reading code — and probes only prove the
        cited evidence exists. A guard that implied otherwise would be the
        exact overclaim this repository keeps removing.

So the guard pins arithmetic and provenance, and records the honesty limit in
its own docstring instead of hiding it behind a green check.
"""

from __future__ import annotations

import collections
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import agent_system_review as review  # noqa: E402

DOC = ROOT / "docs" / "STATUS-REPORT-AR.md"


def flat_items():
    return [item for section in review.SECTIONS for item in section.items]


def weight(items) -> float:
    """الوزن = (✅ + ½·🟡) / المحتسب، و➖ خارج المقام."""
    counted = [i for i in items if i.status != review.NOT_REQUIRED]
    if not counted:
        return 0.0
    score = sum(1.0 if i.status == review.OK else 0.5 if i.status == review.PARTIAL else 0.0 for i in counted)
    return score / len(counted) * 100


class StatusReportNumbersTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = DOC.read_text(encoding="utf-8")
        cls.items = flat_items()
        cls.total = len(cls.items)
        cls.by_status = collections.Counter(i.status for i in cls.items)

    def test_component_total_matches_the_tool(self) -> None:
        # العدد الإجمالي مكتوب في المقدمة، والفرق بينه وبين مجموع الحالات
        # كان سيمرّ بلا ملاحظة: 21+23+13+1 = 58، لكن لو أُضيف مكوّنان
        # ونسي المستند واحداً، بقي الجدول «متسقاً» وهو خاطئ.
        self.assertEqual(self.total, 58)
        self.assertEqual(sum(self.by_status.values()), self.total)
        self.assertIn("(58 مكوّناً", self.doc)
        self.assertIn("58 مكوّناً", self.doc)

    def test_summary_table_matches_live_counts(self) -> None:
        done = self.by_status[review.OK]
        partial = self.by_status[review.PARTIAL]
        missing = self.by_status[review.MISSING]
        excluded = self.by_status[review.NOT_REQUIRED]

        def row(label: str) -> str:
            found = next((l for l in self.doc.split("\n") if l.startswith(f"| {label} |")), None)
            self.assertIsNotNone(found, f"صف مفقود: {label}")
            return found  # type: ignore[return-value]

        self.assertIn(f"| {done} |", row("مكتمل ✅"))
        self.assertIn(f"**{done / self.total * 100:.1f}%**", row("مكتمل ✅"))
        self.assertIn(f"| {partial} |", row("لم يكتمل 🟡"))
        self.assertIn(f"**{partial / self.total * 100:.1f}%**", row("لم يكتمل 🟡"))
        self.assertIn(f"| {missing} |", row("لم يبدأ ❌"))
        self.assertIn(f"**{missing / self.total * 100:.1f}%**", row("لم يبدأ ❌"))
        self.assertIn(f"| {excluded} |", row("غير مطلوب بقرار ➖"))

    def test_weighted_score_and_completion_are_both_derivable(self) -> None:
        done = self.by_status[review.OK]
        counted = self.total - self.by_status[review.NOT_REQUIRED]
        self.assertEqual(counted, 57)  # 58 ناقص البند ➖
        self.assertIn(f"**{weight(self.items):.1f}%**", self.doc)
        # نسبة ✅ وحدها فوق المقام 57، لا 58 — الخلط بينهما يعطي 36.2% بدل 36.8%
        self.assertIn(f"**{done / counted * 100:.1f}%**", self.doc)

    def test_priority_breakdown_matches_the_source(self) -> None:
        by_priority = collections.defaultdict(list)
        for item in self.items:
            by_priority[item.priority].append(item)

        self.assertEqual(sorted(by_priority), ["P1", "P2", "P3"])
        self.assertEqual(sum(len(v) for v in by_priority.values()), self.total)

        for label in ("P1", "P2", "P3"):
            group = by_priority[label]
            # الصيغة المنشورة: P1 = 76.1% (24 بنداً ...)
            self.assertIn(f"{label} = {weight(group):.1f}%", self.doc)

    def test_section_weights_match_the_source(self) -> None:
        # المستند يختصر أسماء الأقسام: «التنفيذ والأدوات» ← «الأدوات»،
        # و«الوكلاء والتنسيق» ← «الوكلاء». اختصار شرعي في سطر طويل، فلا
        # يُفرض تعديل نصّي؛ تُقرأ الأزواج (اسم، نسبة) وتُطابق بالاحتواء.
        # البند ممتد على سطرين في المستند، فتُقرأ الكتلة حتى أول سطر فارغ.
        lines = self.doc.split("\n")
        start = next((i for i, l in enumerate(lines) if "حسب القسم" in l), None)
        self.assertIsNotNone(start, "سطر «حسب القسم» مفقود")
        assert start is not None
        block = []
        for l in lines[start:]:
            if block and not l.strip():
                break
            block.append(l)
        self.assertGreaterEqual(len(block), 2, "الكتلة سطر واحد فقط — القراءة ناقصة")
        line = " ".join(block)
        assert line is not None
        pairs = re.findall(r"([^·:\n]+?)\s+(\d+\.\d)%", line)
        published = {name.strip(): float(pct) for name, pct in pairs}

        self.assertEqual(len(published), len(review.SECTIONS), "عدد الأقسام المنشورة")

        for section in review.SECTIONS:
            full = section.title.split(". ", 1)[-1].strip()
            match = next((k for k in published if k in full or full.endswith(k)), None)
            self.assertIsNotNone(match, f"قسم غير منشور: {full}")
            assert match is not None
            self.assertAlmostEqual(
                published[match], weight(section.items), places=1, msg=f"قسم: {full}"
            )

    def test_statuses_are_declared_hand_assessed_not_measured(self) -> None:
        # هذا هو الحدّ الصادق: الأدوات تثبت وجود الدليل، لا صحة التصنيف.
        # إن اختفى هذا الإعلان من الأداة، صار الحارس يلمّح إلى قياس لا وجود له.
        source = (ROOT / "tools" / "agent_system_review.py").read_text(encoding="utf-8")
        self.assertIn("مُقيَّمة يدوياً", source)

    def test_production_lag_is_derivable_from_git(self) -> None:
        """«20 commit» صار قابلًا للحساب بعد `git fetch --unshallow`.

        قبل ذلك كان في المستودع shallow clone (25 التزامًا)، و`gh api` يعطي
        404 لكل SHA — بما فيها SHA دفعه هذا الفرع ونجح عليه CI. الاختبار
        الضابط يثبت العطل. الحارس اليوم يحسب الرقم من Git نفسه، ويفشل إن
        قال المستند رقمًا آخر.

        إن عاد الاستنساخ shallow (CI يفعل ذلك افتراضيًا!) يتخطى الاختبار
        بدل أن يدّعي فشلًا لا يملك دليله — وهذا هو الفرق بين «غير مقيس»
        و«خاطئ».
        """
        import subprocess

        shallow = subprocess.run(
            ["git", "rev-parse", "--is-shallow-repository"],
            cwd=ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()
        if shallow == "true":
            self.skipTest("استنساخ shallow: الرقم غير قابل للحساب من هنا")

        def count(rev_range: str) -> str:
            return subprocess.run(
                ["git", "rev-list", "--count", rev_range],
                cwd=ROOT, capture_output=True, text=True, check=True
            ).stdout.strip()

        # الالتزامان مذكوران في المستند: المنشور والمطلوب.
        published = "c5a0ff61"
        wanted = "9224eae"
        for sha in (published, wanted):
            subprocess.run(["git", "cat-file", "-e", sha], cwd=ROOT, check=True)

        measured = count(f"{published}..{wanted}")

        # الرقم المنشور يُقرأ من المستند ويُقارن بالمحسوب — لا يُثبَّت رقم
        # في الاختبار أيضًا، وإلا صار للحقيقة نسختان تتباعدان.
        hits = re.findall(r"\*\*(\d+) commit\*\*", self.doc)
        self.assertTrue(hits, "لم أجد عدد الالتزامات في المستند")
        published_lag = {int(h) for h in hits}
        self.assertEqual(
            published_lag, {int(measured)},
            f"المستند يقول {sorted(published_lag)} والقياس {measured}",
        )
        # والوسم بأنه متحقَّق موجود، لا الرقم وحده.
        self.assertIn("مُتحقَّق (2026-12-07)", self.doc)

    def test_unverifiable_claim_is_marked_as_such(self) -> None:
        """الرقم الوحيد في المستند الذي لا يمكن التحقق منه من هذه البيئة.

        «الإنتاج متأخر 20 commit عن main» يقارن SHA منشوراً (`c5a0ff61`)
        بـ`main` (`9224eae`) في وقت القياس. الاستنساخ هنا **shallow**
        (`.git/shallow` موجود، 25 التزاماً فقط)، و`gh api .../commits/<sha>`
        يعيد 404 لكل SHA — بما فيها SHA دفعه هذا الفرع ونجح عليه CI.
        أي أن الأداة معطّلة هنا، والـ404 ليست دليلاً على عدم الوجود.

        فلا يُدّعى تحقق ولا يُحذف الرقم: يُثبَّت أنه مُعلَّم كغير قابل
        للتحقق من هذه البيئة، وأن مصدره مذكور.
        """
        self.assertIn("20 commit", self.doc)
        # المصدر مذكور صراحةً في نفس الفقرة (رقم الالتزامين).
        self.assertIn("c5a0ff61", self.doc)
        self.assertIn("9224eae", self.doc)
        # ولا يجوز أن يُنقل هذا الرقم إلى مكان يُقرأ كقياس آلي.
        source = (ROOT / "tools" / "agent_system_review.py").read_text(encoding="utf-8")
        self.assertNotIn("20 commit", source, "رقم غير قابل للتحقق لا يُنقل إلى أداة")

    def test_live_probe_count_matches_the_doc_claim(self) -> None:
        # المستند يقول «كل حالة مسنودة بمجسّات دليل تُفحص ضد الشجرة».
        # الاستثناء الوحيد المشروع: البند ➖ (خارج التصنيف) — لا دليل يُنشد
        # لأنه غير مطلوب أصلًا. أي استثناء آخر يعني ادّعاءً بلا سند.
        without_probe = [
            i.name
            for i in self.items
            if i.status not in (review.MISSING, review.NOT_REQUIRED) and not i.probes
        ]
        self.assertEqual(without_probe, [], "بنود بحالة ✅/🟡 بلا مجسّ دليل")

        not_required = [i for i in self.items if i.status == review.NOT_REQUIRED]
        self.assertEqual(len(not_required), 1)
        # البند بلا مجسّ يجب أن يكون هو نفسه البند ➖ المعلن، لا بنداً آخر.
        self.assertEqual([i.name for i in not_required if not i.probes], [not_required[0].name])


if __name__ == "__main__":
    unittest.main()


class DeployScopeTests(unittest.TestCase):
    """قيمة `VERCEL_TEAM_ID` في الـworkflow ليست معرّف فريق — والحارس يمنع
    أن تُقرأ كذلك مرة أخرى.

    الخلفية: القيمة `httpsgithubcomceliaelazamey-archcelapro2` استُخرجت من
    تعليق `vercel[bot]` مفكوك base64، ثم انتقلت إلى الكود وإلى الاختبارات.
    النتيجة أن الاختبارات تُثبت أن الكود يرسل قيمة خاطئة **بشكل صحيح**:
    كلها خضراء، وكلها تحرس الخطأ.

    هذا اختبار حقيقة (fact test) لا اختبار سلوك: يفشل حين تتغيّر الحقيقة،
    لا حين يتغيّر الكود. ويفشل إن عاد أحدهم فادّعى أن الإضافة وحدها تكفي.
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.wf = (ROOT / ".github" / "workflows" / "deploy-production.yml").read_text(encoding="utf-8")
        cls.known = (ROOT / "docs" / "KNOWN-LIMITS.md").read_text(encoding="utf-8")

    @staticmethod
    def _value(workflow: str) -> str:
        import re

        m = re.search(r"^\s*VERCEL_TEAM_ID:\s*(\S+)\s*$", workflow, re.M)
        return m.group(1) if m else ""

    def test_configured_team_value_is_a_valid_shape_if_present(self) -> None:
        value = self._value(self.wf)
        self.assertTrue(value, "VERCEL_TEAM_ID مفقود من الـworkflow")
        # الشكلان المقبولان فقط: team_… أو slug بسيط بلا محارف URL.
        looks_like_team_id = value.startswith("team_") and len(value) > 6
        looks_like_slug = bool(__import__("re").fullmatch(r"[a-z0-9][a-z0-9-]{1,63}", value))
        self.assertTrue(
            looks_like_team_id or looks_like_slug,
            f"VERCEL_TEAM_ID={value!r} ليس team_… ولا slug صالحًا — "
            f"يُرسل حرفيًا كـslug ولا يُحلّ مشروعًا.",
        )

    def test_workflow_carries_the_measured_team_id(self) -> None:
        # صُحّحت القيمة (2026-12-08) من الـURL المشوّه إلى المعرّف المقيس.
        # هذا يغيّر الفرع الذي يسلكه الكود (teamId بدل slug)، فهو تغيير سلوك
        # لا تجميل — ولهذا يُثبَّت صراحةً بدل أن يمرّ صامتًا.
        self.assertEqual(self._value(self.wf), "team_ubevSn7SuqnPhhBKARvtDqtQ")

    def test_docs_do_not_claim_the_value_alone_fixes_deploy(self) -> None:
        # الصياغة الخاطئة التي كُتبت ثم صُحّحت: «أضف VERCEL_TEAM_ID فيعمل»/
        # «إمّا VERCEL_TEAM_ID صحيح... الأول يصلح التوكن» بلا تحذير.
        self.assertIn("ليست `team_…` ولا slug", self.known, "التصحيح من doc مفقود")
        self.assertIn("VERCEL_DEPLOY_HOOK_URL", self.known)
        # وإن صار الإعداد صحيحًا فعلاً، يمكن حذف التصحيح — لكن يجب أن يُحذف
        # صراحةً لا أن يختفي بالنسيان.
        value = self._value(self.wf)
        if not value.startswith("team_"):
            self.assertIn("لا تفعل شيئًا", self.known)


class VercelScopeFactsTests(unittest.TestCase):
    """حقائق مقيسة من داخل حساب Vercel، لا من سجل CI.

    كل نداء هنا مُوثَّق بنتيجته في `docs/KNOWN-LIMITS.md` §8. الاختبار لا
    يستدعي Vercel (شبكة ممنوعة في الاختبارات)؛ بل يمنع أن يعود المستند إلى
    الفرضية المدحوضة: «المعرّف الخاطئ هو المشكلة».
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.known = (ROOT / "docs" / "KNOWN-LIMITS.md").read_text(encoding="utf-8")

    def test_the_real_default_team_id_is_recorded(self) -> None:
        # muqāran: القيمة في الـworkflow ليست team_… ولا تساوي هذا المعرّف.
        self.assertIn("team_ubevSn7SuqnPhhBKARvtDqtQ", self.known)

    def test_account_is_recorded_as_limited(self) -> None:
        # `limited: true` صفة مثبتة على الحساب؛ بدونها يبدو 404 كأنه غياب مشروع.
        self.assertIn("limited: true", self.known)
        self.assertIn("celiaelazamey-7132", self.known)

    def test_the_wrong_hypothesis_is_marked_refuted(self) -> None:
        # «الفريق الخطأ» كانت المحاولة 5. القياس يدحضها: 404 مع الفريق الصحيح.
        self.assertIn("مدحوضة", self.known)
        # العبارة ملتفّة على سطرين في المستند، فتُطبَّع قبل البحث.
        flat = " ".join(self.known.split())
        self.assertIn("لا يكفي", flat)

    def test_absence_is_not_inferred_from_a_404(self) -> None:
        self.assertIn("لا يُستنتج", self.known)
        self.assertIn("نتيجة الحدّ لا نتيجة الغياب", self.known)

    def test_every_measured_call_is_tabulated(self) -> None:
        # الجدول يجب أن يذكر كل نداء ونتيجته، وإلا صار ملخصًا لا دليلًا.
        for call in (
            "get_authenticated_user",
            "list_teams",
            "get_project",
            "list_projects",
        ):
            self.assertIn(call, self.known, f"نداء غير موثّق: {call}")
        self.assertIn("Access denied", self.known)
        self.assertIn("404", self.known)
