#!/bin/sh
# What the menu entry starts on Linux, as bin/launcher in the app. The build puts
# it there and moves Electrobun's own launcher to bin/launcher-native
# (scripts/post-build.ts). It starts that one, unless a library the app's window
# needs is missing. Then nothing of the app could open a window, so this says how
# to repair it. See docs/install-linux.md.

# Through links, as the native launcher finds itself through /proc/self/exe.
dir="$(dirname "$(readlink -f "$0")")"
guide="https://github.com/Coding-M8s/timber-app/blob/main/docs/install-linux.md"

# Anything ldd cannot tell starts the app: this check must never stop one that would have started.
# Only "=> not found" is a missing file. A system too old says "version ... not found", which no package repairs.
linked="$(LD_LIBRARY_PATH="$dir${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ldd "$dir/libNativeWrapper.so" 2>/dev/null)" || linked=""
missing="$(printf '%s\n' "$linked" | awk '/=> not found/ && !seen[$1]++ { print $1 }')"
[ -n "$missing" ] || exec "$dir/launcher-native" "$@"

manager=""
for candidate in apt-get dnf pacman; do
	if command -v "$candidate" >/dev/null 2>&1; then manager="$candidate"; break; fi
done
# The same names as scripts/install.sh, which runs before there is an app to hold them.
case "$manager" in
	apt-get) webkit=libwebkit2gtk-4.1-0 indicator=libayatana-appindicator3-1 ;;
	dnf) webkit=webkit2gtk4.1 indicator=libayatana-appindicator-gtk3 ;;
	pacman) webkit=webkit2gtk-4.1 indicator=libayatana-appindicator ;;
esac
want_webkit="" want_indicator=""
for library in $missing; do
	case "$library" in
		libwebkit2gtk-4.1* | libjavascriptcoregtk-4.1* | libsoup-3.0*) want_webkit=yes ;;
		libayatana-appindicator3*) want_indicator=yes ;;
		# The two packages bring the rest, GTK among it, with them.
		*) want_webkit=yes want_indicator=yes ;;
	esac
done

root="sudo "
if [ "$(id -u)" = 0 ]; then root=""; fi
message="Timber cannot start: these libraries are missing:

$(printf '%s\n' "$missing" | sed 's/^/  /')
"
if [ -n "$manager" ]; then
	packages="${want_webkit:+ $webkit}${want_indicator:+ $indicator}"
	case "$manager" in
		apt-get)
			install="${root}apt-get update && ${root}apt-get install$packages"
			again="${root}apt-get install --reinstall$packages"
			;;
		dnf) install="${root}dnf install$packages" again="${root}dnf reinstall$packages" ;;
		pacman) install="${root}pacman -S --needed$packages" again="${root}pacman -S$packages" ;;
	esac
	message="$message
Run this in a terminal, then open Timber again:

  $install

If it says they are already installed, reinstall them:

  $again
"
else
	message="$message
Install them with your package manager, then open Timber again.
"
fi
message="$message
More: $guide"

printf '%s\n' "$message" >&2
# A terminal shows that. A start from the menu shows nothing, so open it in a window.
[ ! -t 2 ] || exit 1
[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] || exit 1

# In the stable channel's cache folder, which uninstalling with its data removes.
folder="${XDG_CACHE_HOME:-${HOME:-}/.cache}/com.codingm8s.timber-app/stable"
file="$folder/missing-libraries.txt"
if ! { mkdir -p "$folder" && printf '%s\n' "$message" >"$file"; } 2>/dev/null; then
	file="$(mktemp "${TMPDIR:-/tmp}/timber-missing-libraries.XXXXXX")" && printf '%s\n' "$message" >"$file" || file=""
fi

# A window that was closed with Cancel or Escape was still shown. 126 and up means it never ran, or crashed.
shown() {
	"$@" 2>/dev/null
	[ $? -lt 126 ]
}
# Each shows text that can be selected and copied, but the last.
if [ -n "$file" ]; then
	shown zenity --text-info --title=Timber --width=680 --height=420 --filename="$file" && exit 1
	shown kdialog --title Timber --textbox "$file" 680 420 && exit 1
	xdg-open "$file" 2>/dev/null && exit 1
fi
shown notify-send "Timber cannot start" "$message"
exit 1
