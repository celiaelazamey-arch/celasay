#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 06 — عندما نسي الوكيل (16:44): النافذة تنسى والسجل لا ينسى.

وكيل يبتلع 80 ساعة من النصوص في «ذاكرته» العاملة (نافذة سياق محدودة)
ثم يُسأل عن بداياتها — فيجيب كأنه لم يقرأها قط. هذه الظاهرة (فقدان
السياق الطويل) هي ما تعنيه فقرة «عندما نسي الوكيل!» في الحلقة.

هذا المختبر يحاكيها حتميًا وبأرقام نظيفة:
  - وكيل النافذة: يحتفظ بآخر 8 مداخل فقط؛ ما قبلها يتبخر.
  - وكيل السجل: نفس النافذة + جدول خارجي (Ledger) يخزن كل مدخل.
ثم نفس السؤال عن أول مدخل: الأول «نسي» والثاني أجاب.

حدّ المختبر: محاكاة للظاهرة لا قياس لأي منتج؛ الأرقام (37 مدخلًا،
نافذة 8) اختيارات تعليمية تجعل التبخر قابلًا للعدّ والرؤية.

(علامة التحقق: LEGEND_LAW_LAB06_AGENT_FORGETS)
(اختبارات unittest: tests/test_legend_laws_labs.py)
"""

from __future__ import annotations

from collections import deque

WINDOW_SIZE = 8
CORPUS_SIZE = 37  # كقائمة فيديوهات الحلقة

# اسماء مداخل البداية الحقيقية الدلالة (موضوع الحلقة)، بقيتها ترقيم.
EARLY_NOTES: dict[int, str] = {
    0: "المقدمة: أصوات متصارعة — الاختلاف في طبقة التوليد",
    1: "معضلة الـ80 ساعة: بناء مخزن واحد قبل أي سؤال",
    2: "شروط الوكيل: ≥3 أساطير واقتباس موقوت وممنوع الاختراع",
}


def build_corpus(size: int = CORPUS_SIZE) -> list[dict[str, object]]:
    return [
        {"id": index, "note": EARLY_NOTES.get(index, f"مدخل مخزن مرقم {index} (نص فيديو موقوت)")}
        for index in range(size)
    ]


class WindowAgent:
    """ذاكرة عاملة فقط: آخر WINDOW_SIZE مداخل، وما عداها تبخر."""

    def __init__(self, window_size: int = WINDOW_SIZE) -> None:
        self._window: deque[dict[str, object]] = deque(maxlen=window_size)

    def ingest(self, item: dict[str, object]) -> None:
        self._window.append(item)

    def recall(self, item_id: int) -> str | None:
        for item in self._window:
            if item["id"] == item_id:
                return str(item["note"])
        return None

    def evicted(self, total: int) -> int:
        return total - len(self._window)


class LedgerAgent(WindowAgent):
    """نفس النافذة + سجل خارجي دائم: التذكر الحقيقي خارج النافذة."""

    def __init__(self, window_size: int = WINDOW_SIZE) -> None:
        super().__init__(window_size)
        self._ledger: dict[int, str] = {}

    def ingest(self, item: dict[str, object]) -> None:
        super().ingest(item)
        self._ledger[int(item["id"])] = str(item["note"])

    def recall(self, item_id: int) -> str | None:
        found = super().recall(item_id)
        if found is not None:
            return found
        return self._ledger.get(item_id)

    def ledger_size(self) -> int:
        return len(self._ledger)


def run_experiment(corpus_size: int = CORPUS_SIZE) -> dict[str, object]:
    corpus = build_corpus(corpus_size)
    window_agent, ledger_agent = WindowAgent(), LedgerAgent()
    for item in corpus:
        window_agent.ingest(item)
        ledger_agent.ingest(item)
    return {
        "corpus_size": corpus_size,
        "window_size": WINDOW_SIZE,
        "evicted": window_agent.evicted(corpus_size),
        "window_remembers_0": window_agent.recall(0),
        "ledger_remembers_0": ledger_agent.recall(0),
        "window_remembers_last": window_agent.recall(corpus_size - 1),
        "ledger_size": ledger_agent.ledger_size(),
    }


def main() -> None:
    result = run_experiment()
    print("المختبر 06 — نسيان الوكيل (16:44): النافذة والسجل")
    print(f"  ابتلع {result['corpus_size']} مدخلًا؛ النافذة تحتفظ بآخر {result['window_size']} فقط")
    print(f"  تبخر من النافذة: {result['evicted']} مدخلًا")
    print(f"  سؤال عن المدخل 0 — وكيل النافذة: {result['window_remembers_0']!r}")
    print(f"  نفس السؤال — وكيل السجل ({result['ledger_size']} مداخل): {result['ledger_remembers_0']!r}")
    print(f"  المدخل الأخير عند الاثنين: حاضر={result['window_remembers_last'] is not None}")
    print("الدرس: النافذة ذاكرة عابرة؛ الأرشيف الحقيقي جدولٌ خارجها — كما يبني هذا المستودع سجلاته.")


if __name__ == "__main__":
    main()
