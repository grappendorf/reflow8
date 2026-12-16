#!/usr/bin/env bash
# Starts the app straight from the project.
#   scripts/start.sh        -> the built program (builds it the first time)
#   scripts/start.sh dev    -> development mode, reloads the user interface live
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

if [[ "${1:-}" == "dev" ]]; then
  [[ -d node_modules ]] || pnpm install
  exec pnpm tauri dev
fi

BIN=src-tauri/target/release/reflow8
if [[ ! -x "$BIN" ]]; then
  [[ -d node_modules ]] || pnpm install
  pnpm tauri build --no-bundle
fi
exec "$BIN" "$@"
