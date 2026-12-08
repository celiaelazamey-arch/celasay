#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tests for tools/rsa_lab.py and tools/rsa_cli.py (stdlib unittest).

The point of these tests is not "it decrypts". It is that the tool refuses to
claim success it cannot verify, and that its stated limits are the measured ones.
"""

from __future__ import annotations

import contextlib
import io
import json
import math
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import rsa_cli  # noqa: E402
import rsa_lab  # noqa: E402

LOCKS = ROOT / "tools" / "rsa_locks"

# Lock 1 from the Nuwa video: n=8633, e=17, c=3369, answer 1977 (year RSA was
# published). Every step below is checked against the source claim, including
# the CRT combination that the handwritten solution skipped.
LOCK1 = {"n": 8633, "e": 17, "c": 3369, "p": 89, "q": 97, "phi": 8448, "d": 497, "m": 1977}


class ArithmeticTests(unittest.TestCase):
    def test_extended_gcd_identity(self) -> None:
        for a, b in ((240, 46), (8448, 17), (1, 1), (97, 89), (0, 5)):
            g, x, y = rsa_lab.extended_gcd(a, b)
            self.assertEqual(a * x + b * y, g)
            self.assertEqual(g, rsa_lab.math.gcd(a, b))

    def test_mod_inverse_round_trip_and_refusal(self) -> None:
        self.assertEqual(rsa_lab.mod_inverse(17, 8448), 497)
        self.assertEqual((497 * 17) % 8448, 1)
        # 4 and 8 share a factor: no inverse exists, and silence would be a bug.
        with self.assertRaises(ValueError):
            rsa_lab.mod_inverse(4, 8)

    def test_primality(self) -> None:
        for p in (2, 3, 89, 97, 65537, 2**61 - 1):
            self.assertTrue(rsa_lab.is_probable_prime(p), p)
        for c in (1, 0, 9, 15, 8633, 2**64):
            self.assertFalse(rsa_lab.is_probable_prime(c), c)


class LockOneTests(unittest.TestCase):
    def setUp(self) -> None:
        self.key = rsa_lab.build_key(LOCK1["n"], LOCK1["e"])

    def test_factorization_matches_the_claim(self) -> None:
        self.assertEqual((self.key.p, self.key.q), (LOCK1["p"], LOCK1["q"]))
        self.assertEqual(self.key.p * self.key.q, LOCK1["n"])

    def test_phi_and_private_exponent(self) -> None:
        self.assertEqual((self.key.p - 1) * (self.key.q - 1), LOCK1["phi"])
        self.assertEqual(self.key.d, LOCK1["d"])
        self.assertEqual((self.key.e * self.key.d) % LOCK1["phi"], 1)

    def test_crt_residues_are_real_not_decorative(self) -> None:
        steps = rsa_lab.solve_crt_residues(
            LOCK1["n"], LOCK1["e"], LOCK1["c"], LOCK1["p"], LOCK1["q"], want_k=True
        )
        self.assertEqual(steps["r1"], 19)  # c^d mod 89
        self.assertEqual(steps["r2"], 37)  # c^d mod 97
        # The handwritten solution jumped straight to 97*20+37. The 20 is
        # k = (r1 - r2) * q^-1 mod p, and that step is what makes it valid.
        self.assertEqual(steps["k"], 20)
        self.assertEqual((19 - 37) * rsa_lab.mod_inverse(97, 89) % 89, 20)

    def test_plaintext_is_1977_and_reencrypts(self) -> None:
        self.assertEqual(rsa_lab.decrypt_int(LOCK1["c"], self.key), LOCK1["m"])
        self.assertEqual(rsa_lab.encrypt_int(LOCK1["m"], self.key), LOCK1["c"])

    def test_crt_and_direct_agree(self) -> None:
        steps = rsa_lab.solve_crt_residues(
            LOCK1["n"], LOCK1["e"], LOCK1["c"], LOCK1["p"], LOCK1["q"]
        )
        self.assertEqual(steps["m"], steps["direct"])
        self.assertTrue(steps["verified"])

    def test_cli_solve_reports_every_step_and_exits_zero(self) -> None:
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = rsa_cli.main(["solve", "--n", "8633", "--e", "17", "--c", "3369"])
        text = buf.getvalue()
        self.assertEqual(code, 0)
        for needle in ("89", "97", "8448", "497", "19", "37", "1977", "مطابق"):
            self.assertIn(needle, text)


class RefusalTests(unittest.TestCase):
    """A tool that cannot verify must not report success."""

    def test_unfactorable_input_is_refused_with_actionable_message(self) -> None:
        # A 39-digit semiprime is far beyond the measured ceiling.
        with self.assertRaises(ValueError) as ctx:
            rsa_lab.build_key(173916305153642502109488815811256752947, 65537)
        msg = str(ctx.exception)
        self.assertIn("beyond this tool's measured ceiling", msg)
        self.assertIn("CADO-NFS", msg)

    def test_e_not_coprime_with_phi_is_refused(self) -> None:
        # phi(89*97) = 8448 = 2^8 * 3 * 11; e=3 divides it, so d does not exist.
        with self.assertRaises(ValueError) as ctx:
            rsa_lab.build_key(8633, 3)
        self.assertIn("not coprime", str(ctx.exception))

    def test_out_of_range_integers_are_refused(self) -> None:
        key = rsa_lab.build_key(8633, 17)
        with self.assertRaises(ValueError):
            rsa_lab.decrypt_int(8633, key)
        with self.assertRaises(ValueError):
            rsa_lab.encrypt_int(-1, key)

    def test_crt_requires_coprime_moduli(self) -> None:
        with self.assertRaises(ValueError):
            rsa_lab.crt_combine(1, 4, 2, 6)

    def test_cli_wrong_fingerprint_exits_nonzero(self) -> None:
        cfg = json.loads((LOCKS / "lock2-demo.json").read_text(encoding="utf-8"))
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            code = rsa_cli.main([
                "decrypt", "--n", str(cfg["n"]), "--e", str(cfg["e"]),
                "--file", str(LOCKS / cfg["file"]), "--expect-sha256", "0" * 64,
            ])
        self.assertEqual(code, 1, "a mismatched fingerprint must not exit 0")


class FingerprintTests(unittest.TestCase):
    def test_fingerprint_ignores_formatting_only(self) -> None:
        a = "123 456\n"
        self.assertEqual(rsa_lab.ciphertext_fingerprint(a), rsa_lab.ciphertext_fingerprint("123   456"))
        self.assertEqual(rsa_lab.ciphertext_fingerprint("007 456"), rsa_lab.ciphertext_fingerprint("7 456"))

    def test_fingerprint_changes_when_a_value_changes(self) -> None:
        self.assertNotEqual(
            rsa_lab.ciphertext_fingerprint("1 2 3"), rsa_lab.ciphertext_fingerprint("1 2 4")
        )

    def test_demo_lock_round_trip(self) -> None:
        cfg = json.loads((LOCKS / "lock2-demo.json").read_text(encoding="utf-8"))
        cipher = (LOCKS / cfg["file"]).read_text(encoding="utf-8")
        self.assertEqual(rsa_lab.ciphertext_fingerprint(cipher), cfg["expected_sha256"])
        key = rsa_lab.build_key(cfg["n"], cfg["e"])
        self.assertEqual(rsa_lab.decrypt_text(cipher, key), "shor")


class LockFileTests(unittest.TestCase):
    """The real locks from the video, each with its honest status."""

    def setUp(self) -> None:
        self.data = json.loads((LOCKS / "locks.json").read_text(encoding="utf-8"))
        self.by_id = {L["id"]: L for L in self.data["locks"]}

    def test_lock2_is_solved_and_verified(self) -> None:
        # Opened with ECM (isolated /tmp venv), then verified by the stdlib gate
        # alone. The factors live here so CI never needs sympy to re-verify.
        L = self.by_id["lock2"]
        self.assertEqual(L["status"], "SOLVED_AND_VERIFIED")
        res = rsa_lab.verify_with_factors(L["n"], L["e"], L["c"], L["p"], L["q"])
        self.assertTrue(res["verified"])
        self.assertEqual(res["m"], L["m"])
        self.assertEqual(rsa_lab.plaintext_from_int(res["m"]), "الضربتين")
        self.assertEqual(rsa_lab.sha256_of_int(res["m"]), L["claimed_sha256"])

    def test_lock2_factors_are_the_two_primes(self) -> None:
        L = self.by_id["lock2"]
        p, q = L["p"], L["q"]
        self.assertEqual(p * q, L["n"])
        self.assertTrue(rsa_lab.is_probable_prime(p))
        self.assertTrue(rsa_lab.is_probable_prime(q))
        self.assertEqual(min(p, q).bit_length(), 65)

    def test_plaintext_encoding_is_minimal_big_endian(self) -> None:
        # "الضربتين" is 16 UTF-8 bytes; the integer is read big-endian.
        L = self.by_id["lock2"]
        raw = L["m"].to_bytes((L["m"].bit_length() + 7) // 8, "big")
        self.assertEqual(len(raw), 16)
        self.assertEqual(raw.decode("utf-8"), "الضربتين")

    def test_verify_gate_does_not_refactor_supplied_factors(self) -> None:
        # Regression: verify() used to call build_key(), which re-factors n and
        # therefore rejected a 40-digit lock even with correct factors given.
        L = self.by_id["lock2"]
        key = rsa_lab.key_from_factors(L["n"], L["e"], L["p"], L["q"])
        self.assertEqual((key.p, key.q), (L["p"], L["q"]))
        self.assertEqual((key.e * key.d) % ((L["p"] - 1) * (L["q"] - 1)), 1)

    def test_lock1_is_solved_and_verifies(self) -> None:
        L = self.by_id["lock1"]
        res = rsa_lab.verify_with_factors(L["n"], L["e"], L["c"], L["p"], L["q"])
        self.assertEqual(res["m"], 1977)
        self.assertTrue(res["verified"])

    def test_lock2_shape_is_consistent(self) -> None:
        L = self.by_id["lock2"]
        info = rsa_lab.audit_modulus(L["n"], L["e"], L["c"], L["digits"])
        self.assertEqual(info["digits"], 40)
        self.assertEqual(info["bits"], 131)
        self.assertTrue(info["c_less_than_n"])
        self.assertTrue(info["n_not_prime"])
        # Still true, and it is the point of the record: the stdlib tool alone
        # cannot open it. It was opened by ECM in isolation, and this flag keeps
        # that distinction visible instead of flattening it.
        self.assertFalse(info["solvable_by_this_tool"])

    def test_lock3_is_declared_an_external_benchmark(self) -> None:
        L = self.by_id["lock3"]
        info = rsa_lab.audit_modulus(L["n"], L["e"], L["c"], L["digits"])
        self.assertEqual(info["digits"], 100)
        self.assertEqual(info["bits"], 330)
        self.assertFalse(info["solvable_by_this_tool"])
        self.assertEqual(L["status"], "EXTERNAL_BENCHMARK")

    def test_claimed_fingerprint_is_of_the_plaintext_not_the_ciphertext(self) -> None:
        # This was the open question. Now answered by measurement for lock2:
        # the published hash equals SHA-256 of the message bytes.
        L = self.by_id["lock2"]
        cipher_note = rsa_lab.fingerprint_note(str(L["c"]), L["claimed_sha256"])
        self.assertFalse(cipher_note["matches_ciphertext"])
        self.assertEqual(rsa_lab.sha256_of_int(L["m"]), L["claimed_sha256"])

    def test_lock3_fingerprint_still_needs_its_factors(self) -> None:
        # Lock 3 is unsolved, so its hash cannot yet be attributed to either
        # side. Recorded as unknown rather than guessed.
        L = self.by_id["lock3"]
        note = rsa_lab.fingerprint_note(str(L["c"]), L["claimed_sha256"])
        self.assertFalse(note["matches_ciphertext"])

    def test_verify_refuses_wrong_factors(self) -> None:
        with self.assertRaises(ValueError):
            rsa_lab.verify_with_factors(8633, 17, 3369, 89, 96)

    def test_verify_refuses_composite_factor(self) -> None:
        # 91*... is not prime; the gate must not accept "almost a factor".
        with self.assertRaises(ValueError):
            rsa_lab.verify_with_factors(8633, 17, 3369, 91, 94)


class GenerationTests(unittest.TestCase):
    def test_generated_key_round_trips(self) -> None:
        key = rsa_lab.generate_key(128)
        self.assertEqual(key.p * key.q, key.n)
        self.assertEqual((key.e * key.d) % ((key.p - 1) * (key.q - 1)), 1)
        c = rsa_lab.encrypt_int(123456789, key)
        self.assertEqual(rsa_lab.decrypt_int(c, key), 123456789)

    def test_generated_keys_differ(self) -> None:
        # A generator that returns the same modulus twice is a silent defect
        # that no single-key test would catch.
        self.assertNotEqual(rsa_lab.generate_key(128).n, rsa_lab.generate_key(128).n)


class DocumentedNumbersTests(unittest.TestCase):
    """الأرقام المنشورة في المستندات تُقاس، لا تُنقل.

    السبب: نُشر في `RSA-LOCK-LAB-AR.md` و`lock2-repro.md` أن rho يحتاج
    `~9.0×10⁹` خطوة و`1.4 ساعة` و`677×`. الرقم `9.0×10⁹` هو √ **العامل الأكبر**،
    وrho يجد **الأصغر**. الاتجاه كان متحفظًا فلم يبدُ خطأً، لكن الأساس كان
    خاطئًا. لا اختبار كود يمكن أن يمسك هذا: الخلل في نص لا يقرأه أحد.
    """

    def setUp(self) -> None:
        locks = json.loads((LOCKS / "locks.json").read_text(encoding="utf-8"))["locks"]
        self.lock2 = next(l for l in locks if l["id"] == "lock2")
        self.docs = [
            (ROOT / "docs" / "RSA-LOCK-LAB-AR.md").read_text(encoding="utf-8"),
            (LOCKS / "lock2-repro.md").read_text(encoding="utf-8"),
        ]

    def test_rho_reference_is_sqrt_of_the_smaller_factor(self) -> None:
        p, q = self.lock2["p"], self.lock2["q"]
        smaller, larger = min(p, q), max(p, q)
        # rho يجد العامل الأصغر بكلفة ~√p. استخدام العامل الأكبر يبالغ في
        # الصعوبة بمعامل √(الأكبر/الأصغر) ≈ 1.74 — فيبدو صحيحًا لأنه متحفظ.
        self.assertLess(smaller, larger)
        self.assertEqual(math.isqrt(smaller), 5200880678)
        # الرقم المنشور سابقًا كان √(الأكبر) بالضبط — نثبت المصدر لا التخمين.
        self.assertEqual(math.isqrt(larger), 9025182898)

    def test_published_ratio_matches_the_measured_basis(self) -> None:
        p, q = self.lock2["p"], self.lock2["q"]
        rate = 1.826e6  # خطوة/ثانية، مقيسة (4.2e6 خطوة في 2.3 ثانية)
        seconds = self.lock2["solve_seconds"]
        steps = math.isqrt(min(p, q))
        ratio = round(steps / rate / seconds)
        hours = steps / rate / 3600
        self.assertEqual(ratio, 391)
        self.assertAlmostEqual(hours, 0.79, places=2)

        # الأرقام المصحّحة موجودة، والقديم لا يُستخدم كرقم حاكم.
        # القديم مسموح **داخل فقرة التصحيح فقط**: حذفه كان سيجعل القارئ القديم
        # يظن أن ما قرأه سابقًا لم يتغيّر. الحارس يفصل النص عن الاعتراف.
        for doc in self.docs:
            self.assertIn("391×", doc)
            self.assertIn("0.79 ساعة", doc)
            body = re.sub(r">.*?(?=\n\n)", "", doc, flags=re.S)  # احذف الاقتباسات
            self.assertNotIn("~9.0×10⁹", body, "المرجع الخاطئ عاد كنص حاكم")
            self.assertNotIn("1.4 ساعة**", body)
            self.assertNotIn("**677×**", body)
            self.assertIn("677×", doc, "الاعتراف بالرقم القديم مفقود")

    def test_documents_admit_the_previous_basis_was_wrong(self) -> None:
        # إصلاح رقم بصمت أسوأ من تركه: القارئ القديم لا يعرف أن ما قرأه تغيّر.
        for doc in self.docs:
            self.assertIn("العامل الأكبر", doc)


if __name__ == "__main__":
    unittest.main()
