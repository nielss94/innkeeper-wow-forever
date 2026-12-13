#!/usr/bin/env sh
# Starts the Innkeeper overlay for WoW on Linux and macOS. Ctrl+Alt+C shows/hides it.
# On Linux, `./start-overlay.sh --install-menu-item` adds "Innkeeper (source)" to the application menu, and
# `./start-overlay.sh --install-autostart` starts it hidden when you log in. Add `--window` after either one, or run
# `./start-overlay.sh --window`, to get an ordinary app window instead of the overlay, for Wayland desktops such as
# Hyprland, where the overlay cannot catch clicks.
set -eu
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

# write_entry <file> <extra Exec arguments>
write_entry() {
  mkdir -p "$(dirname -- "$1")"
  cat > "$1" <<EOF
[Desktop Entry]
Type=Application
Name=Innkeeper (source)
Comment=Claude consoles and Discord sharing over World of Warcraft, run from $DIR
Exec="$DIR/start-overlay.sh"$2
Icon=$DIR/overlay/assets/icons/innkeeper.png
Terminal=false
Categories=Utility;
StartupWMClass=wow-claude-overlay
EOF
  echo "Added $1"
}

case "${1:-}" in
  --install-menu-item)
    apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
    write_entry "$apps/innkeeper-source.desktop" "${2:+ $2}"
    command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$apps" || true
    exit 0
    ;;
  --install-autostart)
    write_entry "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/innkeeper-source.desktop" " --start-hidden${2:+ $2}"
    exit 0
    ;;
esac

unset ELECTRON_RUN_AS_NODE
cd "$DIR/overlay"
[ -x node_modules/.bin/electron ] || npm ci
# At login Electron can start before the panel has registered a tray host.
# Bound the wait so desktops without a tray can still launch Innkeeper.
if [ "${1:-}" = --start-hidden ] && [ "$(uname -s)" = Linux ] && command -v busctl >/dev/null 2>&1; then
  attempts=20
  while [ "$attempts" -gt 0 ]; do
    host=$(busctl --user --timeout=250ms get-property org.kde.StatusNotifierWatcher /StatusNotifierWatcher \
      org.kde.StatusNotifierWatcher IsStatusNotifierHostRegistered 2>/dev/null || true)
    [ "$host" = "b true" ] && break
    attempts=$((attempts - 1))
    sleep 0.25
  done
fi

exec ./node_modules/.bin/electron . "$@"
