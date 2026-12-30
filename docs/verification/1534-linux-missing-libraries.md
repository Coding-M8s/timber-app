# A library missing at launch on Linux (issue 1534)

Run on 2026-12-29 on Linux x86_64 (kernel 7.3.9) with Bun 1.4.5 and Docker
29.10.2. The containers were `ubuntu:24.04` with GTK 3, the Ayatana indicator,
Git, zenity, and Xvfb, run as root.

## The build

- `TIMBER_APP_REQUIRE_BUNDLED_TIMBER=1 bun run build`: exit 0. The compressed
  app holds `bin/launcher` (the script) and `bin/launcher-native`, listed with
  `tar --zstd -tvf artifacts/stable-linux-x64-Timber.tar.zst`. The hash in
  `stable-linux-x64-update.json` was not reproduced by hand (`Bun.hash` of the
  unpacked tar gave another value); the updater accepted the bundle each time.

## How the containers were made

`ubuntu:24.04` with `apt-get install libgtk-3-0t64 libayatana-appindicator3-1
xvfb git zenity curl imagemagick`, run with `Xvfb :99` and `DISPLAY=:99`.

- 6.0 only: the same plus `libwebkitgtk-6.0-4`. `setsid --wait sh install.sh`,
  then `linux-x64-Timber-Setup.tar.gz` unpacked and its `./installer` run.
- Present, then removed: `apt-get install libwebkit2gtk-4.1-0`, the installer,
  and later `apt-get remove libwebkit2gtk-4.1-0`.
- A menu start: `sh -c "$(sed -n 's/^Exec=//p' Timber.desktop)"` with standard
  input, output, and error redirected, then `import -window root` for a
  screenshot of the zenity window (attached to the pull request).

## The three cases

The app was installed with the archive's `installer`, and started with the
desktop entry's `Exec` line, without a terminal.

| Case | Result |
| --- | --- |
| Everything present | The app started as `launcher-native`, with no message |
| WebKitGTK 6.0 only | `install.sh` with no terminal named `libwebkit2gtk-4.1.so.0` and its command and exited 1. After an install by hand (the installer exited 0 and did not hang), the menu start opened a zenity window naming the missing files and the command |
| WebKitGTK 4.1 removed after install | The same window. The command it showed installed the package (with `-y` added), and the next start was the app |

## Updating, restarting, removing

Three builds: `origin/main` (no script), and this change numbered 0.1.1 and
0.1.2. The installed app was edited to ask a local server, and to install what
it downloaded without a click:

- `Resources/version.json`: `baseUrl` set to `http://127.0.0.1:8000`, where a
  `Bun.serve` script served one build's `artifacts/`.
- `Resources/app/bun/index.js`: the first update look replaced by one after 5
  seconds that calls `appUpdates.check()`, then
  `appUpdates.install({ endSessions: true })`, or `restarter.restart()`.

- `origin/main` updated itself to 0.1.1, and 0.1.1 to 0.1.2. Each left the
  script and `launcher-native`, and started the new copy by itself.
- `Engine.restart`'s code, called the same way, quit and started the app again.
- `uninstall --quiet --delete-data` exited 0 and left no menu entry, shortcut,
  or app folder.
- Installing over an install of `origin/main` with the new `installer` worked.

## Tests

- `bun run test tests/linux-launcher.test.ts tests/restart.test.ts
  tests/release-workflow.test.ts tests/bundled-timber-build.test.ts
  tests/app-identity.test.tsx tests/install-script.test.ts`: 85 pass, 0 fail.
- `bun run test:desktop`: 5 pass, 0 fail, on a development build, which gets
  the script too.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in 12
  changed files.

## Not tried

- Fedora, Arch, kdialog, `xdg-open`, or `notify-send` outside the tests, which
  use stand-ins.
- A real desktop's menu, and Wayland.
- An update from a published release.
- A package manager other than apt-get, dnf, and pacman: `install.sh` names
  the guide there, with no command.
