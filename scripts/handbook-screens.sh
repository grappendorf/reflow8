#!/usr/bin/env bash
# Takes the screenshots for the handbook (handbook/img/screens/*.png).
# The user interface runs in a browser with sample data, no mixer is needed.
# Needs Chrome (other path through $CHROME).
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
[[ -d node_modules ]] || pnpm install

pnpm dev >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  curl -s -o /dev/null http://localhost:1420 && break
  sleep 0.5
done
node handbook/screens.mjs
