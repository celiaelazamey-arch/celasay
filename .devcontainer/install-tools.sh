#!/usr/bin/env bash
# أدوات النظام المطلوبة في بيئة التطوير (Debian 12 bookworm):
# PowerShell 7 (pwsh)، zsh، sqlite3، ffmpeg، مع jq و ripgrep كأدوات مساندة.
# يُستدعى من .devcontainer/devcontainer.json عبر postCreateCommand،
# وهو آمن لإعادة التشغيل (idempotent) ولا يكتب أي أسرار.
set -euo pipefail

SUDO=()
if [ "$(id -u)" -ne 0 ]; then
  SUDO=(sudo)
fi

export DEBIAN_FRONTEND=noninteractive

echo "==> تحديث فهرس حزم Debian"
"${SUDO[@]}" apt-get update

echo "==> تثبيت zsh و sqlite3 و ffmpeg والأدوات المساندة"
"${SUDO[@]}" apt-get install -y --no-install-recommends \
  zsh sqlite3 ffmpeg ca-certificates curl gnupg jq ripgrep

if ! command -v pwsh >/dev/null 2>&1; then
  echo "==> إضافة مستودع Microsoft وتثبيت PowerShell 7"
  deb="$(mktemp /tmp/packages-microsoft-prod.XXXXXX.deb)"
  trap 'rm -f "$deb"' EXIT
  curl -fsSL https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb -o "$deb"
  "${SUDO[@]}" dpkg -i "$deb"
  "${SUDO[@]}" apt-get update
  "${SUDO[@]}" apt-get install -y --no-install-recommends powershell
fi

echo "==> التحقق من تثبيت الأدوات"
for tool in pwsh zsh sqlite3 ffmpeg jq rg; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "أداة غير مثبّتة: $tool" >&2
    exit 1
  fi
  printf '%-10s %s\n' "$tool" "$("$tool" --version 2>&1 | head -1)"
done
