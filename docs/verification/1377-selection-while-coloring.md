# A diff colored during a drag keeps the selection (issue 1377)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Google Chrome 151.0.7922.137,
and WebKitGTK 2.52.6:

- `bun run test tests/selection-hold.test.ts tests/copy-on-select-browser.test.ts tests/copy-on-select.test.ts tests/diff-colors-browser.test.ts tests/diff-highlight.test.ts tests/diff-search-browser.test.ts tests/commit-graph-render.test.tsx`: 90 pass, 0 fail.
- `bun run test tests/copy-on-select-browser.test.ts` with `DiffText.tsx` as
  before the change: 28 pass, 1 fail. The failure is the new test, "colors
  that arrive during a drag wait for it": the diff was colored while the
  button was held.
- `TIMBER_APP_TEST_BROWSER=webkit xvfb-run -a -s "-screen 0 1920x1200x24" bun run test tests/copy-on-select-browser.test.ts -t diff`
  (with `GDK_BACKEND=x11`, `GDK_SCALE=1`, `GDK_DPI_SCALE=1`, and no
  `WAYLAND_DISPLAY`): 3 pass, 0 fail. With `DiffText.tsx` as before the
  change: 2 pass, 1 fail, the new test.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 6 changed
  files.
- Not tried: the built desktop app, Windows, macOS, the full suite.
