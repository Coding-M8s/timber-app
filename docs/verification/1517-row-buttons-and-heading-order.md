# A clicked file keeps its line counts, and Discard all comes last (issue 1517)

Run on Linux x64 with Bun 1.5.0, Git 2.98.0, Chromium 159.0.8154.112, and WebKitGTK 2.54.6.

- The new browser tests before the change, `bun run test tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts`: 13 pass, 4 fail (the click, Stage and Unstage with the mouse, the heading's Tab order, and the heading's last button). Cancel with the mouse passed before too: the dialog leaves the focus on the page, not on the row. Its test keeps it so.
- `bun run test tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts tests/discard-files-view.test.tsx tests/stage-files.test.tsx tests/changes-tab.test.tsx tests/changes-conflicts-browser.test.ts`: 102 pass, 0 fail.
- `bun run test:webkit tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts`, on the engine the app draws with on Linux: 17 pass, 0 fail. CI does not run these two files on WebKit.
- With the buttons of a clicked file hidden by `visibility: hidden` instead of `opacity: 0`: Tab skips them, and 2 tests fail, as they should.
- `bun run fetch:chrome`, then `bun run test:screens:update` on the pinned Chrome 159.0.8154.112: 31 pass, 0 fail. `changes.png` and `diff.png` changed, only in the group heading's buttons. `rebase.png` came out different in a 9 by 8 pixel check mark, so the kept one stays: the Rebase screen fails on this machine by the same 31 pixels with main's source.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 9 changed files, with styling advisories, one of them for the new `:has(:focus-visible)` selector.
- Looked at before and after screenshots of the Changes view after a click with the pointer moved away, taken against the mock engine.
- Not tried: the built desktop app, Windows, macOS, the full suite.

After the pull request opened, two older checks of a shown button (`ACTION_SHOWN` and the fit of a row's two buttons) were made to look at opacity too, as `visibility` alone no longer tells:

- `bun run test tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts`: 17 pass, 0 fail.
- `bun run test:webkit tests/stage-files-browser.test.ts tests/discard-files-browser.test.ts`: 17 pass, 0 fail.
- `bun run typecheck`: no errors.
