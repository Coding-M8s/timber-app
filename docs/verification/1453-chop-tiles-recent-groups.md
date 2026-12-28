# Favorite tiles, recent chops, and groups in the chops panel (issue 1453)

Run on Linux x64 (7.3.11-1-omarchy) with Bun 1.5.0. The browser tests run over
the mock engine.

- `bun run test` of the 66 unit and render test files that name the chops panel,
  its order, the layout, the engine's events, or the row drag: 1579 pass, 0 fail.
  New here: tests/chop-groups.test.ts, tests/recent-chops.test.ts,
  tests/recent-chops-store.test.ts, and tests/chops-panel-layout.test.ts.
- `bun run test tests/chops-groups-browser.test.ts
  tests/chops-order-browser.test.ts tests/chops-card-browser.test.ts`: 30 pass,
  0 fail. The new `chops-groups-browser` clicks, drags, and presses real keys: a
  tile's click runs it and a file chop asks first; two columns, or one at 240
  pixels; drags onto, within, and out of Favorites, also with none yet; Alt with
  every arrow; the sections with 12, 13, and 21 chops; the arrows through tiles,
  rows, and headings; a recent chop renamed and deleted; a chop saved into a
  closed group; and, in a window 420 pixels high with 43 chops and every group
  open, that the list scrolls and the page does not.
- `bun run test tests/chops-search-browser.test.ts
  tests/chops-panel-browser.test.ts tests/side-panel-rail-browser.test.ts`: 50
  pass, 0 fail.
- `bun run test tests/chops-panel-browser.test.ts tests/run-chop-browser.test.ts
  tests/settings-chops-browser.test.ts`: 32 pass, 0 fail.
- `bun run test tests/side-panel-rail-browser.test.ts
  tests/side-panel-rows-browser.test.ts tests/bots-browser.test.ts
  tests/workflows-browser.test.ts tests/phone-chops-browser.test.ts
  tests/menu-tooltips-browser.test.ts`: 56 pass, 1 fail. The rail's test waited
  for sixty chops that are now in a closed group; it opens the group since, and
  passes in the run above.
- `bun scripts/test-webkit.ts tests/chops-groups-browser.test.ts`, on WebKitGTK
  under xvfb: 11 pass, 0 fail,
  with the test that Enter on a tile runs its chop once and Space only shows its
  card, added after the first runs; on Chrome the file is 11 pass, 0 fail too.
- `bun run test tests/engine-contract/mock.test.ts
  tests/engine-contract/desktop.test.ts tests/engine-contract/bun.test.ts
  tests/engine-drift.test.ts tests/engine-events.test.ts`: 368 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts`: 9 pass, 1 fail. The
  failure is the Rebase screen, 31 pixels off its kept image, as recorded for an
  unchanged `main` on this machine in 1451-chop-card.md.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes, after `ChopRow`
  was split, which it had found too complex.
- Seen by eye beside the approved mock, dark and light, with its own 12, 30, and
  100 sample chops.
- Not tried: the desktop build with a real engine, a run from a real phone,
  Windows, macOS, a screen reader, and the full suite.
- The first push was refused: the pre-push hook's `check:audit` found four
  functions only the browser tests drive (`runTarget`, `dropPlaceAt`,
  `onRowPointerUp`, and `onGroupKey` in ChopsPanel.tsx) too complex for that.
  After splitting them, `bun run check:audit` passes.
