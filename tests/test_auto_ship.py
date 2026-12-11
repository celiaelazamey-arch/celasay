"""Unit checks for the auto-ship safety boundary (no Git writes or network)."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import subprocess

import tools.auto_ship as auto_ship

from tools.auto_ship import COMMIT_PATTERN, ROOT as REPO_ROOT, scan_files


class AutoShipScannerTests(unittest.TestCase):
    def scan(self, name: str, content: bytes) -> list[str]:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
            with patch("tools.auto_ship.ROOT", root):
                return scan_files([Path(name)])

    def test_clean_text_passes(self) -> None:
        self.assertEqual(self.scan("src/sample.ts", b"export const ok = true;"), [])

    def test_environment_file_is_blocked_by_name(self) -> None:
        findings = self.scan(".env.preview", b"not a credential")
        self.assertIn("environment file", findings[0])

    def test_secret_marker_is_blocked(self) -> None:
        candidate = ("ghp" + "_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8").encode()
        findings = self.scan("src/sample.ts", candidate)
        self.assertIn("credential marker", findings[0])

    def test_placeholder_and_words_containing_sk_are_not_blocked(self) -> None:
        self.assertEqual(self.scan("src/sample.tsx", b'placeholder="sk-..."'), [])
        self.assertEqual(self.scan("package-lock.json", b"queue-microtask-1.2.3.tgz"), [])

    def test_openai_shaped_key_is_blocked(self) -> None:
        candidate = ("sk" + "-" + "a1B2c3D4e5F6g7H8i9J0").encode()
        self.assertIn("credential marker", self.scan("src/sample.ts", candidate)[0])

    # --- Detection: every provider the product can hold must be caught. -------
    # Values below are generated for the test, never real credentials, but each
    # one matches the provider's documented key format exactly.

    def test_provider_key_shapes_are_detected(self) -> None:
        samples = {
            "openai": "sk-" + "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI",
            "openai_project": "sk-proj-" + "aB3dE5gH7jK9mN1pQ3sT5vX7zA9c",
            "openai_admin": "sk-admin-" + "aB3dE5gH7jK9mN1pQ3sT5vX7z",
            "stripe": "sk_live_" + "aB3dE5gH7jK9mN1pQ3sT5vX7z",
            "stripe_restricted": "rk_test_" + "aB3dE5gH7jK9mN1pQ3sT5vX7z",
            "github": "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
            "github_oauth": "gho_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
            "github_fine_grained": "github_pat_" + "11ABCDEFG0aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI2kM",
            "google": "AIza" + "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q",
            "aws_akia": "AKIA" + "Z7Y2W9MN4BXK3PLQ",
            "aws_asia": "ASIA" + "Z7Y2W9MN4BXK3PLQ",
            "supabase_secret": "sb_secret_" + "aB3dE5gH7jK9mN1pQ3sT5v",
            "slack_bot": "xoxb-" + "123456789012-123456789012-aB3dE5gH7jK9mN1pQ3sT5vX7",
            "slack_user": "xoxp-" + "123456789012-123456789012-aB3dE5gH7jK9mN1pQ3sT5vX7",
            "twilio": "SK" + "0123456789abcdef0123456789abcdef",
        }
        for name, sample in samples.items():
            with self.subTest(provider=name):
                findings = self.scan("src/sample.ts", sample.encode())
                self.assertTrue(findings, f"{name} key shape was not detected")

    def test_jwt_and_private_key_are_detected(self) -> None:
        header = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"
        payload = "eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0"
        signature = "dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk"
        self.assertTrue(self.scan("src/s.ts", f"{header}.{payload}.{signature}".encode()))
        pem = "-----BEGIN " + "RSA PRIVATE KEY-----"
        self.assertTrue(self.scan("src/s.ts", pem.encode()))

    def test_credential_in_url_is_detected(self) -> None:
        url = "postgres://celasay:" + "aB3dE5gH7jK9mN1pQ3sT5vX7" + "@db.example.co/x"
        self.assertTrue(self.scan("src/s.ts", url.encode()))

    # --- Backstop: unknown providers still caught by name + entropy. --------
    def test_unknown_provider_secret_assignment_is_detected(self) -> None:
        content = 'const WEIRD_API_KEY = "Zx8Qv2Lp9Rt4Nb7Km1Wc6Hs3Jd5Fg0Ty";'
        self.assertTrue(self.scan("src/s.ts", content.encode()))

    # --- Precision: honest files must not be blocked. -----------------------
    def test_placeholders_and_ordinary_text_are_not_blocked(self) -> None:
        samples = [
            'placeholder="sk-..."',
            'const key = "sk-your-key-here";',
            'const token = "changeme";',
            "queue-microtask-1.2.3.tgz",
            'const selector = "#sk-main-content-wrapper-title";',
            'const hash = "9f2c7e1a4b8d3f6e0a5c2b9d7e4f1a8c";',
            "eyJhbGciOiJIUzI1NiJ9",  # a bare JOSE header is not a token
        ]
        for sample in samples:
            with self.subTest(sample=sample[:40]):
                self.assertEqual(self.scan("src/sample.ts", sample.encode()), [])

    def test_iam_identifiers_are_not_treated_as_credentials(self) -> None:
        # AGPA/AIDA/AROA are public identifiers; flagging them would block
        # honest code that documents a role or user ARN.
        for prefix in ("AGPA", "AIDA", "AROA"):
            sample = prefix + "Z7Y2W9MN4BXK3PLQ"
            with self.subTest(prefix=prefix):
                self.assertEqual(self.scan("src/s.ts", sample.encode()), [])

    def test_scanner_regexes_do_not_flag_themselves(self) -> None:
        # The scanner and its sibling security tool contain key *patterns*.
        for name in ("tools/auto_ship.py", "tools/verify_real.py"):
            with self.subTest(file=name):
                self.assertEqual(scan_files([Path(name)]), [])

    def test_blob_url_requires_lifecycle_isolation(self) -> None:
        uri = ("bl" + "ob" + ":https://example.test/id").encode()
        self.assertTrue(self.scan("src/sample.ts", uri))
        safe = uri + b" const objectUrl = URL.createObjectURL(file); URL.revokeObjectURL(objectUrl);"
        self.assertEqual(self.scan("src/sample.ts", safe), [])

    def test_commit_message_is_conventional(self) -> None:
        self.assertRegex("feat(2027): establish release automation", COMMIT_PATTERN)
        self.assertNotRegex("ship everything now", COMMIT_PATTERN)


    # --- The cases the previous round of tests missed (found in review). ------

    def test_real_key_wrapped_in_readable_words_is_still_detected(self) -> None:
        """A readable prefix must never launder a key past the scan.

        This is the exact bypass the first version had: the word filter looked
        at the whole value, so "prod-secret-key-<real key>" was skipped.
        """
        secret = "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI"
        wrappers = [
            "prod-secret-key-" + secret,
            "my-app-live-token-" + secret,
            "acme-corp-api-secret-" + secret,
            "staging-oauth-refresh-" + secret,
        ]
        for wrapped in wrappers:
            with self.subTest(wrapped=wrapped[:30]):
                findings = self.scan("src/s.ts", f'API_KEY = "{wrapped}"'.encode())
                self.assertTrue(findings, f"wrapped key escaped: {wrapped}")

    def test_long_english_prose_is_not_a_secret(self) -> None:
        """A long hyphenated English sentence must not fail the scan."""
        prose = (
            'const description = "the-old-battle-vote-secret-with-at-least-32-'
            'characters-is-kept-for-backward-compatibility-with-earlier-votes";'
        )
        self.assertEqual(self.scan("src/s.ts", prose.encode()), [])

    def test_low_entropy_secret_of_unknown_provider_is_detected(self) -> None:
        """Named-shape patterns need no entropy; unknown providers get a floor."""
        # 32 chars, only 12 distinct symbols — below the old 3.4 bit threshold
        # for some bodies, still unmistakably a key rather than a word.
        value = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4"
        findings = self.scan("src/s.ts", f'SERVICE_TOKEN = "{value}"'.encode())
        self.assertTrue(findings, "low-variety token escaped")

    def test_hex_digest_assigned_to_non_secret_name_is_not_blocked(self) -> None:
        content = 'const sha256 = "9f2c7e1a4b8d3f6e0a5c2b9d7e4f1a8c9f2c7e1a4b8d3f6e";'
        self.assertEqual(self.scan("src/s.ts", content.encode()), [])

    def test_allowlist_is_exact_paths_never_patterns(self) -> None:
        """The allowlist must name files; a directory or glob would hide files."""
        for entry in auto_ship.SCAN_ALLOWLIST:
            with self.subTest(entry=entry):
                self.assertNotIn("*", entry)
                self.assertFalse(entry.endswith("/"), "directory-wide allowlist")
                self.assertTrue(entry.endswith(".py") or entry.endswith(".tsx") or entry.endswith(".ts"))
                # An allowlisted path must exist in the tree.
                self.assertTrue((REPO_ROOT / entry).is_file(), f"stale allowlist entry: {entry}")

    def test_allowlisted_file_still_gets_the_blob_url_check(self) -> None:
        """Allowlisting a file skips credential shapes, not unrelated safety."""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tests").mkdir(parents=True)
            (root / "tests/piiGuard.test.ts").write_text(
                "const url = " + "bl" + "ob:https://example.test/x;", encoding="utf-8"
            )
            with patch("tools.auto_ship.ROOT", root):
                findings = scan_files([Path("tests/piiGuard.test.ts")])
        self.assertTrue(any("unisolated blob URL" in f for f in findings))


class GitShipMergeGuardTests(unittest.TestCase):
    """The pre-push merge is a safety gate; the first-push shortcut must not
    weaken it for branches that DO exist on the remote."""

    def _run_ship(self, remote_heads_output: str, pull_fails: bool) -> list[tuple]:
        calls: list[tuple] = []

        class Result:
            def __init__(self, stdout: str = "", returncode: int = 0) -> None:
                self.stdout = stdout
                self.stderr = ""
                self.returncode = returncode

        def fake_run(cmd, capture=False, check=True, **kwargs):
            calls.append(tuple(cmd))
            if cmd[:3] == ("git", "diff", "--cached"):
                return Result("src/sample.ts\0")
            if cmd[:2] == ("git", "ls-remote"):
                return Result(remote_heads_output)
            if cmd[:2] == ("git", "pull") and pull_fails:
                raise subprocess.CalledProcessError(1, cmd)
            if cmd[:2] == ("git", "push"):
                return Result(returncode=0)
            return Result()

        with patch("tools.auto_ship.run", side_effect=fake_run), \
             patch("tools.auto_ship.current_branch_and_origin", return_value="feature/x"), \
             patch("tools.auto_ship.ensure_git_identity"), \
             patch("tools.auto_ship.changed_paths", return_value=[Path("src/sample.ts")]), \
             patch("tools.auto_ship.scan_files", return_value=[]):
            auto_ship.git_ship("feat(x): ship it", [])
        return calls

    def test_existing_remote_branch_is_fetched_and_rebased(self) -> None:
        calls = self._run_ship("abc123\trefs/heads/feature/x\n", pull_fails=False)
        self.assertIn(("git", "fetch", "origin", "feature/x"), calls)
        self.assertIn(("git", "pull", "--rebase", "origin", "feature/x"), calls)

    def test_rebase_conflict_aborts_and_stops_before_push(self) -> None:
        with self.assertRaises(subprocess.CalledProcessError):
            self._run_ship("abc123\trefs/heads/feature/x\n", pull_fails=True)
        calls = self._run_ship_with_abort()
        self.assertIn(("git", "rebase", "--abort"), calls)
        self.assertNotIn(("git", "push", "origin", "feature/x"), calls)

    def _run_ship_with_abort(self) -> list[tuple]:
        calls: list[tuple] = []

        class Result:
            def __init__(self, stdout: str = "", returncode: int = 0) -> None:
                self.stdout = stdout
                self.stderr = ""
                self.returncode = returncode

        def fake_run(cmd, capture=False, check=True, **kwargs):
            calls.append(tuple(cmd))
            if cmd[:3] == ("git", "diff", "--cached"):
                return Result("src/sample.ts\0")
            if cmd[:2] == ("git", "ls-remote"):
                return Result("abc123\trefs/heads/feature/x\n")
            if cmd[:2] == ("git", "pull"):
                raise subprocess.CalledProcessError(1, cmd)
            if cmd[:2] == ("git", "push"):
                return Result(returncode=0)
            return Result()

        with patch("tools.auto_ship.run", side_effect=fake_run), \
             patch("tools.auto_ship.current_branch_and_origin", return_value="feature/x"), \
             patch("tools.auto_ship.ensure_git_identity"), \
             patch("tools.auto_ship.changed_paths", return_value=[Path("src/sample.ts")]), \
             patch("tools.auto_ship.scan_files", return_value=[]):
            try:
                auto_ship.git_ship("feat(x): ship it", [])
            except subprocess.CalledProcessError:
                pass
        return calls

    def test_unreachable_origin_refuses_to_ship_even_if_branch_might_be_new(self) -> None:
        # A network error is not proof that the branch is new. Fail closed:
        # pushing blind could overwrite a colleague's commits on that branch.
        class Failing:
            stdout = ""
            stderr = "fatal: unable to access 'https://github.com/...': timeout"
            returncode = 128

        def fake_run(cmd, capture=False, check=True, **kwargs):
            if cmd[:3] == ("git", "diff", "--cached"):
                r = Failing(); r.stdout = "src/sample.ts\0"; r.returncode = 0; return r
            if cmd[:2] == ("git", "ls-remote"):
                return Failing()
            r = Failing(); r.returncode = 0; r.stdout = ""; return r

        with patch("tools.auto_ship.run", side_effect=fake_run), \
             patch("tools.auto_ship.current_branch_and_origin", return_value="feature/x"), \
             patch("tools.auto_ship.ensure_git_identity"), \
             patch("tools.auto_ship.changed_paths", return_value=[Path("src/sample.ts")]), \
             patch("tools.auto_ship.scan_files", return_value=[]):
            with self.assertRaises(Exception) as caught:
                auto_ship.git_ship("feat(x): ship it", [])
        self.assertIn("cannot reach origin", str(caught.exception))

    def test_new_branch_skips_fetch_but_still_pushes(self) -> None:
        calls = self._run_ship("", pull_fails=False)
        self.assertNotIn(("git", "fetch", "origin", "feature/x"), calls)
        self.assertNotIn(("git", "pull", "--rebase", "origin", "feature/x"), calls)
        self.assertIn(("git", "push", "origin", "feature/x"), calls)

if __name__ == "__main__":
    unittest.main()
