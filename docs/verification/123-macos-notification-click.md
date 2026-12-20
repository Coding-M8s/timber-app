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
Electrobun 2.0.8 on Linux and Windows; the full suite.
