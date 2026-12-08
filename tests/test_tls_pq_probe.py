#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tests for tools/tls_pq_probe.py.

The dangerous failure mode of a probe like this is not crashing: it is
reporting a confident verdict it did not measure. These tests pin the
separation between "the server refuses" and "we could not ask".
"""

from __future__ import annotations

import contextlib
import io
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import tls_pq_probe as probe  # noqa: E402


def fake_run(stdout: str = "", stderr: str = "", returncode: int = 0):
    """Stand-in for subprocess.run with the attributes probe_host reads."""
    completed = mock.Mock()
    completed.stdout = stdout
    completed.stderr = stderr
    completed.returncode = returncode
    return completed


class VerdictSeparationTests(unittest.TestCase):
    def test_classical_group_is_classical_only(self) -> None:
        out = (
            "Server Temp Key: X25519, 253 bits\n"
            "New, TLSv1.3, Cipher is TLS_AES_128_GCM_SHA256\n"
            "    Protocol  : TLSv1.3\n"
        )
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", return_value=fake_run(stdout=out)):
            res = probe.probe_host("example.test")
        self.assertEqual(res["verdict"], "CLASSICAL_ONLY")
        self.assertEqual(res["group"], "X25519")

    def test_pq_group_is_detected(self) -> None:
        out = (
            "Server Temp Key: X25519MLKEM768, 1216 bits\n"
            "New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384\n"
        )
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", return_value=fake_run(stdout=out)):
            res = probe.probe_host("example.test")
        self.assertEqual(res["verdict"], "PQ_HYBRID")

    def test_no_handshake_is_unreachable_not_classical(self) -> None:
        # The critical case: a blocked host must never be reported as
        # "classical crypto", which would be a security claim we did not make.
        err = (
            "error:0A000126:SSL routines:ssl3_read_n:unexpected eof while reading\n"
            "no peer certificate available\n"
            "New, (NONE), Cipher is (NONE)\n"
        )
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", return_value=fake_run(stderr=err)):
            res = probe.probe_host("celasay.vercel.app")
        self.assertEqual(res["verdict"], "UNREACHABLE")
        self.assertIsNone(res["group"])
        self.assertIn("ليست نتيجة أمنية", res["reason"])

    def test_unresolvable_name_is_dns_failed_not_unreachable(self) -> None:
        # A domain that does not exist is a different fact from a blocked one.
        err = (
            "error:10080002:BIO routines:BIO_lookup_ex:system lib:"
            "../crypto/bio/bio_addr.c:746:Name or service not known\n"
            "connect:errno=0\n"
        )
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", return_value=fake_run(stderr=err)):
            res = probe.probe_host("celasay.pro")
        self.assertEqual(res["verdict"], "DNS_FAILED")

    def test_timeout_is_unreachable_with_reason(self) -> None:
        import subprocess

        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", side_effect=subprocess.TimeoutExpired(cmd="openssl", timeout=1)):
            res = probe.probe_host("slow.test", timeout=1)
        self.assertEqual(res["verdict"], "UNREACHABLE")
        self.assertIn("انتهى الوقت", res["reason"])

    def test_missing_openssl_is_no_tool(self) -> None:
        with mock.patch("shutil.which", return_value=None):
            res = probe.probe_host("anything.test")
        self.assertEqual(res["verdict"], "NO_TOOL")


class ClientCapabilityTests(unittest.TestCase):
    def test_client_without_mlkem_reports_false(self) -> None:
        listing = "{ 1.3.101.110, X25519 } @ default\n  ECDH @ default\n"
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", return_value=fake_run(stdout=listing)):
            info = probe.inspect_openssl()
        self.assertTrue(info["available"])
        self.assertFalse(info["supports_mlkem"])

    def test_client_with_mlkem_reports_true(self) -> None:
        listing = "{ 1.3.101.110, X25519MLKEM768 } @ default\n"
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run", return_value=fake_run(stdout=listing)):
            info = probe.inspect_openssl()
        self.assertTrue(info["supports_mlkem"])

    def test_all_unmeasured_exits_two(self) -> None:
        # Exit 2 means "not measured", following this repo's convention that an
        # unconfigured probe is not a failure and must not look like success.
        err = "no peer certificate available\nNew, (NONE), Cipher is (NONE)\n"
        listing = "X25519 @ default\n"
        with mock.patch("shutil.which", return_value="/usr/bin/openssl"), \
             mock.patch("subprocess.run",
                        side_effect=lambda *a, **k: fake_run(stdout=listing) if "list" in a[0]
                        else fake_run(stderr=err)), \
             contextlib.redirect_stdout(io.StringIO()):
            code = probe.main(["blocked.test"])
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
