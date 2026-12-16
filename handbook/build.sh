#!/bin/bash
# Builds the handbook: pages/en/*.html -> build/Reflow-8-Handbook.pdf (see build.py).
# Draws the pictures first (img/drawings.py).
# Needs python3 and Chrome, Chromium or Vivaldi (other path through $CHROME).
# qpdf is recommended (page numbers in the contents, right running title) but optional.
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null; then
  echo "python3 not found" >&2
  exit 1
fi
if ! command -v qpdf >/dev/null; then
  echo "Note: qpdf not found. It works without it, but the table of contents has no page" >&2
  echo "numbers, and the right running title only shows the chapter." >&2
  if [[ "$(uname -s)" == "Darwin" ]]; then
    echo "Install (macOS): brew install qpdf" >&2
  elif command -v pacman >/dev/null; then
    echo "Install (Arch): sudo pacman -S qpdf" >&2
  elif command -v apt-get >/dev/null; then
    echo "Install (Debian/Ubuntu): sudo apt-get install qpdf" >&2
  elif command -v dnf >/dev/null; then
    echo "Install (Fedora): sudo dnf install qpdf" >&2
  fi
fi
python3 img/drawings.py
exec python3 build.py "$@"
