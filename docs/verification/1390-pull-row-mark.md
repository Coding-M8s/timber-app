# Issue 1390: the row shows that a Pull without the dialog is running

## Machine

Pop!_OS 24.04, Linux x86_64, Bun 1.4.5, Git 2.43.0, Google Chrome 151, and
WebKitGTK through WebKitWebDriver for the WebKit run.

## Commands and results

- `bun run test tests/sync-action-ui.test.tsx tests/sync-action-browser.test.ts`:
  75 pass, 0 fail.
- `bun run test tests/sync-action-browser.test.ts tests/sync-action-ui.test.tsx
  tests/desktop-stylesheets.test.ts tests/phone-appearance.test.ts
  tests/theme*.test.ts tests/endless-animations.test.ts
  tests/sidebar-row-width-browser.test.ts tests/sidebar-reveal-browser.test.ts
  tests/sidebar-pointer-browser.test.ts tests/screens-desktop-browser.test.ts`:
  201 pass, 0 fail.
- The row, menu, palette, phone row, and Settings, Pull tests that import what
  changed, 34 files in one `bun run test` run: 467 pass, 0 fail.
- `bun run test:webkit tests/sync-action-browser.test.ts`: 20 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings
  only.

After review, the dialog's close was limited to a refusal of a pull that ran
without it, and the browser tests gained checks that the mark covers nothing:

- `bun run test tests/sync-action-ui.test.tsx tests/sync-action-browser.test.ts
  tests/dialogs-parts.test.tsx`: 78 pass, 0 fail.
- `bun run test:webkit tests/sync-action-browser.test.ts`: 20 pass, 0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and the audit: exit 0.

## Checked by hand

A screenshot of the sample sidebar in Chrome with a held pull: the primary
checkout's control shows the ring of dots and the count "2" where the arrow
was.

## Not tried

The built desktop app, macOS, Windows, and the full test suite (CI runs it).
