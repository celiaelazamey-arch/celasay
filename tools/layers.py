#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""layers.py — مسبار «طبقات الفهم» كما هي مبنية فعلاً في celasay، لا كما تُوصف.

السؤال الذي يجيب عنه هذا الملف: حين يصل نص عربي إلى Celasay، أي طبقات تلمسه
فعلاً، وما الذي تقرره كل طبقة، وأين تنتهي قدرتها؟

الطبقات المقيسة هنا (كلها حتمية، صفر شبكة، صفر تكلفة):

  L1  التطبيع والتقطيع   src/lib/cells/arabicNormalizer.ts  → tools/arabic_normalizer.py
  L2  الترتيب بالصلة      src/lib/cells/search.ts            → tools/arabic_suite.rank
  L3  تصنيف النية         src/lib/cells/intent.ts            → tools/arabic_suite.detect_intent
  L4  الأرقام والمبالغ    src/lib/cells/numbers.ts           → tools/arabic_suite.parse_spoken_number
  L5  حدود الميزانية      src/lib/agentEngine.ts             ← تُقرأ الثوابت من المصدر مباشرة

طبقة «الاستدلال اللغوي» (أوزان النموذج نفسه) ليست هنا ولا يمكن قياسها محلياً:
هي استدعاء خارجي في `llmTransport.ts`، وكل ما يضمنه المستودع هو *حدود* الطلب
(بصمة السياق، سقف الملفات، مهلة، كاشف حلقات) — ولذلك تُعرض كأرقام حدود لا
كأرقام جودة. أي رقم جودة لهذه الطبقة يجب أن يأتي من `npm run eval:agent`
أو من مزوّد حقيقي، لا من هذا المسبار.

الاستخدام:
  python3 tools/layers.py                # تقرير عربي مقروء
  python3 tools/layers.py --json         # نفس القياسات بصيغة JSON (للاختبارات)
  python3 tools/layers.py --question "…" # جرّب سؤالاً آخر عبر L1–L4

القاعدة المتبعة: لا نجاح صامت. إن غاب ملف مصدر أو ثابت متوقّع، يفشل المسبار
برمز خروج 1 بدل أن يطبع صفراً يبدو كأنه قياس.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_normalizer import normalize_arabic, search_key  # noqa: E402
from arabic_suite import (  # noqa: E402
    detect_intent,
    extract_amount,
    parse_spoken_number,
    rank,
    stem,
    stems,
)

ENGINE_TS = ROOT / "src" / "lib" / "agentEngine.ts"


# ---------------------------------------------------------------------------
# L5: قراءة الثوابت من المصدر — الحدود تُقاس حيث تُعرَّف، لا تُنسخ هنا
# ---------------------------------------------------------------------------


def read_engine_constants(path: Path = ENGINE_TS) -> dict[str, int]:
    """يقرأ كل ثابت رقمي معرّف في agentEngine.ts. يفشل إن غاب ملف أو ثابت."""
    if not path.is_file():
        raise SystemExit(f"LAYERS: source missing: {path.relative_to(ROOT)}")
    text = path.read_text(encoding="utf-8")
    found = {
        m.group(1): int(m.group(2).replace("_", ""))
        for m in re.finditer(
            r"(?:export\s+)?const\s+([A-Z][A-Z0-9_]+)\s*=\s*([\d_]+)\s*;", text
        )
    }
    required = [
        "LOOP_MAX_STEPS",
        "LOOP_BUDGET_MS",
        "MAX_TOOL_RESULT_CHARS",
        "MAX_CONTEXT_FILES",
        "MAX_FILE_CONTEXT_CHARS",
        "MAX_TOTAL_FILE_CONTEXT_CHARS",
    ]
    missing = [name for name in required if name not in found]
    if missing:
        raise SystemExit(f"LAYERS: constants not found in agentEngine.ts: {', '.join(missing)}")
    return {name: found[name] for name in required}


# ---------------------------------------------------------------------------
# L1: التطبيع والتقطيع — كم صيغة كتابية تنهار إلى مفتاح بحث واحد؟
# ---------------------------------------------------------------------------

L1_VARIANTS = [
    # نفس الكلمة بصور كتابية مختلفة (تشكيل، همزات، تطويل، مسافات زائدة)
    "مُحَمَّد",
    "محمد",
    "محمّد",
    "مــحــمــد",
    "  محمد  ",
    # الهمزات على الألف
    "أحمد",
    "احمد",
    "إحمد",
    # التاء المربوطة والياء
    "مدرسة",
    "مدرسه",
    "مصطفى",
    "مصطفي",
    # الأرقام العربية-الهندية مقابل الغربية
    "٢٠٢٧",
    "2027",
]

