# A press as a diff's colors are released keeps its selection (issue 1435)

Cause: the hold of issue 1377 checked that nothing was pressed, then left
React to draw the colors in a later task. A press handled in between selected
text that was then replaced, which loses the selection or copies the wrong
text. That this is what failed in CI is inferred from the code and the timing:
the failure was not reproduced there, and there were no runs under load and
none repeated to provoke it. With a scratch test, since removed, the colors
replaced the text 5 to 12 ms after `openDiff` returned in 3 of 3 runs, and
moved the text on screen by 0.03 px, so the drag's coordinates were not the
problem.

The new test, "a press right after the colors are released selects the colored
text", forces that order: it releases a held parser and presses in one script,
with no task in between.

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Google Chrome 151.0.7922.137,
and WebKitGTK 2.52.6:

- `bun run test tests/copy-on-select-browser.test.ts -t 1435` with
  `DiffText.tsx` as before the change: 0 pass, 1 fail (the diff was not yet
  colored at the press, and the selection was empty two frames later). The same
  under WebKit: 0 pass, 1 fail.
- `bun run test tests/copy-on-select-browser.test.ts tests/selection-hold.test.ts`:
  38 pass, 0 fail.
- `TIMBER_APP_TEST_BROWSER=webkit xvfb-run -a -s "-screen 0 1920x1200x24" bun run test tests/copy-on-select-browser.test.ts -t diff`
  (with `GDK_BACKEND=x11`, `GDK_SCALE=1`, `GDK_DPI_SCALE=1`, and no
  `WAYLAND_DISPLAY`): 4 pass, 0 fail.
- `bun run test tests/copy-on-select.test.ts tests/diff-colors-browser.test.ts tests/diff-highlight.test.ts tests/diff-search-browser.test.ts tests/commit-graph-render.test.tsx tests/diff-split-browser.test.ts`:
  64 pass, 0 fail.
- `bun run test tests/diff-tab.test.ts tests/review-comments-browser.test.ts`:
  4 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 4 changed
  files.
- Not tried: the built desktop app, Windows, macOS, the full suite.
