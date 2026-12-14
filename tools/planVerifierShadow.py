#!/usr/bin/env python3
"""سجلّ قياس `planVerifier` في وضع الظل — نمط «ذاكرة تتعلّم من النتيجة»، بلا ذاكرة فعلية.

**المصدر الهندسي:** مستودع `hindsightai/hindsight` (MIT) — **أُخذت الأفكار فقط،
لا سطر كود منسوخ**. راجع `docs/HINDSIGHT-SHADOW-LEDGER-AR.md` لخريطة النقل
ولما لم يُنقل عمدًا. الفكرة المنقولة: «الوكيل لا يكتفي بتذكّر المحادثة، بل يبني
حكمًا مدعومًا بأدلة متراكمة» — مترجمة هنا إلى **سجلّ قياس ملفّي** يرفض إصدار
حكم جاهزية قبل 100 حالة مقيسة.

**العمليات الثلاث (أسماء مقترضة، تنفيذ مستقل وبسيط):**
  - `retain`  : إضافة ملاحظة بحالة متوقّعة/مقيسة ودليلها.
  - `recall`  : استرجاع ملاحظات حالة بعينها.
  - `reflect` : تجميع الأدلة وإصدار **قرار قياس** — لا قرار تنفيذ.

**توجيهات ملزمة (Directives)** من قوانين المالك: لا ترحيل · ظل فقط · بلا علم ·
بلا إنفاذ · بلا تغيير إنتاج. أي غياب أو تبديل فيها = رفض، لا «تحذير».

**ما لا يفعله هذا الملف بحسم:** لا يتصل بشبكة، لا يستدعي نموذجًا، لا يكتب قاعدة،
لا يقرأ أسرارًا، لا يغيّر `planVerifier`، ولا يملك أي سلطة تنفيذ. أعلى ما يصدره
هو `ELIGIBLE_FOR_INDEPENDENT_REVIEW` — أي «يستحق مراجعة مستقلة»، **لا** «جاهز
للتفعيل». التفعيل قرار مالك منفصل (§3.4 من قوانين الهندسة).

الاستخدام: `python3 tools/planVerifierShadow.py --check`
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LEDGER = ROOT / "docs" / "evidence" / "planVerifierShadowLedger.json"

# قواعد صلبة، لا صفات مزاجية: إن خولفت يُرفض الحكم لا يُخفّض ثقته.
DIRECTIVES: tuple[str, ...] = (
    "NO_MIGRATION",
    "SHADOW_ONLY",
    "NO_FLAG",
    "NO_ENFORCEMENT",
    "NO_PRODUCTION_CHANGE",
)

REQUIRED_MEASURED_CASES = 100
MAX_CRITICAL_MISSES = 0
MAX_FALSE_ALARM_RATE = 0.01  # الإنذار الكاذب يجب أن يكون أقل من 1%، لا يساويه.

EXPECTED_VALUES = frozenset({"valid", "invalid"})
OBSERVED_VALUES = frozenset({"valid", "invalid", "unmeasured"})

NOT_MEASURED = "NOT_MEASURED"
BLOCKED_DIRECTIVE = "BLOCKED_BY_DIRECTIVE"
BLOCKED_CRITICAL = "BLOCKED_BY_CRITICAL_MISS"
BLOCKED_FALSE_ALARM = "BLOCKED_BY_FALSE_ALARMS"
ELIGIBLE = "ELIGIBLE_FOR_INDEPENDENT_REVIEW"


class LedgerError(ValueError):
    """السجلّ غير متماسك، أو يعلن حكمًا لا تدعمه أدلته."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise LedgerError(message)


def load_ledger(path: Path | str = DEFAULT_LEDGER) -> dict[str, Any]:
    p = Path(path)
    _require(p.is_file(), f"ledger file not found: {p}")
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise LedgerError(f"ledger is not valid JSON: {exc}") from exc
    _require(isinstance(data, dict), "ledger root must be an object")
    return data


