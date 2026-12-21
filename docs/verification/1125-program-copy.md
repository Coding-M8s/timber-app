# 1125: programs can copy to the clipboard (OSC 52)

2026-12-21, Pop!_OS 24.04 x86_64, Bun 1.4.5, Git 2.43.0, Timber 0.5.4,
headless Chrome for the browser tests.

## Commands

- `bun run typecheck`: no errors.
- `bun run test tests/terminal-program-copy.test.ts
  tests/terminal-parse.test.ts tests/preferences.test.ts
  tests/terminal-appearance.test.tsx tests/editor.test.ts tests/shell.test.ts
  tests/open-in-editor.test.tsx tests/tiling-parts.test.ts
  tests/terminal-redraw.test.ts tests/settings-search-format.test.ts
  tests/settings-search-target.test.ts tests/settings-search-view.test.tsx
  tests/settings-terminal-browser.test.ts --parallel=1`: 343 pass, 1 fail. The
  failure was the test's own list of changed preferences, which lacked the new
  one. With that fixed, `tests/preferences.test.ts` and two others: 75 pass, 0
  fail.
- `bun run test tests/copy-on-select-browser.test.ts --parallel=1 -t "in a
  terminal"`: 13 pass, 0 fail, 15 filtered out. Three are new: a program's copy
  and a read with the setting on, a copy with it off, and a hidden session.
- After the section's two switches became one property:
  `bun run test tests/terminal-appearance.test.tsx
  tests/settings-terminal-browser.test.ts tests/settings-search-format.test.ts
  tests/settings-search-target.test.ts --parallel=1`: 81 pass, 0 fail.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts
  --parallel=1 -t "Settings, terminal"`: 1 pass. The image has the new switch.
- After the review, which changed only docs, a comment, and a test's name:
  `bun run test tests/terminal-program-copy.test.ts --parallel=1`: 10 pass, 0
  fail.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no issues in 18 changed
  files.

## What a program sends

tmux 3.4, on a server of its own with no configuration and
`TERM=xterm-256color`, sent `ESC ]52;;ZnJvbSB0bXV4` for `set-buffer -w "from
tmux"`: no place named, which the tests cover. Its output was captured with
`script`, not drawn in Timber.

## Not tried

- The desktop app itself: the browser tests use the mock engine's clipboard.
- Neovim, whose notes in docs/terminal-keys.md are from its docs and source,
  and an agent over SSH.
- Windows, whose ConPTY may not pass OSC 52 on, and macOS.
- The full test suite, which CI runs.
