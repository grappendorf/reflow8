#!/usr/bin/env bash
# Builds the handbook as a PDF: handbook/build/Reflow-8-Handbook.pdf
#   scripts/handbook.sh            only build the PDF
#   scripts/handbook.sh --screens  take the screenshots again first
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
[[ "${1:-}" == "--screens" ]] && scripts/handbook-screens.sh
handbook/build.sh
echo "Done: $(pwd)/handbook/build/Reflow-8-Handbook.pdf"
