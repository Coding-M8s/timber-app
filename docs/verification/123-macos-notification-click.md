# Notification clicks on macOS (issue 123)

Run on 2026-12-19 on macOS 15.8.3 (24H241), Intel x64, with Bun 1.4.4,
Electrobun 2.0.8 (up from 2.0.6), and the bundled Timber 0.5.0. The app was a
development build in a home folder of its own, with one repository and one
shell, which reported its status through OSC 7501. Safari was in front. What
macOS did was read from its log (`log show`).

- Electrobun 2.0.8 with no other change: no notification. The app logged
  `Authorization failed: Error Domain=UNErrorDomain Code=1`, and macOS
  `requestAuthorization not allowed`. An ad hoc signature of the whole app
  did not help: the main process, `bun`, kept its own identifier.
- With `bun` signed under the app's identifier by the `postBuild` hook, and
  the rest of the app unsigned: `Entitlement check success: matching bundle
  identifiers`, permission granted, and the notification presented.
- Done, with no sound chosen: macOS played its notification sound.
- Needs you, with the Cat sound chosen: `afplay` played `cat-meow.wav`, and
  macOS logged `Not playing sound` for the notification.
- The second notification of the session had the first one's id, and macOS
  removed the first as it added the second.
- A click, twice: macOS logged `Bringing app com.codingm8s.timber-app front
  for response` and passed the click to the app that sent it. After the first,
  the app was the frontmost one. At the second, another copy of the same build
  was open too: the right one came forward, and 20 ms later macOS put the
  other in front of it.
- A click with another repository selected: the window showed `beta`, the
  notification was of a session in `alpha`, and after the click the window
  had `alpha` selected with that session's chip. The banner had shown almost
  five minutes before the click.
- Seen and heard by the person at the Mac: the Cat sound, and `<b>` in the
  notification's text as written, not bold.
- `bun run build`: one run failed as `hdiutil` made the disk image, with "No
  space left on device" while the disk had 381 GB free. The next
  `electrobun build --env=stable` passed. In its update bundle `bun` has the
  app's identifier, and the tar matches the SHA-256 in
  `stable-macos-x64-checksum.json`, which Electrobun 2.0.8 writes in place of
  `stable-macos-x64-update-v2.json`.
- `bun run test` with `tests/desktop-notices.test.ts`,
  `tests/alert-actions.test.ts`, `tests/status-alerts.test.ts`,
  `tests/session-host-alerts.test.ts`, `tests/release-workflow.test.ts`, and
  `tests/windows-toasts.test.ts`: 93 pass, 3 skip, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, and `fallow audit --base origin/main`: exit 0.

macOS ended its window server as unresponsive once (22:15:26), and with it
the desktop session, while release builds ran back to back. That the load
caused it is likely, not shown.

Not tried: a click while another session of the same worktree is shown; how
macOS asks for permission on a Mac that never had the app; a click after the app quit;
opening the stable build or installing from the disk image; a Developer ID
signature; Apple silicon; updating from an app built with Electrobun 2.0.6;
the full suite.

## Electrobun 2.0.8 on Windows

Run on 2026-12-20 on Windows 11 Home (10.0.26300) x64 at commit `a1b6828e`,
with the bundled Bun 1.4.4 and Timber 0.5.0. The scripts ran on Bun 1.4.5.
The app was a development build (`electrobun build --env=dev`), copied and
given another identifier so it shared nothing with an installed Timber, with
settings of its own and two repositories, `alpha` and `beta`. A script drove
its window through WebView2's debugging port.

- The app built, started, listed both repositories, and opened a PowerShell
  session in `alpha`.
- With `beta` selected, the session in `alpha` reported Done through OSC
  7501 with `<b>PR1058</b>` as its message. Windows had one toast of the app,
  "Terminal is done", from the app's own toast script, not Electrobun's
  balloon. Its text held `&lt;b&gt;`, so it was not markup.
- A person's click on the toast: the button went down at 19:32:34.660, the
  app was the foreground process at 19:32:34.751, and `alpha` was selected at
  19:32:34.775. The two runs before it also ended with `alpha` selected, but
  the mouse was not logged in them.
- Read in Electrobun's source at both tags: the Windows `showNotification`
  and `activateWindow` are the same in 2.0.6 and 2.0.8, and the click event
  is sent on macOS only. The rest of the Windows wrapper changed a lot.
- `bun run test` with `tests/desktop-notices.test.ts`,
  `tests/windows-toasts.test.ts`, `tests/alert-actions.test.ts`,
  `tests/status-alerts.test.ts`, and `tests/release-workflow.test.ts`: 82
  pass, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no errors.
- CI's `build-windows` made the stable build and found
  `stable-win-x64-checksum.json`.

Not tried on Windows: Electrobun's balloon, shown when the toast script
cannot start; sounds with 2.0.8; installing, uninstalling, and updating.

## Electrobun 2.0.8 on Linux

CI's `desktop` job failed once at this commit: a `WebKitWebProcess` still ran
20 seconds after the app quit. The same job passed on both later attempts at
the same commit.

To compare the versions, the desktop test ran in WSL (Ubuntu 24.04) under
Xvfb, without `dbus-launch`, which CI does not have:
`bun scripts/test-desktop.ts --no-build`, 12 times with Electrobun 2.0.6 (the
commit before) and 12 times with 2.0.8. All 24 runs passed. The failure was
not seen again, and its cause is not known.

Not tried on Linux: a notification and its click with 2.0.8.
