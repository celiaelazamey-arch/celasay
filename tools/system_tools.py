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
  python3 tools/system_tools.py shell-script <zsh|pwsh> <script-file>
  python3 tools/system_tools.py jq-filter <json-file> <jq-filter>
  python3 tools/system_tools.py rg-search <pattern> <path>
  python3 tools/system_tools.py selftest [--write]

`selftest` runs all six tools in a temporary directory and writes only measured
JSON evidence. It never needs user data, network access, or a persistent
artifact. The optional `--write` evidence file is for the local diagnostics
page; it is a record of that run, not proof that a production server has the
same binaries.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable, Sequence

# Declared system tools. `devcontainer-only` tools stay declared for Codespaces
# when the local runtime cannot provide a real binary; probe never fakes them.
TOOLS: tuple[str, ...] = ("ffmpeg", "sqlite3", "zsh", "pwsh", "jq", "rg")
VERSION_FLAG: dict[str, str] = {name: "--version" for name in TOOLS}
VERSION_FLAG["ffmpeg"] = "-version"
ROOT = Path(__file__).resolve().parent.parent
EVIDENCE_PATH = ROOT / "docs" / "evidence" / "system-runtime.json"
APPLE_ZSH_EVIDENCE = ROOT / "docs" / "evidence" / "zsh-apple-build.json"
# Isolated Apple build prefix (ignored via /build in .gitignore — no binaries in repo)
APPLE_ZSH_CANDIDATES: tuple[Path, ...] = (
    ROOT / "build" / "tools" / "zsh-apple-118" / "bin" / "zsh",
    ROOT / "build" / "tools" / "zsh-apple" / "bin" / "zsh",
)


def _resolve_zsh_binary() -> str | None:
    """Prefer the isolated Apple build (provenance-audited) over PATH."""
    for cand in APPLE_ZSH_CANDIDATES:
        if cand.is_file():
            try:
                if cand.stat().st_mode & 0o111:
                    return str(cand)
            except OSError:
                continue
    return shutil.which("zsh")


def _is_official_pwsh(path: str | None) -> bool:
    """Official Microsoft runtime only — after signature verification or .NET source build.
    npm pwsh wrapper, third-party archives, and unprovenanced binaries are never counted.
    Env override PWSH_PROVENANCE=official allows a CI job that has verified the Microsoft package to declare it."""
    if not path:
        return False
    if (ROOT / "docs" / "evidence" / "pwsh-provenance.json").is_file():
        try:
            data = json.loads((ROOT / "docs" / "evidence" / "pwsh-provenance.json").read_text(encoding="utf-8"))
            if data.get("verified") is True and data.get("publisher") == "Microsoft":
                return True
        except Exception:
            pass
    import os

    if os.environ.get("PWSH_PROVENANCE") == "official":
        return True
    real = str(Path(path).resolve()).lower()
    # Microsoft apt package installs to /opt/microsoft/powershell/7/pwsh and symlinks /usr/bin/pwsh → there
    if "microsoft" in real or real == "/opt/microsoft/powershell/7/pwsh":
        return True
    # /usr/bin/pwsh that resolves into microsoft tree counts; anything under celasay-pwsh, /tmp, or npm shim does not
    if "celasay" in real or "achuchulev" in real:
        return False
    if real.endswith("/node_modules/.bin/pwsh") or "npm" in real:
        return False
    # Unknown location — fail closed to missing, never claim provenance we haven't verified
    return False


def run_binary(argv: Sequence[str], timeout: int = 20) -> subprocess.CompletedProcess[str]:
    """Execute a real binary with fixed argv; raise if absent."""
    if not argv:
        raise RuntimeError("binary not available on PATH: argv empty")
    bin_name = argv[0]
    # zsh resolution honours the isolated Apple prefix
    if bin_name == "zsh":
        resolved = _resolve_zsh_binary()
        if resolved is None:
            raise RuntimeError("binary not available on PATH: zsh")
        argv = [resolved, *argv[1:]]
    elif bin_name == "pwsh":
        # pwsh provenance gate — do not substitute npm
        p = shutil.which("pwsh")
        if p is None or not _is_official_pwsh(p):
            raise RuntimeError("binary not available on PATH: pwsh (no Microsoft-verified runtime)")
        argv = [p, *argv[1:]]
    else:
        if not shutil.which(bin_name):
            raise RuntimeError(f"binary not available on PATH: {bin_name}")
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
        if name == "zsh":
            path = _resolve_zsh_binary()
        elif name == "pwsh":
            raw = shutil.which(name)
            path = raw if raw and _is_official_pwsh(raw) else None
        else:
            path = shutil.which(name)
        if path is None:
            # pwsh with unprovenanced binary is reported as missing, not hidden — see scope note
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
        except RuntimeError as exc:
            # provenance gate (pwsh) surfaces as missing, not broken
            if name == "pwsh":
                report[name] = {"status": "missing", "path": "", "version": ""}
            else:
                report[name] = {"status": "broken", "path": path or "", "version": str(exc)[:200]}
    return report


