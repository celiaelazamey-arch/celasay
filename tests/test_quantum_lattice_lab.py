#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tests for tools/quantum_lattice_lab.py.

The lab's job is to be *checkable*, so the tests verify the maths rather than
restating the docstrings: QFT unitarity, the period found by the circuit
matching an independent classical reference, and the fact that noise — not
some magic — is what removes the periodic function Shor needs.
"""

from __future__ import annotations

import cmath
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import quantum_lattice_lab as ql  # noqa: E402


class QftTests(unittest.TestCase):
    def test_qft_of_basis_zero_is_uniform_superposition(self) -> None:
        state = ql.qft(ql.StateVector.basis(16, 0))
        self.assertTrue(state.is_normalized())
        for amp in state.amplitudes:
            self.assertAlmostEqual(abs(amp), 1 / 4, places=12)

    def test_qft_is_unitary(self) -> None:
        state = ql.StateVector([1 / 2, 1j / 2, -1 / 2, -1j / 2])
        self.assertTrue(state.is_normalized())
        self.assertTrue(ql.qft(state).is_normalized())

    def test_inverse_qft_undoes_qft(self) -> None:
        rng_state = ql.StateVector([1 / math.sqrt(3), 0, cmath.sqrt(2 / 3)])
        back = ql.inverse_qft(ql.qft(rng_state))
        for a, b in zip(back.amplitudes, rng_state.amplitudes):
            self.assertAlmostEqual(abs(a - b), 0, places=10)

    def test_invalid_inputs_are_refused(self) -> None:
        with self.assertRaises(ValueError):
            ql.StateVector([])
        with self.assertRaises(ValueError):
            ql.StateVector.basis(4, 4)


class ShorTests(unittest.TestCase):
    def test_period_for_15_matches_the_classical_reference(self) -> None:
        # 15 is the one case that fits in 4 qubits, which is why it is the
        # textbook demo: every number is checkable by hand.
        for a, expected in ((2, 4), (4, 2), (7, 4), (8, 4)):
            res = ql.shor_period(15, a)
            self.assertEqual(res.period, expected, f"a={a}")
            self.assertEqual(res.period, ql.textbook_period(15, a), f"a={a}")
            self.assertEqual(res.factors, (3, 5), f"a={a}")

    def test_all_four_choices_factor_15(self) -> None:
        for a in (2, 4, 7, 8):
            self.assertIsNotNone(ql.shor_period(15, a).factors, f"a={a}")

    def test_non_coprime_choice_is_reported_not_crashed(self) -> None:
        res = ql.shor_period(15, 5)  # gcd(5,15)=5: the easy classical case
        self.assertIsNone(res.period)
        self.assertIn("gcd", res.note)

    def test_deterministic_function_is_the_precondition(self) -> None:
        # Shor needs f(x)=a^x mod n to be a function: same input, same output.
        for _ in range(3):
            self.assertEqual(pow(7, 4, 15), pow(7, 4, 15))
        # And the period really is where the sequence repeats.
        seq = [pow(2, x, 15) for x in range(8)]
        self.assertEqual(seq, [1, 2, 4, 8, 1, 2, 4, 8])


class LweTests(unittest.TestCase):
    def test_noise_free_lwe_has_exactly_one_candidate(self) -> None:
        # With e=0 the system is an ordinary linear system: s is unique.
        secret = [3, 4]
        samples = [[1, 2], [5, 6], [7, 8]]
        b = ql.lwe_encrypt(secret, samples, 17, [0, 0, 0])
        res = ql.lwe_decrypt_bruteforce(samples, b, 17)
        self.assertTrue(res.success)
        self.assertEqual(res.recovered, secret)
        self.assertEqual(res.candidates, 1)

    def test_noise_removes_the_periodic_function(self) -> None:
        # This is the structural difference from RSA, measured rather than
        # asserted: the same secret yields different ciphertexts.
        secret = [3, 4]
        samples = [[1, 2], [5, 6], [7, 8]]
        contrast = ql.determinism_contrast(secret, samples, 17, noise=1)
        self.assertEqual(contrast["distinct_outputs"], 3)
        # RSA, by contrast, is a function: one output, always.
        self.assertEqual(pow(1977, 17, 8633), pow(1977, 17, 8633))

    def test_exact_decoding_fails_once_noise_is_added(self) -> None:
        secret = [3, 4]
        samples = [[1, 2], [5, 6], [7, 8]]
        b = ql.lwe_encrypt(secret, samples, 17, [1, -1, 1])
        res = ql.lwe_decrypt_bruteforce(samples, b, 17)
        # Zero exact candidates is the *expected* result, not a bug: exact
        # solving is the wrong question for LWE.
        self.assertEqual(res.candidates, 0)

    def test_bdd_keeps_the_true_secret_and_narrows_candidates(self) -> None:
        rows = ql.bound_sweep(dim=2, q=17, noise=1, max_samples=6, bound=1, trials=40)
        # The true secret survives at every sample count.
        for row in rows:
            self.assertEqual(row["true_kept_rate"], 1.0)
        # More equations means fewer candidates — this is the security knob.
        self.assertGreater(rows[0]["avg_candidates"], rows[-1]["avg_candidates"])

    def test_small_parameter_lwe_is_breakable_and_we_say_so(self) -> None:
        # Honesty check: this lab must NOT claim that toy LWE is secure.
        rows = ql.bound_sweep(dim=2, q=17, noise=1, max_samples=6, bound=1, trials=40)
        self.assertLess(rows[-1]["avg_candidates"], 2.0)
        self.assertGreater(rows[-1]["search_space"], 100)

    def test_lwe_input_validation(self) -> None:
        with self.assertRaises(ValueError):
            ql.lwe_encrypt([1, 2], [[1, 2]], 17, [0, 0])
        with self.assertRaises(ValueError):
            ql.lwe_decrypt_bruteforce([], [], 17)
        with self.assertRaises(ValueError):
            ql.recover_with_bdd([[1, 2]], [3], 17, -1)


if __name__ == "__main__":
    unittest.main()
