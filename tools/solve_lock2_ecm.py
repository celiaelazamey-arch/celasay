#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""solve_lock2_ecm.py — تشغيل **اختياري** لفتح القفل الثاني بـ ECM.

هذا الملف **ليس جزءًا من أدوات المستودع المعتمدة على المكتبة القياسية**.
يستورد `sympy` عمدًا، ولذلك:

* لا يستورده أي ملف آخر، ولا يُشغَّل في CI، ولا يُدرج في الاعتماديات.
* يفشل برمز 2 (لا 1) إذا غابت sympy — «غير مهيّأ» ليس «فشل» (نفس عُرف
  `tools/verify_real.py` في هذا المستودع).
* السكربت القياسي `tools/rsa_lab.py` يبقى قادرًا على **التحقق** من الناتج
  بلا sympy: البوابة `rsa_cli.py verify` تحتاج العوامل، لا المكتبة.

طريقة التشغيل المعزولة:

    python3 -m venv /tmp/rsa-venv && /tmp/rsa-venv/bin/pip install sympy
    /tmp/rsa-venv/bin/python tools/solve_lock2_ecm.py

ثم — بلا sympy — التحقق:

    python3 tools/rsa_cli.py verify --n <n> --e 65537 --c <c> \
        --p <p> --q <q> --expect-sha256 <hash>
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

try:
    from sympy import factorint
except ImportError:  # عُرف المستودع: 2 = غير مهيّأ، لا فشل.
    print(
        "sympy غير متوفّرة — هذا متوقّع في البيئة القياسية.\n"
        "شغّل داخل بيئة معزولة: python3 -m venv /tmp/rsa-venv && "
        "/tmp/rsa-venv/bin/pip install sympy",
        file=sys.stderr,
    )
    raise SystemExit(2)

from rsa_lab import plaintext_from_int, sha256_of_int  # noqa: E402


def main() -> int:
    locks = json.loads((ROOT / "tools" / "rsa_locks" / "locks.json").read_text(encoding="utf-8"))
    lock = next(L for L in locks["locks"] if L["id"] == "lock2")
    n = lock["n"]

    started = time.perf_counter()
    factors = factorint(n)
    elapsed = time.perf_counter() - started

    if len(factors) != 2:
        print(f"تحليل غير متوقّع: {factors}", file=sys.stderr)
        return 1
    p, q = sorted(factors)
    print(f"n = {n}")
    print(f"p = {p} · q = {q}  ({elapsed:.2f}s, ECM)")
    print(f"p*q == n: {p * q == n}")

    # التحقق النهائي بلا sympy: إعادة التشفير.
    if lock.get("m") is not None:
        m = lock["m"]
        print(f"النص الصريح: {plaintext_from_int(m)}")
        print(f"m^e mod n == c: {pow(m, lock['e'], n) == lock['c']}")
        print(f"SHA-256: {sha256_of_int(m)}")
        print(f"يطابق المعلنة: {sha256_of_int(m) == lock['claimed_sha256']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