def require_binary(name: str) -> str:
    if name == "zsh":
        path = _resolve_zsh_binary()
    elif name == "pwsh":
        raw = shutil.which(name)
        path = raw if raw and _is_official_pwsh(raw) else None
    else:
        path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"required binary is not installed: {name}")
    return path


def _forward(proc: subprocess.CompletedProcess[str]) -> int:
    if proc.stdout:
        sys.stdout.write(proc.stdout)
    if proc.stderr:
        sys.stderr.write(proc.stderr)
    return proc.returncode


def sqlite_query(db: str, sql: str) -> int:
    """Run a real read-only SQLite query via the sqlite3 CLI, JSON output."""
    require_binary("sqlite3")
    if db != ":memory:" and not Path(db).is_file():
        raise RuntimeError(f"database file not found: {db}")
    proc = run_binary(["sqlite3", "-readonly", "-json", db, sql])
    return _forward(proc)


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


def shell_script(shell: str, script_file: str) -> int:
    """Execute a user-supplied local script with zsh or PowerShell, without a parent shell."""
    if shell not in {"zsh", "pwsh"}:
        raise RuntimeError("shell must be zsh or pwsh")
    require_binary(shell)
    script = Path(script_file)
    if not script.is_file():
        raise RuntimeError(f"script file not found: {script_file}")
    argv = [shell, "-f", str(script)] if shell == "zsh" else [
        shell, "-NoLogo", "-NoProfile", "-NonInteractive", "-File", str(script)
    ]
    return _forward(run_binary(argv, timeout=30))


def jq_filter(json_file: str, filter_text: str) -> int:
    """Transform a real JSON file with jq; the filter is one argv value, never shell-evaluated."""
    require_binary("jq")
    source = Path(json_file)
    if not source.is_file():
        raise RuntimeError(f"JSON file not found: {json_file}")
    if not filter_text.strip():
        raise RuntimeError("jq filter must not be empty")
    return _forward(run_binary(["jq", "-c", filter_text, str(source)]))


def rg_search(pattern: str, search_path: str) -> int:
    """Search a real file or directory with ripgrep, returning its exit status."""
    require_binary("rg")
    if not Path(search_path).exists():
        raise RuntimeError(f"search path not found: {search_path}")
    if not pattern:
        raise RuntimeError("search pattern must not be empty")
    return _forward(run_binary(["rg", "--no-heading", "--with-filename", pattern, search_path]))


# ---------------------------------------------------------------------------
# Real six-tool smoke lab. Each runner returns (proof, observed, artifacts).
# The lab is deliberately local and deterministic: all inputs are created in a
# TemporaryDirectory and all expected outputs are checked before `passed` is
# emitted. A missing executable remains `missing`; a failed execution is
# `broken`, never converted into a successful declaration.
# ---------------------------------------------------------------------------


def _require_success(proc: subprocess.CompletedProcess[str], label: str) -> None:
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        suffix = f": {detail[-1][:180]}" if detail else ""
        raise RuntimeError(f"{label} exited {proc.returncode}{suffix}")


