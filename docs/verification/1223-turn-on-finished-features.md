# Turn on every finished feature that ships switched off (issue 1223)

Run on Pop!_OS 24.04 x64 (Linux 7.3.9) with Bun 1.4.5, Chrome 159 for the
screenshot tests, and WebKitGTK under `xvfb-run` for the desktop tests.

- `bun run test` with 484 test files, the ones that import what changed, the
  screenshot tests among them: 8932 pass, 6 skip, 1 fail. The failure was in
  `tests/phone-places-browser.test.ts`: with Discard now allowed by default, a
  row the test taps sat partly below the fold, and the tap scrolled it into
  view before the place was compared. The test now scrolls further first, and
  then `bun run test tests/phone-places-browser.test.ts` gave 13 pass, 0 fail.
- `bun run test` with the 18 Settings browser test files that were not among
  those (`tests/*settings*browser*.ts`): 78 pass, 0 fail.
- `bun run test:desktop`: a development build, then `tests/desktop-restart.test.ts`
  and `tests/desktop-panes.test.ts`, 5 pass, 0 fail. The restart test now saves no
  preference and still has the same shell back on the next launch, which is the
  check of keeping sessions running in a new install.
- `bun run test:screens:update`, then the four changed pictures were looked at or
  given to the reviewer: the phone's Workspace and Terminal now have the plan
  limits button and the Settings gear in the header, and Settings shows the
  switches on. At 390px the Terminal header cuts the session title to "Claude ...".
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: the release build as installed from an AppImage, macOS, Windows, a
  real phone, an existing settings file from a real install (the tests write
  such files), and the full suite.

After a rebase onto 8d77d7d9 (issues 1332, 1329, and 1339):

- `bun run test` with the test files those commits changed, and
  `tests/phone-plan-limits-browser.test.ts`,
  `tests/phone-settings-gear-browser.test.ts`, and
  `tests/screens-phone-browser.test.ts`: 161 pass, 0 fail.
- `bun run typecheck`: no errors. `bunx --no-install fallow audit --base
  origin/main`: no introduced issues.
