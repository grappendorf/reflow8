#!/usr/bin/env bash
# Builds the AppImage. Result: dist-appimage/Reflow8.AppImage
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

[[ -d node_modules ]] || pnpm install

# Arch: the "strip" that comes with linuxdeploy does not know new libraries.
export NO_STRIP=true
# No FUSE needed to run the AppImage tools themselves.
export APPIMAGE_EXTRACT_AND_RUN=1

# The handbook belongs to the version and goes into the AppImage ("Open handbook").
handbook/build.sh
[[ -s handbook/build/Reflow-8-Handbook.pdf ]] || { echo "Handbook missing after handbook/build.sh" >&2; exit 1; }

pnpm tauri build --bundles appimage --config src-tauri/tauri.bundle.conf.json

SRC=$(ls -t src-tauri/target/release/bundle/appimage/*.AppImage | head -n 1)
mkdir -p dist-appimage
cp -f "$SRC" dist-appimage/Reflow8.AppImage
chmod +x dist-appimage/Reflow8.AppImage
echo "Done: $(pwd)/dist-appimage/Reflow8.AppImage"
