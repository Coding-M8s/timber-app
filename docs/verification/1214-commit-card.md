# The commit graph's message shows on hover (issue 1214)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Google Chrome 151, and
WebKitGTK through WebKitWebDriver, against the mock engine.

## Commands

- `bun run test tests/commit-card.test.ts tests/commit-graph-*.test.ts* tests/preferences.test.ts tests/shell.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/settings-search*.test.ts* tests/settings-buttons*browser.test.ts tests/settings-layout-browser.test.ts tests/settings-group.test.tsx tests/changes-sections*.test.ts* tests/screens-settings-browser.test.ts tests/webkit-tests.test.ts tests/changes-panel.test.tsx tests/changes-tab.test.tsx tests/app-shell.test.tsx`:
  465 pass, 0 fail, across 29 files.
- After the last review fix (a card the keyboard left closes for the pointer),
  `bun run test tests/commit-card.test.ts tests/commit-graph-browser.test.ts`:
  25 pass, 0 fail; `bun run test:webkit tests/commit-graph-browser.test.ts`:
  12 pass, 0 fail; typecheck and the audit again clean.
- `bun run test:webkit tests/commit-graph-browser.test.ts`: 12 pass, 0 fail,
  three runs. The file is still listed as not run on WebKit in CI.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues.

## What the tests check

- `tests/commit-card.test.ts`: the card's delay, its stay for the pointer to
  reach it, that the pointer never closes the keyboard's card, what a scroll
  closes, and where it goes beside the panel or, with no room, under or over
  the row.
- `tests/commit-graph-browser.test.ts`: the pointer crossing rows reads one
  commit; a long message shows whole and scrolls in the card; the card stays
  inside the window; a wheel over it never scrolls the rows; arrow keys past
  the rows in sight read one commit, and Tab goes into its card; Escape
  outside the panel is not taken, and in an overlay panel closes only the
  card; a slow and a failed read; a row moved from under the pointer; the
  setting turned off in Settings; the tooltips of This branch and All.
- `tests/commit-graph-render.test.tsx`: an opened commit with the setting on
  and off.
- `tests/preferences.test.ts` and `tests/commit-graph-store.test.ts`: the
  setting is on by default and for a file saved before it, off is read back,
  and a failed save keeps it on and says so.

## Seen by hand

A screenshot of the mock app at 1400 by 900 in Chrome: the card beside the
side panel, inside the window.

Not tried: the built desktop app, a screen reader, macOS, Windows, the full
suite.
