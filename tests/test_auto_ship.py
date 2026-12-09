"""Unit checks for the auto-ship safety boundary (no Git writes or network)."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from tools.auto_ship import COMMIT_PATTERN, scan_files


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
        candidate = ("ghp" + "_" + "exampletoken").encode()
        findings = self.scan("src/sample.ts", candidate)
        self.assertIn("credential marker", findings[0])

    def test_blob_url_requires_lifecycle_isolation(self) -> None:
        uri = ("bl" + "ob" + ":https://example.test/id").encode()
        self.assertTrue(self.scan("src/sample.ts", uri))
        safe = uri + b" const objectUrl = URL.createObjectURL(file); URL.revokeObjectURL(objectUrl);"
        self.assertEqual(self.scan("src/sample.ts", safe), [])

    def test_commit_message_is_conventional(self) -> None:
        self.assertRegex("feat(2027): establish release automation", COMMIT_PATTERN)
        self.assertNotRegex("ship everything now", COMMIT_PATTERN)


if __name__ == "__main__":
    unittest.main()
