#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 04 — القوانين الأربعة تُفحص كودًا (09:04 القوانين الأربعة).

القوانين الأربعة التي جمعتها الحلقة من إجماع الأساطير:
البساطة، التعلم بالبناء، الاختبار والتحقق، الكود المقروء للبشر.
هذا المختبر يأخذها حرفيًا: كودُ عينة رديء وكودُ عينة سليم، وفحص
آلي لكل قانون ممكنٍ فحصه:

  1. البساطة: طول الدالة وتفرعاتها ضمن ميزانية معلنة (AST).
  2. الاختبار والتحقق: اختبارات مرافقة تُنفَّذ فعلًا وتنجح.
  3. القراءة للبشر: توثيق (docstring) وأسماء واضحة لكل دالة.
  4. التعلم بالبناء: غير قابل للفحص الآلي — والمختبر يعلن ذلك صراحة
     بدل أن يختلق عدّادًا. هذا القانون يُثبَّت بالممارسة لا بالأداة.

(علامة التحقق: LEGEND_LAW_LAB04_FOUR_LAWS)
(اختبارات unittest: tests/test_legend_laws_labs.py)
"""

from __future__ import annotations

import ast

MAX_FUNCTION_LINES = 15
MAX_BRANCHES = 3
MIN_NAME_LEN = 3

BAD_CODE = '''
def f(x):
    r = 0
    if x < 0:
        r = r - 1
    elif x < 10:
        r = r + x
    else:
        r = r + 10
    for i in range(x):
        if i % 2 == 0:
            r = r + i
        else:
            r = r - i
    while r > 100:
        r = r - 7
    if x > 5:
        r = r * 2
    return r
'''
BAD_TESTS = ""  # بلا اختبارات مرافقة — كما في الكود الرديء عادة

GOOD_CODE = '''
def clamp_score(score: int) -> int:
    """Score clamped into the 0..100 band humans grade on."""
    if score < 0:
        return 0
    if score > 100:
        return 100
    return score


def grade_for(score: int) -> str:
    """Letter grade for a score, after clamping."""
    value = clamp_score(score)
    if value >= 90:
        return "A"
    if value >= 60:
        return "B"
    return "C"
'''

GOOD_TESTS = '''
assert clamp_score(-5) == 0
assert clamp_score(42) == 42
assert clamp_score(150) == 100
assert grade_for(95) == "A"
assert grade_for(59) == "C"
'''


def _functions(code: str) -> list[ast.FunctionDef]:
    tree = ast.parse(code)
    return [node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef)]


def _branch_count(func: ast.FunctionDef) -> int:
    return sum(
        1 for node in ast.walk(func)
        if isinstance(node, (ast.If, ast.For, ast.While))
    )


def law1_simplicity(code: str) -> bool:
    """كل دالة قصيرة ومتفرعة قليلًا — البساطة ميزانية معلنة لا ذوق."""
    for func in _functions(code):
        span = func.end_lineno - func.lineno + 1 if func.end_lineno else 0
        if span > MAX_FUNCTION_LINES or _branch_count(func) > MAX_BRANCHES:
            return False
    return True


def law4_readable(code: str) -> bool:
    """توثيق وأسماء واضحة: الكود يُقرأ قبل أن يُنفَّذ."""
    for func in _functions(code):
        if len(func.name) < MIN_NAME_LEN:
            return False
        if not ast.get_docstring(func):
            return False
    return True


def law3_tested(code: str, tests: str) -> bool:
    """اختبارات موجودة وتجتاز فعلًا — لا «يجب أن تكون هناك اختبارات»."""
    if not tests.strip():
        return False
    namespace: dict[str, object] = {}
    try:
        exec(code, namespace)
        exec(tests, namespace)
    except Exception:
        return False
    return True


def law2_building() -> dict[str, object]:
    """القانون الذي لا تملك الأداة فحصه — يُعلَن ولا يُختلق له عدّاد."""
    return {
        "checkable": False,
        "reason_ar": "التعلم بالبناء فعلُ ممارسة: يُثبَت بمشروع يعمل ويُختَبر، لا بعدّاد أسطر",
    }


def assess(code: str, tests: str) -> dict[str, bool]:
    return {
        "البساطة": law1_simplicity(code),
        "الاختبار والتحقق": law3_tested(code, tests),
        "الكود المقروء للبشر": law4_readable(code),
        "التعلم بالبناء": False,  # غير قابل للفحص الآلي — انظر law2_building
    }


def main() -> None:
    print("المختبر 04 — القوانين الأربعة على كود عينة (09:04)")
    for label, code, tests in (
        ("كود رديء", BAD_CODE, BAD_TESTS),
        ("كود سليم", GOOD_CODE, GOOD_TESTS),
    ):
        result = assess(code, tests)
        print(f"  {label}:")
        for law, passed in result.items():
            mark = "✓" if passed else "✗"
            extra = "" if law != "التعلم بالبناء" else " (غير قابل للفحص الآلي هنا)"
            print(f"    [{mark}] {law}{extra}")
    print(f"  ملاحظة القانون الثاني: {law2_building()['reason_ar']}")
    print("الدرس: ثلاثة قوانين تُقاس بالآلة اليوم؛ والرابع يُبنى بالممارسة — صدقًا بلا عدّادات وهمية.")


if __name__ == "__main__":
    main()
