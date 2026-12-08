#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""rsa_cli.py — واجهة سطر أوامر لأدوات rsa_lab.

الاستخدام
---------
  # القفل الأول: حل كامل بورقة وقلم، مع كل خطوة وتحقق نهائي
  python3 tools/rsa_cli.py solve --n 8633 --e 17 --c 3369

  # قفل ملف: فك تشفير نص والتحقق من بصمة SHA-256
  python3 tools/rsa_cli.py decrypt --n 8633 --e 17 --file lock.txt --expect-sha256 <hash>

  # توليد مفتاح تعليمي + نص مشفّر للتجربة
  python3 tools/rsa_cli.py generate --bits 512 --text "hello"

كل الأوامر تعمل بلا شبكة. `solve` و`decrypt` يخرجان بـ 1 إذا فشل التحقق —
نجاح بلا تحقق ليس نجاحًا.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import rsa_lab  # noqa: E402


def _fail(msg: str, code: int = 2) -> int:
    print(f"خطأ: {msg}", file=sys.stderr)
    return code


def cmd_audit(args: argparse.Namespace) -> int:
    """يفحص الشكل ويقول صراحةً ما لا يثبته."""
    info = rsa_lab.audit_modulus(args.n, args.e, args.c, args.digits)
    print(f"n: {args.n}")
    print(f"  الخانات: {info['digits']}" + ("" if info["claimed_digits_match"] else " ❌ لا يطابق المُعلن"))
    print(f"  البتات:  {info['bits']}")
    print(f"  c < n:   {info['c_less_than_n']}")
    print(f"  n أولي؟  {not info['n_not_prime']} (يجب False)")
    print(f"  عامل صغير: {info['small_factor'] or 'لا يوجد تحت 1e6'}")
    print(f"  قابل للفتح بهذه الأداة: {'نعم' if info['solvable_by_this_tool'] else 'لا — يحتاج ECM/QS/GNFS'}")
    print()
    print("⚠️ الشكل المتسق ليس فتحًا. التحقق يحتاج العاملين p,q.")
    if args.json:
        print(json.dumps(info, ensure_ascii=False))
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    """البوابة التي تُستخدم عند توفّر العوامل."""
    try:
        res = rsa_lab.verify_with_factors(args.n, args.e, args.c, args.p, args.q)
    except ValueError as exc:
        return _fail(str(exc), 1)
    print(f"p = {res['p']} · q = {res['q']} · φ = {res['phi']} · d = {res['d']}")
    print(f"m = {res['m']}")
    ok = res["verified"]
    print(f"تحقق m^e mod n = c: {'✅' if ok else '❌'}")
    if not ok:
        return _fail("التحقق فشل — النتيجة غير مقبولة", 1)

    # النص الصريح وبصمته: التحقق الذي يطلبه التحدي نفسه.
    try:
        text = rsa_lab.plaintext_from_int(res["m"])
        print(f"النص الصريح: {text}")
    except ValueError:
        text = None
        print("النص الصريح: (بايتات غير UTF-8)")
    digest = rsa_lab.sha256_of_int(res["m"])
    print(f"SHA-256 للنص الصريح: {digest}")
    if args.expect_sha256:
        wanted = args.expect_sha256.strip().lower()
        if digest != wanted:
            print(f"المتوقّعة:            {wanted}")
            return _fail("بصمة النص الصريح لا تطابق — الحل غير مؤكَّد", 1)
        print("✅ البصمة مطابقة — القفل مفتوح ومؤكَّد")
    if args.json:
        print(json.dumps(res, ensure_ascii=False))
    return 0


def cmd_solve(args: argparse.Namespace) -> int:
    try:
        key = rsa_lab.build_key(args.n, args.e)
    except ValueError as exc:
        return _fail(str(exc))

    print(f"المفتاح العام: n={args.n} · e={args.e}")
    assert key.p and key.q
    print(f"١) التحليل:      n = {key.p} × {key.q}")
    phi = (key.p - 1) * (key.q - 1)
    print(f"٢) φ(n):         ({key.p}-1)({key.q}-1) = {phi}")
    print(f"٣) المفتاح d:    d = {key.d}   (e·d mod φ = {(args.e * key.d) % phi})")

    steps = rsa_lab.solve_crt_residues(args.n, args.e, args.c, key.p, key.q, want_k=True)
    print(f"٤) بواقي CRT:    c^d mod {key.p} = {steps['r1']} · c^d mod {key.q} = {steps['r2']}")
    print(f"   الدمج:        m = {key.q}×{steps['k']} + {steps['r2']} = {steps['m']}")
    print(f"   (تحقق مباشر: c^d mod n = {steps['direct']})")

    ok = steps["verified"]
    print(f"٥) التحقق:       m^e mod n = {pow(steps['m'], args.e, args.n)} · c = {args.c} · {'✅ مطابق' if ok else '❌ غير مطابق'}")
    if not ok:
        return _fail("النتيجة لم تجتز التحقق — لا تُعتدّ بها", 1)

    if args.json:
        print(json.dumps(
            {
                "n": args.n, "e": args.e, "c": args.c,
                "p": key.p, "q": key.q, "phi": phi, "d": key.d,
                "r1": steps["r1"], "r2": steps["r2"], "k": steps["k"],
                "m": steps["m"], "verified": ok,
            },
            ensure_ascii=False,
        ))
    return 0