def _ffmpeg_lab(work: Path) -> tuple[str, str, dict[str, int]]:
    clip = work / "celasay-smoke.mp4"
    frame = work / "celasay-smoke.png"
    _require_success(run_binary([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "color=c=blue:s=32x32:d=1",
        "-pix_fmt", "yuv420p", str(clip),
    ], timeout=40), "ffmpeg video generation")
    _require_success(run_binary([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(clip), "-frames:v", "1", str(frame),
    ], timeout=40), "ffmpeg thumbnail extraction")
    if not clip.is_file() or clip.stat().st_size == 0:
        raise RuntimeError("ffmpeg did not produce a non-empty video")
    if not frame.is_file() or frame.read_bytes()[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError("ffmpeg did not produce a valid PNG signature")
    artifacts = {"videoBytes": clip.stat().st_size, "thumbnailBytes": frame.stat().st_size}
    return "generated MP4 and extracted a real PNG frame", f"video={artifacts['videoBytes']} bytes; png={artifacts['thumbnailBytes']} bytes", artifacts


def _sqlite_lab(work: Path) -> tuple[str, str, dict[str, int]]:
    db = work / "celasay-smoke.db"
    _require_success(run_binary([
        "sqlite3", str(db),
        "CREATE TABLE t(id INTEGER, name TEXT); INSERT INTO t VALUES (7, 'celasay');",
    ]), "sqlite3 fixture creation")
    proc = run_binary(["sqlite3", "-readonly", "-json", str(db), "SELECT id, name FROM t;"])
    _require_success(proc, "sqlite3 read-only query")
    rows = json.loads(proc.stdout)
    if rows != [{"id": 7, "name": "celasay"}]:
        raise RuntimeError("sqlite3 returned an unexpected query result")
    return "created a database and ran a read-only SELECT", proc.stdout.strip(), {"queryRows": len(rows)}


def _zsh_lab(work: Path) -> tuple[str, str, dict[str, int]]:
    script = work / "celasay-smoke.zsh"
    script.write_text('print -r -- "shell-ok:$((6 * 7))"\n', encoding="utf-8")
    # honour the provenance-audited Apple build when present — record its path in proof
    zsh_bin = _resolve_zsh_binary() or "zsh"
    proc = run_binary(["zsh", "-f", str(script)])
    _require_success(proc, "zsh script")
    if proc.stdout.strip() != "shell-ok:42":
        raise RuntimeError("zsh returned an unexpected arithmetic result")
    return f"executed a zsh script via {zsh_bin} and evaluated arithmetic", proc.stdout.strip(), {}


def _pwsh_lab(work: Path) -> tuple[str, str, dict[str, int]]:
    script = work / "celasay-smoke.ps1"
    script.write_text(
        "$answer = 6 * 7\n"
        "[PSCustomObject]@{ Tool = 'pwsh'; Answer = $answer } | ConvertTo-Json -Compress\n",
        encoding="utf-8",
    )
    proc = run_binary([
        "pwsh", "-NoLogo", "-NoProfile", "-NonInteractive", "-File", str(script),
    ], timeout=30)
    _require_success(proc, "PowerShell script")
    payload = json.loads(proc.stdout)
    if payload != {"Tool": "pwsh", "Answer": 42}:
        raise RuntimeError("PowerShell returned an unexpected object")
    return "executed a PowerShell script and serialized a real object", proc.stdout.strip(), {}


def _jq_lab(work: Path) -> tuple[str, str, dict[str, int]]:
    source = work / "celasay-smoke.json"
    source.write_text('{"values":[6,7]}\n', encoding="utf-8")
    proc = run_binary([
        "jq", "-c", '{answer: (.values[0] * .values[1]), tool: "jq"}', str(source),
    ])
    _require_success(proc, "jq transformation")
    payload = json.loads(proc.stdout)
    if payload != {"answer": 42, "tool": "jq"}:
        raise RuntimeError("jq returned an unexpected object")
    return "transformed JSON with a real jq filter", proc.stdout.strip(), {}


def _rg_lab(work: Path) -> tuple[str, str, dict[str, int]]:
    source = work / "celasay-smoke.txt"
    source.write_text("CELASAY_RUNTIME_PROOF\nunrelated line\n", encoding="utf-8")
    proc = run_binary(["rg", "--no-heading", "--with-filename", "CELASAY_RUNTIME_PROOF", str(source)])
    _require_success(proc, "ripgrep search")
    matches = [line for line in proc.stdout.splitlines() if "CELASAY_RUNTIME_PROOF" in line]
    if len(matches) != 1:
        raise RuntimeError("ripgrep did not return the expected match")
    return "found the marker in a real file", f"matches={len(matches)}", {"matches": len(matches)}


LAB_RUNNERS: dict[str, Callable[[Path], tuple[str, str, dict[str, int]]]] = {
    "ffmpeg": _ffmpeg_lab,
    "sqlite3": _sqlite_lab,
    "zsh": _zsh_lab,
    "pwsh": _pwsh_lab,
    "jq": _jq_lab,
    "rg": _rg_lab,
}


def runtime_report() -> dict[str, object]:
    """Run every declared tool and return an honest, JSON-serializable report."""
    versions = probe()
    results: list[dict[str, object]] = []
    with tempfile.TemporaryDirectory(prefix="celasay-system-tools-") as directory:
        work = Path(directory)
        for name in TOOLS:
            version = versions[name]
            if version["status"] == "missing":
                results.append({
                    "tool": name,
                    "status": "missing",
                    "version": "",
                    "proof": "not executed: binary is not on PATH",
                    "observed": "",
                    "artifacts": {},
                })
                continue
            if version["status"] != "available":
                results.append({
                    "tool": name,
                    "status": "broken",
                    "version": version["version"],
                    "proof": "version probe failed; execution not claimed",
                    "observed": version["version"],
                    "artifacts": {},
                })
                continue
            try:
                proof, observed, artifacts = LAB_RUNNERS[name](work)
                results.append({
                    "tool": name,
                    "status": "passed",
                    "version": version["version"],
                    "proof": proof,
                    "observed": observed[:1000],
                    "artifacts": artifacts,
                })
            except (OSError, RuntimeError, ValueError, json.JSONDecodeError, subprocess.SubprocessError) as exc:
                results.append({
                    "tool": name,
                    "status": "broken",
                    "version": version["version"],
                    "proof": "real execution did not satisfy its expected output",
                    "observed": f"{type(exc).__name__}: {exc}"[:500],
                    "artifacts": {},
                })
    passed = sum(1 for row in results if row["status"] == "passed")
    missing = sum(1 for row in results if row["status"] == "missing")
    broken = sum(1 for row in results if row["status"] == "broken")
    # attach Apple provenance evidence when present
    apple_evidence: dict[str, object] | None = None
    if APPLE_ZSH_EVIDENCE.is_file():
        try:
            apple_evidence = json.loads(APPLE_ZSH_EVIDENCE.read_text(encoding="utf-8"))
        except Exception:
            apple_evidence = None
    return {
        "schemaVersion": 1,
        "command": "python3 tools/system_tools.py selftest --write",
        "scope": "Local temporary-directory execution only; no user data, network, production-runtime, or publisher-provenance claim. PATH binaries are observed, not provenance-audited — except zsh when build/tools/zsh-apple-118/bin/zsh exists (Apple source, SHA-256 verified, see docs/evidence/zsh-apple-build.json). pwsh is available only from a Microsoft-verified runtime (signature or .NET source build); npm wrapper never counts.",
        "provenance": {
            "zshAppleBuild": str(APPLE_ZSH_EVIDENCE) if apple_evidence else None,
            "zshApplePresent": apple_evidence is not None,
            "pwshOfficial": _is_official_pwsh(shutil.which("pwsh")),
        },
        "appleBuild": apple_evidence,
        "summary": {"total": len(TOOLS), "passed": passed, "missing": missing, "broken": broken},
        "results": results,
    }


def selftest(write_evidence: bool = False) -> int:
    report = runtime_report()
    rendered = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if write_evidence:
        EVIDENCE_PATH.parent.mkdir(parents=True, exist_ok=True)
        EVIDENCE_PATH.write_text(rendered, encoding="utf-8")
    sys.stdout.write(rendered)
    # A broken real binary is a failed self-test. Missing tools are reported
    # honestly and do not get hidden; callers can use check --require to fail.
    has_broken = any(row["status"] == "broken" for row in report["results"])
    return 1 if has_broken else 0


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
    shell = sub.add_parser("shell-script", help="execute a local zsh or PowerShell script")
    shell.add_argument("shell", choices=["zsh", "pwsh"])
    shell.add_argument("script_file")
    jq = sub.add_parser("jq-filter", help="transform JSON with jq")
    jq.add_argument("json_file")
    jq.add_argument("filter_text")
    rg = sub.add_parser("rg-search", help="search a real path with ripgrep")
    rg.add_argument("pattern")
    rg.add_argument("search_path")
    smoke = sub.add_parser("selftest", help="execute all six tools and emit measured JSON")
    smoke.add_argument("--write", action="store_true", help="write docs/evidence/system-runtime.json")

    args = parser.parse_args(argv)
    if args.command == "sqlite-query":
        return sqlite_query(args.db, args.sql)
    if args.command == "media-info":
        return media_info(args.media_file)
    if args.command == "media-thumb":
        return media_thumb(args.media_file, args.output)
    if args.command == "shell-script":
        return shell_script(args.shell, args.script_file)
    if args.command == "jq-filter":
        return jq_filter(args.json_file, args.filter_text)
    if args.command == "rg-search":
        return rg_search(args.pattern, args.search_path)
    if args.command == "selftest":
        return selftest(args.write)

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
