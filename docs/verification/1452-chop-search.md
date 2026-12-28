# Finding and running a chop from the keyboard (issue 1452)

Run on Linux x64 (7.3.11-1-omarchy) with Bun 1.5.0, Git 2.98.0, and Timber
0.5.9; the screenshots with the pinned Google Chrome for Testing
159.0.8154.112. The browser tests run over the mock engine.

- `bun run test tests/chop-search.test.ts tests/search-box-parts.test.tsx
  tests/chop-card.test.tsx tests/commit-graph-render.test.tsx
  tests/chops-panel-parts.test.ts tests/chops-panel-steps.test.ts
  tests/chops-panel-format.test.ts tests/chops-panel.test.tsx
  tests/chops-panel-edit.test.tsx tests/repository-agents.test.tsx
  tests/run-chop.test.tsx tests/palette-split.test.ts tests/palette.test.ts
  tests/hover-card.test.ts tests/chop-order.test.tsx tests/webkit-tests.test.ts
  tests/refresh-timings.test.ts tests/command-palette.test.tsx`: 341 pass, 0 fail.
- `bun run test tests/chops-search-browser.test.ts
  tests/chops-panel-browser.test.ts tests/chops-card-browser.test.ts
  tests/chops-order-browser.test.ts tests/commit-graph-browser.test.ts`: 64
  pass, 0 fail. `chops-search-browser` types and presses real keys: the order,
  the picked result and its card, Up, Down, Enter, and one Escape for the
  search and its card; typing on a row, capitals too; both kinds together and
  one alone; New chop with the name typed; a result that cannot run; and, in a
  window 420 pixels high with the panel at 240, that the picked result stays in
  view with its card and the page does not scroll.
- `bun scripts/test-webkit.ts tests/chops-search-browser.test.ts`, on
  WebKitGTK under xvfb: 9 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts
  tests/side-panel-rail-browser.test.ts tests/side-panel-rows-browser.test.ts
  tests/commit-graph-browser.test.ts tests/run-chop-browser.test.ts`: 50 pass,
  1 fail. The failure is the Rebase screen, 31 pixels off its kept image, as
  recorded for an unchanged `main` on this machine in 1451-chop-card.md. The
  Chops screen matches its kept image.
- The tests of what else uses the changed letter marks, word starts, and filter
  box (arena models, bots, the command palette, files, quick open, the chop
  search dialog, search in files): `bun run test` with
  `ls tests/*.test.ts* | grep -iE 'quick-open|find-files|run-chop|arena-model|search-files|palette|fuzzy|files-panel|side-panel-states|bots'`,
  22 files: 496 pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues, after
  `ChopRow` was split, which it had found too complex.
- Seen by eye beside the approved mock, dark and light, with its own 100 sample
  chops: "dep" with the second result picked, "5173", and a word nothing
  matches. One sample name was cut to the app's 40 characters on both sides.
- Not tried: the desktop build with a real engine, Windows, macOS, a screen
  reader, an input method, AltGr on a real keyboard, and the full suite.
- The first push was refused: the pre-push hook's `check:audit` found three
  functions only the browser tests drive (`moveToRow`, `onKey` in HoverCard.ts,
  and the filter's key handler) too complex for that; its related tests were
  4743 pass, 0 fail. After splitting them and rebasing on `main`, `bun run test`
  of the four chops browser files: 52 pass, 0 fail; of
  tests/panel-filter.test.ts, tests/files-panel-browser.test.ts,
  tests/commit-graph-browser.test.ts, and tests/bots-browser.test.ts: 38 pass,
  0 fail; `bun run typecheck`: no errors.