def cmd_decrypt(args: argparse.Namespace) -> int:
    path = Path(args.file)
    if not path.exists():
        return _fail(f"الملف غير موجود: {path}")
    ciphertext = path.read_text(encoding="utf-8").strip()

    try:
        key = rsa_lab.build_key(args.n, args.e)
        plaintext = rsa_lab.decrypt_text(ciphertext, key)
    except ValueError as exc:
        return _fail(str(exc))

    print(f"النص بعد الفك: {plaintext}")

    if args.expect_sha256:
        actual = rsa_lab.ciphertext_fingerprint(ciphertext)
        wanted = args.expect_sha256.strip().lower()
        match = actual == wanted
        print(f"بصمة النص المشفّر: {actual}")
        print(f"المتوقّعة:          {wanted}")
        if not match:
            # البصمة لا تُفكّ ولا تُوصَف: عدم التطابق يعني أن الملف تغيّر أو
            # أن الرقم المطبع مع التحدي ليس له. رسالة صادقة أهم من رقم أنيق.
            return _fail("البصمة لا تطابق — الملف ليس الذي تعتقد", 1)
        print("✅ البصمة مطابقة")

    if args.json:
        print(json.dumps(
            {"plaintext": plaintext, "n": args.n, "e": args.e}, ensure_ascii=False
        ))
    return 0


def cmd_generate(args: argparse.Namespace) -> int:
    key = rsa_lab.generate_key(args.bits)
    print(key.describe())
    if args.text:
        message = args.text.encode("utf-8")
        if any(b >= key.n for b in message):
            return _fail("الرسالة أكبر من n؛ اختر مفتاحًا أكبر")
        cipher = " ".join(str(pow(b, key.e, key.n)) for b in message)
        print(f"النص المشفّر: {cipher}")
        print(f"بصمة:        {rsa_lab.ciphertext_fingerprint(cipher)}")
        back = rsa_lab.decrypt_text(cipher, key)
        print(f"رجوع:        {back!r} · {'✅' if back == args.text else '❌'}")
        if back != args.text:
            return 1
    if args.json:
        print(json.dumps({"n": key.n, "e": key.e, "bits": args.bits}, ensure_ascii=False))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="rsa_cli", description="أدوات RSA للدرس — بلا شبكة، بلا اعتماديات"
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_audit = sub.add_parser("audit", help="يفحص شكل معطيات قفل بلا فكّ")
    p_audit.add_argument("--n", type=int, required=True)
    p_audit.add_argument("--e", type=int, required=True)
    p_audit.add_argument("--c", type=int, required=True)
    p_audit.add_argument("--digits", type=int, default=None)
    p_audit.add_argument("--json", action="store_true")
    p_audit.set_defaults(func=cmd_audit)

    p_verify = sub.add_parser("verify", help="يفتح القفل عند توفّر p,q ويتحقق")
    p_verify.add_argument("--n", type=int, required=True)
    p_verify.add_argument("--e", type=int, required=True)
    p_verify.add_argument("--c", type=int, required=True)
    p_verify.add_argument("--p", type=int, required=True)
    p_verify.add_argument("--q", type=int, required=True)
    p_verify.add_argument("--expect-sha256", dest="expect_sha256", default=None,
                          help="بصمة SHA-256 للنص الصريح (بايتات m) كما ينشرها التحدي")
    p_verify.add_argument("--json", action="store_true")
    p_verify.set_defaults(func=cmd_verify)

    p_solve = sub.add_parser("solve", help="يفكّ قفلًا من (n, e, c) ويعرض الخطوات")
    p_solve.add_argument("--n", type=int, required=True)
    p_solve.add_argument("--e", type=int, required=True)
    p_solve.add_argument("--c", type=int, required=True)
    p_solve.add_argument("--json", action="store_true")
    p_solve.set_defaults(func=cmd_solve)

    p_dec = sub.add_parser("decrypt", help="يفكّ ملف نص مشفّر ويتحقق من بصمته")
    p_dec.add_argument("--n", type=int, required=True)
    p_dec.add_argument("--e", type=int, required=True)
    p_dec.add_argument("--file", required=True)
    p_dec.add_argument("--expect-sha256", dest="expect_sha256", default=None)
    p_dec.add_argument("--json", action="store_true")
    p_dec.set_defaults(func=cmd_decrypt)

    p_gen = sub.add_parser("generate", help="يولّد مفتاحًا تعليميًا ويشفّر نصًّا")
    p_gen.add_argument("--bits", type=int, default=512)
    p_gen.add_argument("--text", default=None)
    p_gen.add_argument("--json", action="store_true")
    p_gen.set_defaults(func=cmd_generate)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
