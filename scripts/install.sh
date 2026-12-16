#!/usr/bin/env bash
# Copies the AppImage to ~/Applications and creates the KDE start menu entry.
#   scripts/install.sh             -> install (builds first if needed)
#   scripts/install.sh --uninstall -> remove again
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

APP_DIR="$HOME/Applications"
TARGET="$APP_DIR/Reflow8.AppImage"
# The file name must equal the window's app id ("reflow8"): that is how
# KDE on Wayland finds the icon for the window title bar and the task bar.
DESKTOP="${XDG_DATA_HOME:-$HOME/.local/share}/applications/reflow8.desktop"
AUTOSTART="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/reflow8.desktop"

# Leftovers from the time when the app was called "FLOW 8".
remove_old_name() {
  rm -f "$APP_DIR/FLOW8.AppImage" "$(dirname "$DESKTOP")/flow8-app.desktop" "$(dirname "$DESKTOP")/flow8.desktop" \
    "$ICON_DIR/scalable/apps/flow8.svg"
  for size in $SIZES; do rm -f "$ICON_DIR/${size}x${size}/apps/flow8.png"; done
  rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/flow8-app"
  local old="${XDG_CONFIG_HOME:-$HOME/.config}/flow8-app" new="${XDG_CONFIG_HOME:-$HOME/.config}/reflow8"
  if [[ -f "$old/paired" && ! -e "$new/paired" ]]; then mkdir -p "$new" && mv "$old/paired" "$new/paired"; fi
  rmdir "$old" 2>/dev/null || true
}
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"

# Ready-made PNGs in all usual sizes: KDE then takes the right picture for tray and
# title bar and does not have to draw an SVG itself.
SIZES="16 22 24 32 48 64 128 256"

refresh() {
  rm -f "${XDG_CACHE_HOME:-$HOME/.cache}/icon-cache.kcache"
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t -f "$ICON_DIR" 2>/dev/null || true
  command -v update-desktop-database >/dev/null && update-desktop-database "$(dirname "$DESKTOP")" || true
  command -v kbuildsycoca6 >/dev/null && kbuildsycoca6 >/dev/null 2>&1 || true
  # Running KDE programs (panel, window manager) keep icons in memory.
  # This signal makes them look again.
  command -v dbus-send >/dev/null && dbus-send --session --type=signal /KIconLoader org.kde.KIconLoader.iconChanged int32:0 2>/dev/null || true
}

if [[ "${1:-}" == "--uninstall" ]]; then
  rm -f "$TARGET" "$DESKTOP" "$AUTOSTART"
  for size in $SIZES; do rm -f "$ICON_DIR/${size}x${size}/apps/reflow8.png"; done
  remove_old_name
  refresh
  echo "Removed."
  exit 0
fi

[[ -f dist-appimage/Reflow8.AppImage ]] || scripts/build.sh

remove_old_name
# The autostart entry moves along.
OLD_AUTOSTART="$(dirname "$AUTOSTART")/flow8.desktop"
if [[ -f "$OLD_AUTOSTART" ]]; then
  rm -f "$OLD_AUTOSTART"
  printf '[Desktop Entry]\nType=Application\nName=Reflow 8\nComment=Remote control for the Behringer FLOW 8 (starts in the tray)\nComment[de]=Fernbedienung für den Behringer FLOW 8 (startet im Tray)\nExec="%s" --minimized\nIcon=reflow8\nTerminal=false\nX-KDE-autostart-after=panel\n' "$TARGET" > "$AUTOSTART"
fi
mkdir -p "$APP_DIR" "$(dirname "$DESKTOP")"
install -m 755 dist-appimage/Reflow8.AppImage "$TARGET"
for size in $SIZES; do
  install -D -m 644 "src-tauri/icons/hicolor/$size.png" "$ICON_DIR/${size}x${size}/apps/reflow8.png"
done

cat > "$DESKTOP" <<DESKTOP_EOF
[Desktop Entry]
Type=Application
Name=Reflow 8
GenericName=Mixer Remote Control
GenericName[de]=Mixer-Fernbedienung
Comment=Control the Behringer FLOW 8 over Bluetooth
Comment[de]=Den Behringer FLOW 8 über Bluetooth steuern
Exec="$TARGET"
Icon=reflow8
Terminal=false
Categories=AudioVideo;Audio;Mixer;
Keywords=Behringer;Mixer;Audio;Bluetooth;
StartupWMClass=reflow8
DESKTOP_EOF

refresh
echo "Installed:  $TARGET"
echo "Start menu: $DESKTOP"
