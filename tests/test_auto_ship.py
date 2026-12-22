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

    # --- The design rule: no value is skipped because of how it looks. -------
    # Each case below once slipped through under an appearance rule. They are
    # kept as a permanent reminder that the rule was the bug.

    def test_no_value_is_skipped_for_looking_like_words(self) -> None:
        cases = {
            "readable prefix": 'API_KEY = "prod-secret-key-aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI"',
            "hyphenated sentence": 'SECRET = "my-super-secret-value-with-many-hyphens-and-few-digits"',
            "no digits": 'TOKEN = "abcdefghijklmnopqrstuvwx"',
            "low variety": 'API_TOKEN = "aaaaaaaaaaaabbbbbbbbbbbb"',
            "says example": 'API_KEY = "example-aB3dE5gH7jK9mN1pQ3sT5vX7"',
            "says fixture": 'SECRET = "fixture-aB3dE5gH7jK9mN1pQ3sT5vX7z"',
            "says dummy": 'TOKEN = "dummy-Zx8Qv2Lp9Rt4Nb7Km1Wc6Hs3J"',
            "says placeholder": 'CREDENTIAL = "placeholder-value-abcdef1234567890"',
            "short token": 'SECRET = "abc123def456ghi789"',
            "single long word": 'TOKEN = "supercalifragilisticexpialidocious"',
            "long hex": 'API_KEY = "9f2c7e1a4b8d3f6e0a5c2b9d7e4f1a8c"',
        }
        for label, content in cases.items():
            with self.subTest(case=label):
                self.assertTrue(self.scan("s.ts", content.encode()), f"{label} escaped")

    def test_provider_shapes_are_detected(self) -> None:
        samples = {
            "openai": "sk-" + "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI",
            "openai_project": "sk-proj-" + "aB3dE5gH7jK9mN1pQ3sT5vX7zA9c",
            "stripe": "sk_live_" + "aB3dE5gH7jK9mN1pQ3sT5vX7z",
            "github": "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
            "github_fine_grained": "github_pat_" + "11ABCDEFG0aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI2kM",
            "google": "AIza" + "SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q",
            "aws": "AKIA" + "Z7Y2W9MN4BXK3PLQ",
            "supabase": "sb_secret_" + "aB3dE5gH7jK9mN1pQ3sT5v",
            "slack": "xoxb-" + "123456789012-123456789012-aB3dE5gH7jK9mN1pQ3sT5vX7",
            "twilio": "SK" + "0123456789abcdef0123456789abcdef",
            "private_key": "-----BEGIN " + "RSA PRIVATE KEY-----",
            "db_url": "postgres://celasay:" + "aB3dE5gH7jK9mN1pQ3sT5vX7" + "@db.example.co/x",
        }
        for name, sample in samples.items():
            with self.subTest(provider=name):
                self.assertTrue(self.scan("s.ts", sample.encode()), f"{name} escaped")

    # --- Waivers: one value, one file, by hash. ------------------------------

    def test_waiver_silences_exactly_one_value(self) -> None:
        value = "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI"
        ledger = (
            "path\tvalue_sha256\treason\n"
            f"tests/fixture.test.ts\t{auto_ship.value_hash(value.encode())}\tfixture\n"
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tests").mkdir(parents=True)
            (root / "tools").mkdir(parents=True)
            (root / "tools/secret-waivers.tsv").write_text(ledger, encoding="utf-8")
            (root / "tests/fixture.test.ts").write_text(
                f'TOKEN = "{value}"', encoding="utf-8"
            )
            with patch("tools.auto_ship.ROOT", root):
                self.assertEqual(scan_files([Path("tests/fixture.test.ts")]), [])

    def test_waiver_does_not_cover_a_new_value_in_the_same_file(self) -> None:
        """The whole point: adding a key to a test file must not ride an old waiver."""
        waived = "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI"
        fresh = "Zx8Qv2Lp9Rt4Nb7Km1Wc6Hs3Jd5Fg0Ty"
        ledger = (
            "path\tvalue_sha256\treason\n"
            f"tests/fixture.test.ts\t{auto_ship.value_hash(waived.encode())}\tfixture\n"
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tests").mkdir(parents=True)
            (root / "tools").mkdir(parents=True)
            (root / "tools/secret-waivers.tsv").write_text(ledger, encoding="utf-8")
            (root / "tests/fixture.test.ts").write_text(
                f'API_KEY = "{waived}"\nOTHER_TOKEN = "{fresh}"', encoding="utf-8"
            )
            with patch("tools.auto_ship.ROOT", root):
                findings = scan_files([Path("tests/fixture.test.ts")])
        self.assertEqual(len(findings), 1, "only the unwaived value may be reported")
        self.assertIn(auto_ship.value_hash(fresh.encode()), findings[0])

    def test_waiver_without_reason_is_rejected(self) -> None:
        ledger = "path\tvalue_sha256\treason\ntests/x.test.ts\tabc123\t\n"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tools").mkdir(parents=True)
            (root / "tools/secret-waivers.tsv").write_text(ledger, encoding="utf-8")
            with patch("tools.auto_ship.ROOT", root):
                with self.assertRaises(Exception):
                    auto_ship.load_waivers()

    def test_ledger_has_no_pattern_or_directory_entries(self) -> None:
        for path, _digest, reason in [
            (line.split("\t")[0], line.split("\t")[1], line.split("\t")[2])
            for line in (auto_ship.ROOT / auto_ship.WAIVERS_PATH).read_text(encoding="utf-8").splitlines()
            if line and not line.startswith("#") and not line.startswith("path\t")
        ]:
            with self.subTest(entry=path):
                self.assertNotIn("*", path)
                self.assertFalse(path.endswith("/"))
                self.assertTrue((auto_ship.ROOT / path).is_file(), f"dangling waiver: {path}")
                self.assertTrue(reason.strip(), "waiver must state a reason")

    def test_allowlist_mechanism_no_longer_exists(self) -> None:
        """A file-level skip is the bug this design replaced; it must not return."""
        self.assertFalse(hasattr(auto_ship, "SCAN_ALLOWLIST"))
        self.assertFalse(hasattr(auto_ship, "looks_like_secret"))

    def test_blob_url_requires_lifecycle_isolation(self) -> None:
        uri = ("bl" + "ob" + ":https://example.test/id").encode()
        self.assertTrue(self.scan("src/sample.ts", uri))
        safe = uri + b" const objectUrl = URL.createObjectURL(file); URL.revokeObjectURL(objectUrl);"
        self.assertEqual(self.scan("src/sample.ts", safe), [])

    def test_commit_message_is_conventional(self) -> None:
        self.assertRegex("feat(2027): establish release automation", COMMIT_PATTERN)
        self.assertNotRegex("ship everything now", COMMIT_PATTERN)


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


class AutoShipGatesTests(unittest.TestCase):
    def test_gates_include_audit_first_and_python_check_in_ten_gate_order(self) -> None:
        self.assertEqual(len(auto_ship.GATES), 10)
        self.assertEqual(auto_ship.GATES[0], ("npm", "audit", "--audit-level=high"))
        self.assertIn(("npm", "run", "python:check"), auto_ship.GATES)
        self.assertNotIn(("npm", "run", "verify:python"), auto_ship.GATES)
        self.assertEqual(
            auto_ship.GATES.index(("npm", "run", "python:check")),
            4,
        )

    def test_run_gates_validates_readiness_by_command_not_old_index(self) -> None:
        class Result:
            def __init__(self, stdout: str = "") -> None:
                self.stdout = stdout

        def fake_run(cmd, capture=False, check=True, **kwargs):
            if tuple(cmd) == ("node", "tools/readinessScore.mjs", "--json"):
                return Result('{"total": 8, "max": 8}')
            return Result("ok")

        with patch("tools.auto_ship.run", side_effect=fake_run):
            results = auto_ship.run_gates()
        self.assertEqual(len(results), 10)
        self.assertEqual(results[0]["command"], "npm audit --audit-level=high")
        self.assertEqual(results[4]["command"], "npm run python:check")
        self.assertEqual(results[6]["command"], "node tools/readinessScore.mjs --json")


if __name__ == "__main__":
    unittest.main()