# ما لا يُوحَّد عمداً (حدّ موثّق في LIMITATIONS.md #7): ؤ و ئ.
L1_DELIBERATE_NON_MERGE = [("مسؤول", "مسوول"), ("عائلة", "عاءله")]


def layer1_normalize() -> dict:
    rows = []
    for raw in L1_VARIANTS:
        rows.append(
            {
                "input": raw,
                "normalized": normalize_arabic(raw),
                "key": search_key(raw),
            }
        )
    keys = {row["key"] for row in rows}
    stem_rows = []
    for word in ["المدرسة", "المدرسين", "وبالمدرسة", "كتاب", "بيت", "hello"]:
        stem_rows.append(
            {"input": word, "normalized": normalize_arabic(word), "stem": stem(normalize_arabic(word))}
        )
    non_merge = [
        {
            "a": a,
            "b": b,
            "key_a": search_key(a),
            "key_b": search_key(b),
            "merged": search_key(a) == search_key(b),
        }
        for a, b in L1_DELIBERATE_NON_MERGE
    ]
    # الحتمية وعدم التغيير عند إعادة التطبيق (idempotent) — شرط كل طبقة فوقها.
    idempotent = all(normalize_arabic(normalize_arabic(r)) == normalize_arabic(r) for r in L1_VARIANTS)
    return {
        "layer": "L1",
        "name": "normalize+tokenize",
        "source": "src/lib/cells/arabicNormalizer.ts",
        "variants": len(rows),
        "distinct_keys": len(keys),
        "idempotent": idempotent,
        "rows": rows,
        "stems": stem_rows,
        "deliberate_non_merge": non_merge,
        "limit": "ؤ/ئ لا تُوحَّد عمداً (LIMITATIONS.md #7)؛ الجذع خفيف ويخطئ (بند 4).",
    }


# ---------------------------------------------------------------------------
# L2: الترتيب بالصلة — «الانتباه» هنا معجمي حتمي، لا انتباه عصبي
# ---------------------------------------------------------------------------

L2_ITEMS = [
    "مدرسة النور",
    "المدرسين الجدد",
    "مطعم الفردوس",
    "Mohamed Ali",
    "school bus",
]


def layer2_rank() -> dict:
    probes = {}
    for query in ["مدرسة", "مدرسه", "مدرس", "SCHOOL", "فردوس", ""]:
        hits = rank(L2_ITEMS, query)
        probes[query] = {
            "order": [hit["index"] for hit in hits],
            "scores": [round(hit["score"], 3) for hit in hits],
            "top": L2_ITEMS[hits[0]["index"]] if hits else None,
        }
    # الحتمية: نفس المدخلات ⇒ نفس المخرجات حرفياً في كل تشغيل.
    first = json.dumps(rank(L2_ITEMS, "مدرسة"), sort_keys=True)
    second = json.dumps(rank(L2_ITEMS, "مدرسة"), sort_keys=True)
    return {
        "layer": "L2",
        "name": "rank (lexical attention)",
        "source": "src/lib/cells/search.ts",
        "items": L2_ITEMS,
        "probes": probes,
        "deterministic": first == second,
        "stem_pair": {"مدرسة": stems("مدرسة"), "المدرسين": stems("المدرسين")},
        "limit": "تطابق كلمات وجذوع فقط: لا مرادفات ولا ترتيب نحوي ولا نفي. «مطعم ليس مدرسة» قد يرفع المطعم.",
    }


# ---------------------------------------------------------------------------
# L3: تصنيف النية — قواعد أولاً، بلا نموذج
# ---------------------------------------------------------------------------

L3_GOLDEN = [
    ("عايز ابني صفحة تسجيل دخول", "build"),
    ("الموقع مش شغال", "fix"),
    ("فيه ايرور في الصفحة", "fix"),
    ("اشرح لي الفرق بين جدولين", "explain"),
    ("ازاي اعمل زرار", "explain"),
    ("انشر التعديلات", "deploy"),
    ("راجع الكود ده", "review"),
    ("لخص المقال", "summarize"),
    ("ترجم الفقرة", "translate"),
    ("اهلا", "greeting"),
    ("السلام عليكم", "greeting"),
    ("طقس اليوم", "unknown"),
]

