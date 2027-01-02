#!/usr/bin/env python3
"""Real, executable system-capability layer for Celasay.

No simulation: every reported capability is backed by an actual binary found on
PATH that answered `--version`, and every command below executes that binary
directly (argv list, never a shell string). Missing binaries are reported as
`missing` — never stubbed or faked.

Usage:
  python3 tools/system_tools.py probe
  python3 tools/system_tools.py check [--require ffmpeg sqlite3]
  python3 tools/system_tools.py sqlite-query <db> <read-only-sql>
  python3 tools/system_tools.py media-info <media-file>
  python3 tools/system_tools.py media-thumb <media-file> <png-output>
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Sequence

# Declared system tools. `devcontainer-only` tools stay declared for Codespaces
# when the local runtime cannot provide a real binary; probe never fakes them.
TOOLS: tuple[str, ...] = ("ffmpeg", "sqlite3", "zsh", "pwsh", "jq", "rg")
VERSION_FLAG: dict[str, str] = {name: "--version" for name in TOOLS}
VERSION_FLAG["ffmpeg"] = "-version"


def run_binary(argv: Sequence[str], timeout: int = 20) -> subprocess.CompletedProcess[str]:
    """Execute a real binary with fixed argv; raise if absent."""
    if not argv or not shutil.which(argv[0]):
        raise RuntimeError(f"binary not available on PATH: {argv[0]}")
    return subprocess.run(
        list(argv),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def probe(tools: Sequence[str] = TOOLS) -> dict[str, dict[str, str]]:
    """Return live availability + observed version for each declared tool."""
    report: dict[str, dict[str, str]] = {}
    for name in tools:
        path = shutil.which(name)
        if path is None:
            report[name] = {"status": "missing", "path": "", "version": ""}
            continue
        try:
            proc = run_binary([name, VERSION_FLAG.get(name, "--version")], timeout=10)
            lines = (proc.stdout + "\n" + proc.stderr).splitlines()
            version = next((line.strip() for line in lines if line.strip()), "")
            ok = proc.returncode == 0 and bool(version)
            report[name] = {
                "status": "available" if ok else "broken",
                "path": path,
                "version": version[:200],
            }
        except (OSError, subprocess.SubprocessError) as exc:
            report[name] = {"status": "broken", "path": path, "version": str(exc)[:200]}
    return report


def require_binary(name: str) -> str:
    path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"required binary is not installed: {name}")
    return path


def sqlite_query(db: str, sql: str) -> int:
    """Run a real read-only SQLite query via the sqlite3 CLI, JSON output."""
    require_binary("sqlite3")
    if db != ":memory:" and not Path(db).is_file():
        raise RuntimeError(f"database file not found: {db}")
    proc = run_binary(["sqlite3", "-readonly", "-json", db, sql])
    if proc.stdout:
        sys.stdout.write(proc.stdout)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr)
    return proc.returncode


def media_info(media_file: str) -> int:
    """Probe real media streams with ffmpeg (no output file is written)."""
    require_binary("ffmpeg")
    if not Path(media_file).is_file():
        raise RuntimeError(f"media file not found: {media_file}")
    proc = run_binary(["ffmpeg", "-hide_banner", "-i", media_file])
    interesting = [
        line.strip()
        for line in proc.stderr.splitlines()
        if "Duration:" in line or "Stream #" in line
    ]
    if not interesting:
        sys.stderr.write(proc.stderr)
        return 1
    for line in interesting:
        print(line)
    return 0


def media_thumb(media_file: str, output: str) -> int:
    """Extract the first real video/image frame with ffmpeg."""
    require_binary("ffmpeg")
    if not Path(media_file).is_file():
        raise RuntimeError(f"media file not found: {media_file}")
    proc = run_binary(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                       "-i", media_file, "-frames:v", "1", output])
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr)
    return proc.returncode


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("probe", help="report live availability and versions")
    check = sub.add_parser("check", help="report availability; fail on broken or missing --require")
    check.add_argument("--require", nargs="*", default=[], choices=list(TOOLS))
    q = sub.add_parser("sqlite-query", help="read-only SQLite query as JSON")
    q.add_argument("db")
    q.add_argument("sql")
    info = sub.add_parser("media-info", help="probe media streams with ffmpeg")
    info.add_argument("media_file")
    thumb = sub.add_parser("media-thumb", help="extract first frame with ffmpeg")
    thumb.add_argument("media_file")
    thumb.add_argument("output")

    args = parser.parse_args(argv)
    if args.command == "sqlite-query":
        return sqlite_query(args.db, args.sql)
    if args.command == "media-info":
        return media_info(args.media_file)
    if args.command == "media-thumb":
        return media_thumb(args.media_file, args.output)

    report = probe()
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if args.command == "check":
        broken = [name for name, info in report.items() if info["status"] == "broken"]
        missing_required = [name for name in args.require if report[name]["status"] != "available"]
        if broken or missing_required:
            sys.stderr.write(
                "system tools check failed: broken="
                f"{broken or 'none'}, missing required={missing_required or 'none'}\n"
            )
            return 1
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, subprocess.SubprocessError, OSError) as exc:
        sys.stderr.write(f"error: {exc}\n")
        sys.exit(1)
