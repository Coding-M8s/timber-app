#!/bin/sh
# Installs the Timber desktop app on Linux x64, for the person who runs it:
#
#   curl -fsSL https://github.com/Coding-M8s/timber-app/releases/latest/download/install.sh | sh
#
# It downloads the newest published release, checks it against the release's
# SHA256SUMS.txt, and runs its installer. When a library the app needs is
# missing, it shows the command that installs it, and runs that only after
# a yes. See docs/install-linux.md.
#
# Everything is one function called on the last line, so a download cut short
# runs nothing.

set -eu

timber_app_install() {
  releases="https://github.com/Coding-M8s/timber-app/releases"
  guide="https://github.com/Coding-M8s/timber-app/blob/main/docs/install-linux.md"
  archive="linux-x64-Timber-Setup.tar.gz"
  work=""

  say() { printf '%s\n' "$*"; }
  fail() {
    printf 'timber app install: %s\n' "$*" >&2
    exit 1
  }
  cleanup() { if [ -n "$work" ]; then rm -rf "$work"; fi; }
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  fetch() {
    curl --proto '=https' --proto-redir '=https' --tlsv1.2 --fail --show-error --location "$@"
  }

  case "$(uname -s) $(uname -m)" in
    "Linux x86_64" | "Linux amd64") ;;
    *) fail "there is no build for $(uname -s) $(uname -m). This installer is for Linux on x86_64. Windows has its own: $releases/latest" ;;
  esac
  glibc="$(getconf GNU_LIBC_VERSION 2>/dev/null)" ||
    fail "this system does not use glibc, which the app needs (Alpine and other musl systems are not supported)."
  # What the app's window library is linked against (libNativeWrapper.so, from Electrobun).
  # On an older system the app would install and never start.
  printf '%s\n' "${glibc##* }" | awk -F. '{ exit !($1 > 2 || ($1 == 2 && $2 >= 38)) }' ||
    fail "the app needs glibc 2.38 or newer, and this system has ${glibc##* }. Ubuntu 24.04, Debian 13, and newer have it."
  [ -n "${HOME:-}" ] || fail "HOME is not set."
  for tool in curl tar sha256sum; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is required."
  done

  # ldconfig is often outside a normal account's PATH.
  libraries() { PATH="$PATH:/usr/sbin:/sbin" ldconfig -p 2>/dev/null || true; }
  # What the app cannot start without, and Git, which every view reads.
  missing() {
    known="$(libraries)"
    if [ -n "$known" ]; then
      for library in libwebkit2gtk-4.1.so.0 libayatana-appindicator3.so.1; do
        case "$known" in *"$library"*) ;; *) printf ' %s' "$library" ;; esac
      done
    fi
    command -v git >/dev/null 2>&1 || printf ' git'
  }
  # The package that brings each, by package manager. Only these three were tried.
  package_for() {
    case "$1 $2" in
      *" git") printf ' git' ;;
      "apt-get libwebkit"*) printf ' libwebkit2gtk-4.1-0' ;;
      "apt-get libayatana"*) printf ' libayatana-appindicator3-1' ;;
      "dnf libwebkit"*) printf ' webkit2gtk4.1' ;;
      "dnf libayatana"*) printf ' libayatana-appindicator-gtk3' ;;
      "pacman libwebkit"*) printf ' webkit2gtk-4.1' ;;
      "pacman libayatana"*) printf ' libayatana-appindicator' ;;
    esac
  }

  needed="$(missing)"
  if [ -n "$needed" ]; then
    say "The app needs these, and they are not installed:$needed"
    manager=""
    for candidate in apt-get dnf pacman; do
      if command -v "$candidate" >/dev/null 2>&1; then manager="$candidate"; break; fi
    done
    [ -n "$manager" ] || fail "install them with your package manager, then run this again. See $guide"
    packages=""
    for name in $needed; do packages="$packages$(package_for "$manager" "$name")"; done
    root="sudo "
    if [ "$(id -u)" = 0 ]; then root=""; fi
    case "$manager" in
      apt-get) install="${root}apt-get update && ${root}apt-get install$packages" ;;
      dnf) install="${root}dnf install$packages" ;;
      pacman) install="${root}pacman -S --needed$packages" ;;
    esac
    say "This installs them:"
    say "  $install"
    # The script itself may be on standard input, so the question goes to the terminal.
    if ! (: </dev/tty) 2>/dev/null; then fail "run that command, then run this again."; fi
    printf 'Run it now? [y/N] '
    read -r answer </dev/tty || answer=""
    case "$answer" in
      y | Y | yes | Yes | YES) ;;
      *) fail "nothing was installed. Run that command, then run this again." ;;
    esac
    sh -c "$install" </dev/tty || fail "that command failed, so the app was not installed."
    needed="$(missing)"
    [ -z "$needed" ] || fail "still missing:$needed. See $guide"
  fi

  # The latest release redirects to its tag. Naming the tag keeps the archive and its checksum from one release.
  latest="$(fetch --silent --head --output /dev/null --write-out '%{url_effective}' "$releases/latest")" ||
    fail "could not reach $releases/latest"
  tag="${latest##*/}"
  printf '%s\n' "$tag" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' ||
    fail "could not read the newest release from $releases/latest"

  work="$(mktemp -d "${TMPDIR:-/tmp}/timber-app-install.XXXXXX")"
  say "Downloading Timber $tag (about 100 MB)"
  fetch --silent --output "$work/SHA256SUMS.txt" "$releases/download/$tag/SHA256SUMS.txt" ||
    fail "could not download SHA256SUMS.txt. Nothing was installed."
  fetch --progress-bar --output "$work/$archive" "$releases/download/$tag/$archive" ||
    fail "could not download $archive. Nothing was installed."

  # Only the archive's own line counts: a list without it would prove nothing.
  awk -v name="$archive" '{ file = $2; sub(/^\*/, "", file) } file == name' "$work/SHA256SUMS.txt" >"$work/sum"
  [ -s "$work/sum" ] || fail "SHA256SUMS.txt does not list $archive. Nothing was installed."
  (cd "$work" && sha256sum -c sum >/dev/null 2>&1) ||
    fail "$archive does not match its checksum. Nothing was installed."

  tar -xzf "$work/$archive" -C "$work" || fail "could not unpack $archive. Nothing was installed."
  say "Installing"
  # It prints pages of debug lines, so they show only when it fails.
  app="${XDG_DATA_HOME:-$HOME/.local/share}/com.codingm8s.timber-app/stable/app/bin/launcher"
  if ! "$work/installer" </dev/null >"$work/log" 2>&1 || [ ! -x "$app" ]; then
    cat "$work/log" >&2
    fail "the installer failed. See $guide"
  fi
  say "Installed Timber $tag. Open Timber from your application menu."
  say "It updates itself. To remove it: Settings, About, Uninstall."
}

timber_app_install