# إعادة صياغة بلا كلمة مفتاحية: المتوقع أن تخرج «unknown» — وهذا حدّ معلن لا خلل مفاجئ.
L3_PARAPHRASES = [
    "الصفحة بتفتح فاضية",
    "عايز حاجة زي المتجر",
    "الشاشة بتبقى بيضا ومفيش حاجة",
]


def layer3_intent() -> dict:
    golden = []
    correct = 0
    for text, expected in L3_GOLDEN:
        res = detect_intent(text)
        ok = res["intent"] == expected
        correct += ok
        golden.append({"text": text, "expected": expected, "got": res["intent"], "ok": ok})
    paraphrases = [
        {"text": text, "got": detect_intent(text)["intent"], "matched": detect_intent(text)["matched"]}
        for text in L3_PARAPHRASES
    ]
    total = len(L3_GOLDEN)
    return {
        "layer": "L3",
        "name": "intent (rules-first)",
        "source": "src/lib/cells/intent.ts",
        "golden_total": total,
        "golden_correct": correct,
        "accuracy": round(correct / total, 3),
        "golden": golden,
        "paraphrases": paraphrases,
        "limit": "قواعد كلمات مفتاحية: إعادة الصياغة بلا كلمة مفتاحية ⇒ unknown. المقاس 0.85 على معيار اصطناعي (LIMITATIONS.md #1-2).",
    }


# ---------------------------------------------------------------------------
# L4: الأرقام والمبالغ — استخراج حتمي، بتقييد العملة
# ---------------------------------------------------------------------------

L4_CASES = [
    ("ميتين وخمسين", 250.0),
    ("الف وخمسميه", 1500.0),
    ("خمسة وعشرين الف", 25000.0),
    ("مليون", 1000000.0),
    ("احداشر", 11.0),
    ("سلام", None),
]
L4_AMOUNTS = [
    ("دفعت ميتين جنيه", 200.0),
    ("دفعت ٥ الاف جنيه", 5000.0),
    ("اشتريت بـ ١٢٬٥٠٠ جنيه", 12500.0),
    ("مفيش مبلغ", None),
]


def layer4_numbers() -> dict:
    numbers = []
    for text, expected in L4_CASES:
        got = parse_spoken_number(text)
        numbers.append({"text": text, "expected": expected, "got": got, "ok": got == expected})
    amounts = []
    for text, expected in L4_AMOUNTS:
        got = extract_amount(text)
        amounts.append({"text": text, "expected": expected, "got": got, "ok": got == expected})
    # تقييد العملة: رقم بلا عملة لا يُعدّ مبلغاً افتراضياً.
    unguarded = extract_amount("عندي خمسة", require_currency=False)
    guarded = extract_amount("عندي خمسة")
    return {
        "layer": "L4",
        "name": "spoken numbers + amounts",
        "source": "src/lib/cells/numbers.ts",
        "numbers": numbers,
        "amounts": amounts,
        "currency_guard": {"with_guard": guarded, "without_guard": unguarded},
        "all_ok": all(r["ok"] for r in numbers) and all(r["ok"] for r in amounts),
        "limit": "حتى المليون مع النصف والربع؛ الكسور الأخرى والمليار واللهجات النادرة غير مغطاة (LIMITATIONS.md #5-6).",
    }


# ---------------------------------------------------------------------------
# L5: حدود الميزانية — حساب صريح فوق ثوابت المصدر
# ---------------------------------------------------------------------------


def layer5_budgets() -> dict:
    c = read_engine_constants()
    per_turn_tool_chars = c["LOOP_MAX_STEPS"] * c["MAX_TOOL_RESULT_CHARS"]
    files_that_fit = min(
        c["MAX_CONTEXT_FILES"],
        math.ceil(c["MAX_TOTAL_FILE_CONTEXT_CHARS"] / c["MAX_FILE_CONTEXT_CHARS"]),
    )
    return {
        "layer": "L5",
        "name": "context + loop budgets",
        "source": "src/lib/agentEngine.ts",
        "constants": c,
        "derived": {
            "tool_chars_per_turn": per_turn_tool_chars,
            "files_that_fit_at_per_file_cap": files_that_fit,
            "loop_reserve_ms": 60_000 - c["LOOP_BUDGET_MS"],
        },
        "limit": "أرقام حدود لا أرقام جودة: لا تقيس صحة استدلال النموذج، بل سقف ما يُرسل ويُقرأ لكل دورة.",
    }


# ---------------------------------------------------------------------------
# التشغيل
# ---------------------------------------------------------------------------


