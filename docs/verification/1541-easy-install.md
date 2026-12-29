# Easy install, and a release with the newest Timber (pull requests 1540 and 1541)

Run on 2026-12-29 on Linux x86_64 with Docker 29.10.2.

## The build

- `TIMBER_APP_REQUIRE_BUNDLED_TIMBER=1 bun run build`: exit 0. It wrote
  `linux-x64-Timber-Setup.tar.gz` (106 MB) and the three update files, with
  version 0.1.0-beta.2 in the update manifest.

The version became 0.1.0 after these checks. The container trials below were not
run again for it: only the number and the word "beta" in the docs changed.

## `scripts/install.sh` in clean containers

The archive was that build. No release is published yet, so a stand-in `curl`
answered the newest release and its files from a folder.

| Container | Result |
| --- | --- |
| `ubuntu:24.04`, `debian:13`, `fedora:43`, `archlinux:latest` | Named the missing packages, installed them after a yes on a terminal, with the script piped into `sh`, then installed the app |
| `ubuntu:22.04` | Refused: "the app needs glibc 2.38 or newer, and this system has 2.35" |

In each of the first four:

- With no terminal to ask on, it named the command and exited 1.
- The installed app opened its window under Xvfb; the screenshots show "No
  repository yet" and Add repository.
- The app logged "Timber 0.5.10 at ..., bundled with the app", with no other
  Timber installed.
- `uninstall --quiet --delete-data` exited 0 and left no Timber file under
  `~/.local/share`.

Those ran as root. In another `ubuntu:24.04`, as a normal user with `sudo` and
only `/usr/local/bin`, `/usr/bin`, and `/bin` on `PATH`, the script installed
the packages through `sudo` and the app under that user's home, and a second
run installed over the first.

`objdump -T` over the installed app: `libNativeWrapper.so` needs `GLIBC_2.38`
and `GLIBCXX_3.4.32`, the newest of all its files.

## The release job

- `gh release view --json tagName` exits 1 while the only release is a draft,
  so the first release gets no list of pull requests. GitHub's list for it
  would be 105,193 characters.
- `bun run pin:timber --check`: exit 1 on the old pin, 0.5.7, and 0 on 0.5.10.

## Tests

- `bun run test tests/install-script.test.ts tests/release-workflow.test.ts
  tests/pin-timber.test.ts`: 35 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run test tests/screens-settings-browser.test.ts`: only
  `settings-about` differed, in the app's version. Its kept image is replaced.

## Not tried

- The real download, which needs a published release.
- An update from one release to the next.
- This build on Windows, and on a real Linux desktop.
- Step 4 of "Raising the bundled Timber" in [releasing](../releasing.md): New,
  Open, Rebase, and Done by hand in the built app with Timber 0.5.10.
