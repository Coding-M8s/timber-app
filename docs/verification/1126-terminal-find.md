# 1126: find text in what a terminal printed

2026-12-21, Linux x64, Bun 1.4.5, headless Chrome for the browser tests.

## Commands

- `bun run test tests/terminal-find-browser.test.ts --parallel=1`: 11 pass, 0
  fail. The bar opens from the key and the pane's menu, steps through matches in
  the scrollback, counts new output, closes with Escape, and says on the
  alternate screen that only the rows shown are searched. With the switch off,
  Ctrl+F reaches the program. In a split pane, showing another session closes
  the bar; that test fails without the bar's key by session.
- `bun run test tests/terminal-find.test.ts tests/shortcuts.test.ts
  tests/shortcuts-section.test.tsx tests/tiling-parts.test.ts
  tests/terminal-appearance.test.tsx tests/preferences.test.ts
  tests/editor.test.ts tests/shell.test.ts tests/open-in-editor.test.tsx
  tests/settings-search-format.test.ts tests/terminal-store.test.tsx
  tests/sessions.test.tsx tests/diff-search.test.ts --parallel=1`: 383
  pass, 0 fail.
- `bun run test tests/settings-terminal-browser.test.ts
  tests/settings-shortcuts-browser.test.ts tests/settings-search-browser.test.ts
  tests/shortcut-keys-browser.test.ts --parallel=1`: 19 pass, 0 fail.
- `bun run test tests/focus-return-browser.test.ts
  tests/jump-focus-browser.test.ts tests/workspace-tab-keyboard-browser.test.ts
  tests/path-drop-browser.test.ts tests/terminal-lent-browser.test.ts
  --parallel=1`: 37 pass, 0 fail.
- `bun run test tests/copy-on-select-browser.test.ts
  tests/session-chips-wrap-browser.test.ts tests/unfocused-panes-browser.test.ts
  tests/wheel-routing-browser.test.ts tests/webgl-contexts-browser.test.ts
  --parallel=1`: 53 pass, 0 fail.
- `bun run test:webkit tests/terminal-find-browser.test.ts` (WebKitGTK under
  xvfb): 11 pass, 0 fail. It moves the keyboard about, so it is listed as not
  steady in CI yet, like the other tests of focus.
- After rebasing on issues 1115 and 1125:
  - `bun run test tests/webkit-tests.test.ts --parallel=1`: 2 pass, 0 fail.
  - `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts
    --parallel=1 -t "Settings, terminal"`: 1 pass. The image is main's: the new
    group is below what it shows.
  - Typecheck and both Fallow commands below, again.
- CI's Fallow job, with measured coverage, then found the bar's key handler
  untested outside a browser. What a key does is now decided in `findBarAction`:
  `bun run test tests/terminal-find.test.ts --parallel=1`: 9 pass, 0 fail, and
  the browser test file again, 11 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: passes.

## Speed

In headless Chrome over the mock engine, with a full scrollback of 10,000 lines
and more matches than are counted (10,000), from a letter typed in the bar to
the next frame: "e" 93 ms, "er" 131 ms, "error" 126 ms, and 74 ms for text that
is not there. Scrolling 50 lines a frame with those marks took 30 ms a frame.

## Not tried

- The desktop app, and an agent in full screen in it: the alternate screen was
  entered by the escape codes such a program prints.
- macOS and Windows.
- The full test suite, which CI runs.
