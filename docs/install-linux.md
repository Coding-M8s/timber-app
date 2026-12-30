# Installing on Linux

How to get the Timber app onto a Linux x64 machine, where it ends up, and how
to remove it.

## What you need

- **x86_64, with glibc 2.38 or newer.** That is Ubuntu 24.04, Debian 13,
  Fedora 43, Arch, and anything as new. Ubuntu 22.04 and Debian 12 are too
  old: the app's window library does not load there. `ldd --version` says
  which glibc you have.
- **WebKitGTK 4.1 and the Ayatana app indicator library.** The package
  manager brings GTK 3 and the rest with them. WebKitGTK 6.0 is a different
  library and does not count.

  ```bash
  # Ubuntu and Debian
  sudo apt install libwebkit2gtk-4.1-0 libayatana-appindicator3-1
  # Fedora
  sudo dnf install webkit2gtk4.1 libayatana-appindicator-gtk3
  # Arch
  sudo pacman -S webkit2gtk-4.1 libayatana-appindicator
  ```

- **Git**, on PATH. Timber itself comes with the app.
- **X11, or XWayland on Wayland.** The window is always an X11 window; see
  [display server on Linux](architecture.md#display-server-on-linux).

## With the script

```bash
curl -fsSL https://github.com/Coding-M8s/timber-app/releases/latest/download/install.sh | sh
```

To read it first, download it, look, and run it:

```bash
curl -fsSLO https://github.com/Coding-M8s/timber-app/releases/latest/download/install.sh
less install.sh
sh install.sh
```

It stops before downloading anything when the machine cannot run the app. When
something above is missing, it shows the command that installs it and runs that
only if you answer yes; that command is the one part that uses `sudo`. Then it
downloads the newest release, checks it against the release's
`SHA256SUMS.txt`, and installs it. Running it again installs the newest
version over the old one.

## By hand

From the [newest release](https://github.com/Coding-M8s/timber-app/releases/latest),
download `linux-x64-Timber-Setup.tar.gz` and `SHA256SUMS.txt`, then:

```bash
sha256sum --check --ignore-missing SHA256SUMS.txt
tar -xzf linux-x64-Timber-Setup.tar.gz
./installer
```

## Where it goes

| What | Where |
| --- | --- |
| The app | `~/.local/share/com.codingm8s.timber-app/stable/` |
| Menu entry | `~/.local/share/applications/Timber.desktop` |
| Desktop shortcut | `~/Desktop/Timber.desktop`, when that folder exists |
| Saved repositories and settings | `~/.config/timber-app/` |

The shortcut can be deleted. More in
[installing the Linux build](architecture.md#installing-the-linux-build).

## Notifications and sounds

Notifications about agents go to your desktop's notification server, and a
click shows the session. Optional: `notify-send` (`libnotify-bin` on Debian and
Ubuntu, `libnotify` on Fedora and Arch) shows them, without a click, when that
server cannot be reached. Sounds play through `pw-play` or `paplay`, or `aplay`
for WAV files. Tested on Pop!_OS 24.04 (COSMIC) only.

## Removing it

Use Settings, About, Uninstall. It shows what will go, removes the app, and
quits. The saved repository list stays unless you tick the box. When the app
does not start, run:

```bash
~/.local/share/com.codingm8s.timber-app/stable/uninstall --quiet --delete-data
```

Your repositories and worktrees are never touched. See
[uninstalling from the app](architecture.md#uninstalling-from-the-app).

## When something goes wrong

- **A window says libraries are missing.** A library the app needs was not
  there when it started, for example after a system upgrade or after a
  package was removed. Run the command the window shows, then open Timber
  again. Its text can be selected and copied, and it is also saved in
  `~/.cache/com.codingm8s.timber-app/stable/missing-libraries.txt`. The window
  is `zenity`'s or `kdialog`'s, or the text file opened in your editor; with
  none of those it is only a notification, and the file has the rest.
- **Nothing opens.** Start it from a terminal to see why:
  `~/.local/share/com.codingm8s.timber-app/stable/app/bin/launcher`.
