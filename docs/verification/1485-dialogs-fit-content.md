# Dialogs grow to fit their content (issue 1485)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, Google Chrome for Testing
159.0.8154.112, and WebKitGTK through /usr/bin/WebKitWebDriver.

- `bun run test` with 186 test files (every `*dialog*`, `*done*`,
  `discard*`, `clean-up*`, `rebase*`, `worktree-dialog*`, `dispatch*`,
  `review*`, `slack*`, `theme*`, `plan*browser*`, `screens-*browser`, and
  related files): 2854 pass, 0 fail.
- `bun run test:webkit` with `tests/dialog-fit-browser.test.ts`,
  `tests/worktree-dialog-height-browser.test.ts`,
  `tests/dialog-footer-browser.test.ts`,
  `tests/dispatch-dialog-browser.test.ts`,
  `tests/rebase-dialog-browser.test.ts`,
  `tests/orchestration-plan-browser.test.ts`,
  `tests/connect-phone-browser.test.ts`, and
  `tests/review-panel-browser.test.ts`: 56 pass, 0 fail.
- `bun run test:screens:update`: 31 pass. `new-worktree.png`, `rebase.png`,
  and `done.png` changed: the Done dialog says what becomes of the branch
  above its files, the Rebase dialog is 4 pixels taller, and New worktree's
  corners moved by some antialiased pixels.
- `bun run typecheck`, `bun run check:build`, `bun run check:fallow:quick`:
  no errors. `bunx --no-install fallow audit --base origin/main`: no
  introduced issues.

## By hand

A script opened dialogs over the mock engine at 1280 by 1200 and 1280 by 600,
with little and with much content, and measured what scrolled and whether the
title, the buttons, and the page stayed in place.

The title over a dialog that scrolls as a whole was measured with Connect a
phone, New worktree, header color, New bot, Set up with Timber for a
worktree, and Discard at 480 by 320 and at 401, 480, and 540 pixels high. At
320 New worktree's title and footer (60 and 222 pixels) do not both fit its
272 pixel dialog, so the title is kept in view only over 400 pixels.

Not tried: Windows, macOS, the built desktop app, the full suite.

## After review

A floor for the footer's row in a dialog made small by hand, so the command
stays visible, and two tests more.

- `bun run test tests/dialog-fit-browser.test.ts`: 11 pass, 0 fail. With the
  floor set to 0, "a dialog made small still shows its command" fails with
  "Received: 0".
- `bun run test:webkit tests/dialog-fit-browser.test.ts`: 11 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.
