<p align="center"><img src="src/mainview/assets/logo.png" width="120" alt="Timber logo"></p>

# Timber app

The desktop app for [Timber](https://github.com/Coding-M8s/timber): every
repository, worktree, agent, and terminal in one window. It is a window onto
Timber, not a replacement for it. Its file tabs have a small text editor for
quick fixes; real work happens in your own editor.

**Status: early scaffold.** What works today:

- **Sidebar:** your repositories with the worktrees Timber lists and their
  branch status. "+" creates a worktree (`timber new`), opens a branch as
  one (`timber open`), or starts an arena (`timber arena new`); Done removes one after a preview of what would be lost.
- **Workspace tab:** several terminals and coding agents, such as Claude Code
  and Codex, per worktree, in panes with their own tabs you drag to split, and
  tmux, Zellij, or on Windows psmux if you bring one. On Windows an agent must
  be its own `.exe`, not a `.cmd` launcher.
- **Changes:** staged, unstaged, and untracked files in the side panel, staged, unstaged, discarded, and committed from there, each with a read-only diff in its own tab.
- **Fetching:** in the background or on "Fetch now", updating only
  remote-tracking branches, with marks for upstreams that moved, were
  force-pushed, or were deleted.
- **Rebase:** runs `timber rebase` after showing the command.
- **Settings:** layout, editor, agents, fetching, pulling without a dialog, and Timber's own machine and
  repository settings, saved and checked by Timber.

Comparing against the base is designed but not built. See the
[architecture](docs/architecture.md), [design](docs/design.md), and
[what has been verified](docs/verification/README.md).

## Quick start

To install the app on Windows, follow
[installing on Windows](docs/install-windows.md). To work on it:

You need Git and Bun 1.4.4. An installed app brings its own Timber. A
development build uses the newest
[Timber](https://github.com/Coding-M8s/timber#quick-start) release on your
PATH, or the pinned one after `bun run fetch:timber` (see
[the bundled Timber](docs/architecture.md#the-bundled-timber)).

```bash
bun install --frozen-lockfile
bun run dev:web
```

`dev:web` opens the interface in a browser with sample data, which is the
fastest way to work on the UI.

For the desktop app:

```bash
bun run dev
```

On Linux the desktop app uses the system WebKitGTK 4.1 and GTK 3, and links
the Ayatana app indicator library. In clean Ubuntu 24.04, Fedora 43, and
Arch containers these two packages were enough; the package manager brings
GTK 3 and the rest with them:

```bash
# Ubuntu 24.04 (other Debian-based systems were not tested)
sudo apt install libwebkit2gtk-4.1-0 libayatana-appindicator3-1
# Fedora
sudo dnf install webkit2gtk4.1 libayatana-appindicator-gtk3
# Arch
sudo pacman -S webkit2gtk-4.1 libayatana-appindicator
```

Desktop notifications about agents go to the notification server on the
session bus, and a click shows the session. Optional: `notify-send`
(`libnotify-bin` on Debian and Ubuntu, `libnotify` on Fedora and Arch) shows
them, without a click, when the bus cannot be reached. Sounds play through
`pw-play` or `paplay`, or `aplay` for WAV files. Tested on Pop!_OS 24.04
(COSMIC) only.

When a library is missing, the app names it and suggests a longer list
(`libgtk-3-0 ... librsvg2-2`). That message comes from Electrobun; the list
above is the one tested. Its Fedora line names `libappindicator-gtk3`, which
is not the library the app links; use `libayatana-appindicator-gtk3`. Git
and Timber are needed too, but not to start the window.

The window is always an X11 window, so a Wayland session needs XWayland; see
[display server on Linux](docs/architecture.md#display-server-on-linux).
See [what has been verified](docs/verification/README.md).

The first run downloads the Electrobun toolchain into `~/.hutch/` and the
SDK into the project's `.hutch/`. Use "Add
repository" in the sidebar to pick a repository folder; the app remembers the
list, see [saved repository list](docs/architecture.md#saved-repository-list).
Without a usable Timber the app shows install guidance instead; see
[finding Timber](docs/architecture.md#finding-timber).

## Commands

| Command | What it does |
| --- | --- |
| `bun run dev:web` | Interface in a browser, sample data, hot reload |
| `bun run dev:phone` | [Phone page](docs/phone.md#the-demo) in a browser on the demo (sample data), port 5174 |
| `bun run start` | Desktop app, built once; ends when the window closes |
| `bun run dev` | Desktop app, rebuilt and relaunched on change. [Keeps watching](docs/architecture.md#desktop-development-commands) after the window closes (Ctrl+C stops it) |
| `bun run dev:hmr` | Desktop app with interface hot reload; ends when the window closes |
| `bun run test` | Unit tests in parallel ([running tests](CONTRIBUTING.md#running-tests)), including Git tests in temporary repositories. The ones that list real repositories need Timber and are skipped without it. A few drive an installed Chrome or Chromium (`CHROME_BIN` names another) and are skipped without one. On Linux x64 the screenshot tests need `bun run fetch:chrome` first |
| `bun run test:desktop` | Build the app and test it under xvfb: quit and start again, pane Copy and Paste, and tab drag, Linux only ([the desktop test](docs/architecture.md#the-desktop-test)) |
| `bun run test:webkit` | The browser tests listed for WebKit, in WebKitGTK through WebKitWebDriver under xvfb, Linux only ([browser tests](docs/architecture.md#browser-tests)) |
| `bun run typecheck` | Type check without the Electrobun toolchain |
| `bun run typecheck:desktop` | Type check against the real Electrobun SDK |
| `bun run check:fallow` | Unused files, exports, and dependencies, import cycles, and complexity and risk scores; run `bun run coverage` first ([Fallow](CONTRIBUTING.md#set-up)) |
| `bun run check:fallow:quick` | The same without complexity and risk scores, in seconds |
| `bun run coverage` | Every test with coverage, written to `coverage/` for Fallow's risk scores ([how](docs/architecture.md#test-coverage-for-fallow)) |
| `bun run build:web` | Build the interface only |
| `bun run check:build` | Build the interface and fail on any warning, as CI does |
| `bun run build` | Build the desktop app |
| `bun run icons` | Remake the [app icons](docs/architecture.md#app-identity) from the logo (needs ImageMagick) |

## Releases

Linux and Windows installers are attached to
[GitHub Releases](https://github.com/Coding-M8s/timber-app/releases), with a
`SHA256SUMS.txt` to check them against. They are not signed during the
beta. On Windows, SmartScreen is expected to say "Windows protected your
PC" for an unsigned installer; choose "More info", then "Run anyway". Each
release's notes give the install steps; for Windows, see
[installing on Windows](docs/install-windows.md). How a release is made:
[releasing](docs/releasing.md).

## Linux build

`bun run build` makes an installer, not an app that runs in place. Running
`build/stable-linux-x64/Timber/bin/launcher` installs without asking: the app
to `~/.local/share/com.codingm8s.timber-app/stable/`, a menu entry to
`~/.local/share/applications/Timber.desktop`, and a shortcut to
`~/Desktop/Timber.desktop` (Electrobun has no way to skip it yet).
Details in [installing the Linux build](docs/architecture.md#installing-the-linux-build).

To remove it, use Settings, About, Uninstall: it shows what will go and the
command, removes the app with its web data and cache, and quits. The saved
repository list in `~/.config/timber-app/` stays unless you tick the box.
When the app does not start, run
`~/.local/share/com.codingm8s.timber-app/stable/uninstall --quiet --delete-data`
(without `--delete-data` the web data and cache stay). See
[uninstalling from the app](docs/architecture.md#uninstalling-from-the-app).

## Phone away from home

Settings, Phone pairs a phone on the same Wi-Fi over plain http. To use it
from anywhere, over HTTPS, put the desktop and the phone on the same
Tailscale tailnet (the free personal plan is enough):

1. Install Tailscale on the desktop and sign in. On Linux, start it with
   `sudo systemctl enable --now tailscaled`, then `sudo tailscale up` and
   open the login link it prints.
2. When asked to pick a tailnet, choose your personal one on both the
   desktop and the phone. Creating a new one for an organization puts them
   on different tailnets.
3. Optional: rename the machine in the admin console's Machines page first.
   Its name goes into the public certificate logs.
4. In the admin console, under DNS, turn on MagicDNS and HTTPS Certificates.
5. On Linux, let your user ask for certificates:
   `sudo tailscale set --operator=$USER`.
6. Install Tailscale on the phone and sign in with the same account.
7. In Settings, Phone, turn on Let phones connect. Within a minute an
   `https://<machine>.<tailnet>.ts.net:7420` address shows, and the QR code
   uses it.

Details, the home-screen app, and what this exposes:
[the HTTPS address through Tailscale](docs/phone.md#the-https-address-through-tailscale).

## More

- [Architecture](docs/architecture.md): layers, the boundary with Timber, milestones, and what has been verified
- [Design](docs/design.md): the agreed interface decisions
- [Setting up a repository](docs/setup.md): settings, setup scripts, and what runs in a new worktree, also for a repository first used with the CLI
- [Terminal keys](docs/terminal-keys.md): what copy, paste, and each agent's own keys do in a terminal
- [tmux and Zellij](docs/multiplexers.md): why large output is slow in tmux, and what to do
- [Timber on a phone](docs/phone.md): the phone bridge, pairing, and what a phone may read and write
- [Installing on Windows](docs/install-windows.md): from a release or from source, where it goes, and removing it
- [Releasing](docs/releasing.md): one tag builds unsigned Linux and Windows installers into a draft release
- [What has been verified](docs/verification/README.md): one record per issue of the commands run and what they showed
- [Bugs by cause](docs/bugs-by-cause.md): why each bug happened and which test would have caught it
- [Development guidance](AGENTS.md)
- [Contributing](CONTRIBUTING.md) and [security policy](SECURITY.md)