def run_all() -> dict:
    return {
        "tool": "tools/layers.py",
        "python": sys.version.split()[0],
        "layers": [
            layer1_normalize(),
            layer2_rank(),
            layer3_intent(),
            layer4_numbers(),
            layer5_budgets(),
        ],
        "not_measured_here": "استدلال النموذج الخارجي (أوزان المزوّد) — لا يُقاس محلياً؛ حدوده فقط في L5.",
    }


def fingerprint(text: str) -> dict:
    """يمرّر نصاً واحداً عبر L1–L4 ويبيّن أين ينتهي كل قرار."""
    intent = detect_intent(text)
    return {
        "input": text,
        "L1_normalized": normalize_arabic(text),
        "L1_key": search_key(text),
        "L1_stems": stems(text),
        "L2_rank_within_terms": rank(
            [t for t in search_key(text).split(" ") if t], search_key(text)
        )[:3],
        "L3_intent": intent["intent"],
        "L3_matched_keyword": intent["matched"],
        "L3_pack": intent["pack"],
        "L4_spoken_number": parse_spoken_number(text),
        "L4_amount": extract_amount(text),
    }


def print_report(data: dict) -> None:
    print("طبقات الفهم في celasay — قياس فعلي لا وصف")
    print("=" * 62)
    for layer in data["layers"]:
        print(f"\n[{layer['layer']}] {layer['name']}  ←  {layer['source']}")
        if layer["layer"] == "L1":
            print(
                f"  {layer['variants']} صيغة كتابية → {layer['distinct_keys']} مفتاحاً فريداً"
                f" · ثابت عند الإعادة: {layer['idempotent']}"
            )
            for row in layer["rows"][:6]:
                print(f"    {row['input']!r:22} → {row['key']!r}")
            for row in layer["stems"][:4]:
                print(f"    جذع {row['input']!r:14} → {row['stem']!r}")
            for row in layer["deliberate_non_merge"]:
                print(f"    عمداً بلا دمج: {row['a']} ≠ {row['b']}  ({row['merged']})")
        elif layer["layer"] == "L2":
            for query, probe in layer["probes"].items():
                label = query if query else "(فارغ)"
                print(f"  استعلام {label!r:10} → {probe['top']!r} · ترتيب {probe['order']}")
            print(f"  حتمي: {layer['deterministic']}")
        elif layer["layer"] == "L3":
            print(f"  الحالات الذهبية: {layer['golden_correct']}/{layer['golden_total']} (={layer['accuracy']})")
            for row in layer["paraphrases"]:
                print(f"    إعادة صياغة {row['text']!r:30} → {row['got']}")
        elif layer["layer"] == "L4":
            for row in layer["numbers"]:
                print(f"    {row['text']!r:20} → {row['got']}")
            for row in layer["amounts"]:
                print(f"    مبلغ {row['text']!r:26} → {row['got']}")
            guard = layer["currency_guard"]
            print(f"  تقييد العملة: بلا تقييد {guard['without_guard']} · مع التقييد {guard['with_guard']}")
        elif layer["layer"] == "L5":
            c = layer["constants"]
            d = layer["derived"]
            print(f"  خطوات الأدوات/دورة {c['LOOP_MAX_STEPS']} · نتيجة أداة ≤ {c['MAX_TOOL_RESULT_CHARS']} حرفاً"
                  f" ⇒ {d['tool_chars_per_turn']} حرفاً/دورة")
            print(f"  ملفات سياق ≤ {c['MAX_CONTEXT_FILES']} · ملف ≤ {c['MAX_FILE_CONTEXT_CHARS']}"
                  f" · مجموع ≤ {c['MAX_TOTAL_FILE_CONTEXT_CHARS']} ⇒ {d['files_that_fit_at_per_file_cap']} ملفاً بكامل السقف")
            print(f"  ميزانية الحلقة {c['LOOP_BUDGET_MS']}ms · احتياطي قبل مهلة 60s: {d['loop_reserve_ms']}ms")
        print(f"  الحد: {layer['limit']}")
    print("\n" + "=" * 62)
    print(f"غير مقيس هنا: {data['not_measured_here']}")


def main() -> int:
    parser = argparse.ArgumentParser(description="قياس طبقات الفهم الحتمية في celasay")
    parser.add_argument("--json", action="store_true", help="طباعة JSON فقط")
    parser.add_argument("--question", help="جرّب نصاً واحداً عبر L1–L4")
    args = parser.parse_args()

    if args.question:
        print(json.dumps(fingerprint(args.question), ensure_ascii=False, indent=2))
        return 0

    data = run_all()
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
    else:
        print_report(data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