def validate(ledger: dict[str, Any]) -> None:
    """يتحقق من الشكل **ومن صدق كل ملاحظة** قبل أي تجميع."""
    _require(ledger.get("schema") == 1, "schema must be 1")
    _require(isinstance(ledger.get("source"), str) and ledger["source"], "source is required")
    _require(isinstance(ledger.get("inspiredBy"), str) and ledger["inspiredBy"],
             "inspiredBy attribution is required")
    _require(ledger.get("directives") == list(DIRECTIVES),
             "directives must match the owner's laws exactly, in order")

    thresholds = ledger.get("thresholds")
    _require(isinstance(thresholds, dict), "thresholds is required")
    _require(thresholds.get("requiredMeasuredCases") == REQUIRED_MEASURED_CASES,
             "requiredMeasuredCases must stay 100")
    _require(thresholds.get("maxCriticalMisses") == MAX_CRITICAL_MISSES,
             "maxCriticalMisses must stay 0")
    _require(thresholds.get("maxFalseAlarmRate") == MAX_FALSE_ALARM_RATE,
             "maxFalseAlarmRate must stay < 0.01")

    entries = ledger.get("entries")
    _require(isinstance(entries, list), "entries must be a list")
    seen: set[str] = set()
    for i, e in enumerate(entries):
        where = f"entries[{i}]"
        _require(isinstance(e, dict), f"{where} must be an object")
        case_id = e.get("caseId")
        _require(isinstance(case_id, str) and bool(case_id.strip()), f"{where}.caseId is required")
        _require(case_id not in seen, f"duplicate caseId: {case_id}")
        seen.add(case_id)
        _require(e.get("expected") in EXPECTED_VALUES, f"{where}.expected is invalid")
        _require(e.get("observed") in OBSERVED_VALUES, f"{where}.observed is invalid")
        _require(type(e.get("criticalMiss")) is bool, f"{where}.criticalMiss must be bool")
        _require(type(e.get("falseAlarm")) is bool, f"{where}.falseAlarm must be bool")
        _require(isinstance(e.get("source"), str) and e["source"], f"{where}.source is required")
        _require(isinstance(e.get("evidence"), str) and e["evidence"], f"{where}.evidence is required")

        observed = e["observed"]
        measured_at = e.get("measuredAt")
        if observed == "unmeasured":
            # «لم أقس» لا يجوز أن يحمل نتيجة، وإلا صار الغياب دليلًا.
            _require(not e["criticalMiss"], f"{where}: unmeasured entry cannot be a critical miss")
            _require(not e["falseAlarm"], f"{where}: unmeasured entry cannot be a false alarm")
            _require(measured_at is None, f"{where}: unmeasured entry cannot have measuredAt")
        else:
            _require(isinstance(measured_at, str) and bool(measured_at.strip()),
                     f"{where}: measured entry needs measuredAt")
            # تفويت قيد حرج = توقّع invalid لكن سُجّل valid.
            if e["criticalMiss"]:
                _require(e["expected"] == "invalid" and observed == "valid",
                         f"{where}: criticalMiss contradicts expected/observed")
            # إنذار كاذب = توقّع valid لكن سُجّل invalid.
            if e["falseAlarm"]:
                _require(e["expected"] == "valid" and observed == "invalid",
                         f"{where}: falseAlarm contradicts expected/observed")


def retain(ledger: dict[str, Any], entry: dict[str, Any]) -> dict[str, Any]:
    """يضيف ملاحظة ويعيد سجلًّا جديدًا — لا يعدّل المدخل، ولا يكتب ملفًّا."""
    nxt = dict(ledger)
    nxt["entries"] = [*ledger.get("entries", []), entry]
    validate(nxt)
    return nxt


def recall(ledger: dict[str, Any], case_id: str) -> list[dict[str, Any]]:
    validate(ledger)
    return [e for e in ledger["entries"] if e["caseId"] == case_id]


def reflect(ledger: dict[str, Any]) -> dict[str, Any]:
    """يجمّع الأدلة ويصدر **قرار قياس**. لا يصدر أبدًا إذن تفعيل."""
    verdict: dict[str, Any] = {
        "authority": "shadow-only",
        "enforcement": "none",
        "ownerDecisionRequired": True,
    }
    if ledger.get("directives") != list(DIRECTIVES):
        return {**verdict, "status": BLOCKED_DIRECTIVE,
                "reason": "توجيهات المالك غائبة أو مُبدَّلة — لا حكم بلا إطار ملزم"}
    try:
        validate(ledger)
    except LedgerError as exc:
        return {**verdict, "status": BLOCKED_DIRECTIVE, "reason": f"سجلّ غير متماسك: {exc}"}

    measured = [e for e in ledger["entries"] if e["observed"] != "unmeasured"]
    critical = sum(1 for e in measured if e["criticalMiss"])
    false_alarms = sum(1 for e in measured if e["falseAlarm"])
    rate = (false_alarms / len(measured)) if measured else 0.0
    verdict.update({
        "measuredCases": len(measured),
        "requiredMeasuredCases": REQUIRED_MEASURED_CASES,
        "unmeasuredCases": len(ledger["entries"]) - len(measured),
        "criticalMisses": critical,
        "falseAlarms": false_alarms,
        "falseAlarmRate": round(rate, 6),
    })

    if len(measured) < REQUIRED_MEASURED_CASES:
        verdict["status"] = NOT_MEASURED
        verdict["reason"] = f"{len(measured)}/{REQUIRED_MEASURED_CASES} حالة مقيسة — لا حكم قبل اكتمال العيّنة"
    elif critical > MAX_CRITICAL_MISSES:
        verdict["status"] = BLOCKED_CRITICAL
        verdict["reason"] = f"{critical} تفويتًا لقيد حرج — الشرط صفر"
    elif rate >= MAX_FALSE_ALARM_RATE:
        verdict["status"] = BLOCKED_FALSE_ALARM
        verdict["reason"] = f"نسبة الإنذار الكاذب {rate:.2%} — الشرط أقل من 1%"
    else:
        verdict["status"] = ELIGIBLE
        verdict["reason"] = "اكتملت العيّنة والشروط؛ يبقى القرار رهن مراجعة مستقلة ثم موافقة مالك"
    return verdict


def check(path: Path | str = DEFAULT_LEDGER) -> int:
    """بوابة صدق: ترفض سجلًّا يعلن حكمًا لا تدعمه أدلته."""
    ledger = load_ledger(path)
    validate(ledger)
    verdict = reflect(ledger)
    declared = ledger.get("declaredVerdict")
    _require(isinstance(declared, str) and declared, "declaredVerdict is required")
    _require(declared == verdict["status"],
             f"declaredVerdict='{declared}' contradicts measured verdict='{verdict['status']}'")
    print(json.dumps(verdict, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="خطة الظل: سجلّ قياس صادق، بلا إنفاذ")
    parser.add_argument("--ledger", default=str(DEFAULT_LEDGER), help="مسار سجلّ القياس")
    parser.add_argument("--check", action="store_true", help="فحص تماسك السجلّ وصدق حكمه (الافتراضي)")
    args = parser.parse_args(argv)
    try:
        return check(args.ledger)
    except LedgerError as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
