# Agent log — video → system pipeline

## P0 Ingest — attempt 1 — FAIL

**Attempted:** 2026-12-08. Target: https://youtu.be/2QPdPBk51B4

### Gate result
| Gate condition | Result |
|---|---|
| transcript.json exists, last segment ends within 2s of duration | **NOT MEASURED** — no media |
| 0 gaps > 10s without a recorded reason | **NOT MEASURED** |
| every frame has OCR text or an explicit `no_text` | **NOT MEASURED** |

Gate verdict: **fail** (cannot evaluate; nothing was ingested).

### Root cause
Network egress is restricted to an allowlist. YouTube is not on it.

This was established in two independent ways, so the cause cannot be a
tool bug, a bad URL, or a private/DRM video:

1. `yt-dlp 2026.12.06` (installed into an isolated venv at `/tmp/ytv`)
   called on the real URL:
   `ERROR: [youtube] 2QPdPBk51B4: Unable to download API page:
   TLS/SSL connection has been closed (EOF) (_ssl.c:992)`

2. Raw Python TLS handshake, bypassing yt-dlp entirely:
   - `www.youtube.com:443` → `SSLZeroReturnError` (peer closed during handshake)
   - `youtu.be:443` → `SSLZeroReturnError`
   - `pypi.org:443` → **OK** (control, same process, same moment)

DNS resolves for YouTube (AAAA records returned), so this is not a name
resolution failure. The TCP/TLS layer is closed by the network path.

### What this is NOT
It is not a private, login-gated, or DRM-protected video. Those would
produce a yt-dlp auth/format error, not a TLS handshake teardown that
also affects a control-free host. The block is local to this sandbox.

### Fix attempted
- Installed yt-dlp from pypi (reachable) in an isolated venv — no system changes.
- Probed raw TLS to separate tool failure from network failure.
- Neither can succeed: the media is unreachable by construction.

### Resolution
**UNRESOLVED.** Blocked on user input (Q1). Per the task rules, guessing
the content is forbidden, and no phase may advance past a failed gate.

### Toolchain note (second finding, not the blocker)
`ffmpeg`, `tesseract`, `faster-whisper`, `easyocr` are all absent. yt-dlp
and faster-whisper/easyocr are pip-installable (pypi reachable). ffmpeg
and tesseract are OS packages and cannot be installed in this sandbox.
If media is supplied, frame extraction and OCR need a different route —
recorded now so it is not discovered late.

---

## P0 Ingest — attempt 2 (new video) — FAIL

**Attempted:** 2026-12-08. Target: https://youtu.be/H4J-NUOQ2xc

### Gate result
| Gate condition | Result |
|---|---|
| transcript.json exists, last segment ends within 2s of duration | **NOT MEASURED** |
| 0 gaps > 10s without a recorded reason | **NOT MEASURED** |
| every frame has OCR text or `no_text` | **NOT MEASURED** |

Gate verdict: **fail**. Nothing was ingested.

### Root cause
Egress to YouTube's infrastructure is blocked in this sandbox.

I did **not** carry over attempt 1's conclusion. The measurement was
repeated for this URL, and widened from 2 hosts to 6, because "the last
video failed" is not evidence about this one:

```
yt-dlp 2026.12.06 → https://youtu.be/H4J-NUOQ2xc
  ERROR: [youtube] H4J-NUOQ2xc: SSLZeroReturnError (TLS closed, EOF)
```

Host sweep, raw TLS on :443, one process, same moment:

| host | result |
|---|---|
| `youtu.be` | FAILED |
| `www.youtube.com` | FAILED |
| `youtube.com` | FAILED |
| `i.ytimg.com` | FAILED |
| `img.youtube.com` | FAILED |
| `m.youtube.com` | FAILED |
| `pypi.org` | **OK** (control) |
| `github.com` | **OK** (control) |

**7/7 YouTube hosts fail; 2/2 allowlisted hosts succeed.** A single blocked
host could be a CDN quirk. Six blocked hosts plus two working controls in
the same process is a network-path block, not a per-video or per-host issue.

### What this is NOT
Not private, not login-gated, not DRM, not "the owner disabled embedding".
All of those happen *after* TCP/TLS succeeds and return an auth/format error.
Here the TLS handshake is torn down before any HTTP request exists. The
failure is in this sandbox, not in the video.

### Why P0 cannot be reached by another route
`tesseract` and `ffmpeg` are OS packages and are absent; pypi is reachable
but does not carry them. So even with the media in hand, **screen OCR and
scene-change frame extraction cannot run here**. Transcript could
(faster-whisper installs from pypi). That is recorded now, so it is not
discovered after the user spends effort delivering a file.

### Resolution
**UNRESOLVED.** Blocked on user input (Q1). Guessing the content is
forbidden; no phase may advance past a failed gate. State and this log are
the only artifacts produced — no code, no fabricate-d requirement.
