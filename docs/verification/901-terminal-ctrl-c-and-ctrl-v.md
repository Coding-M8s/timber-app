# 901: Ctrl+C and Ctrl+V copy and paste in a terminal

2026-12-21, Fedora 44 x86_64, Bun 1.4.5, Git 2.56.1, Timber 0.5.4, WebKitGTK
2.54.2, headless Chrome for the browser tests.

## Commands

- `bun run typecheck`: no errors.
- `bun run test tests/preferences.test.ts tests/tiling-parts.test.ts
  tests/shortcuts-section.test.tsx tests/terminal-appearance.test.tsx
  --parallel=1`: 126 pass, 0 fail.
- `bun run test tests/settings-terminal-browser.test.ts tests/editor.test.ts
  tests/shell.test.ts tests/open-in-editor.test.tsx --parallel=1`: 96 pass, 0
  fail.
- `bun run test tests/terminal-appearance.test.tsx tests/tiling-parts.test.ts
  tests/terminal-parse.test.ts --parallel=1`: 113 pass, 0 fail.
- `bun run test tests/copy-on-select-browser.test.ts --parallel=1 -t "in a
  terminal"`: 10 pass, 0 fail, 15 filtered out. Four are new: Ctrl+C and
  Ctrl+V with the setting on, both with it off, and the Ctrl+Shift keys with it
  on and off.
- `bun run test tests/settings-search-format.test.ts
  tests/settings-search-target.test.ts tests/settings-search-view.test.tsx
  tests/shortcuts-section.test.tsx tests/settings-terminal-browser.test.ts
  --parallel=1`: 76 pass, 0 fail.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no issues in 21 changed
  files.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts
  --parallel=1 -t "Settings, (terminal|shortcuts)"`: 2 pass. The image of
  Settings, Terminal changed, with the new group in it; Shortcuts did not.

After the review, a copied selection is unselected also when the program drew
over it while the key was down:

- `bun run test tests/tiling-parts.test.ts --parallel=1`: 39 pass, 0 fail.
- `bun run test tests/copy-on-select-browser.test.ts --parallel=1 -t "issue
  901"`: 4 pass, 0 fail.
- `bun run typecheck`: no errors.

## In the desktop app

A development build (`electrobun build --env=dev`), on an X server of its own
(Xwayland inside a headless weston), with keys pressed through the XTEST
extension, the clipboard filled by `xclip`, and every byte that reached the
program written to a file by `cat` in raw mode. This was before the fix that
followed the review:

| Pressed | Setting on | Setting off |
|---|---|---|
| Ctrl+V, text on the clipboard | The text | `0x16` |
| Ctrl+V, a PNG on the clipboard | `0x16` | `0x16` |
| Ctrl+C, nothing selected | `0x03` | `0x03` |
| Ctrl+C held for 1.5 seconds, lines selected | Nothing. The lines are on the clipboard | `0x03`, repeated. The clipboard is unchanged |
| Ctrl+C again | `0x03` | `0x03` |
| Ctrl+Shift+V | The text | The text |
| Ctrl+Shift+C, lines selected | Nothing. The lines are on the clipboard | The same |

The same way, with an agent in the terminal, in a home folder made for the test
and with nothing sent to a model: Claude Code 2.1.353, Codex 0.179.0, and
GitHub Copilot CLI 1.0.117 attached the PNG with Ctrl+V with the setting on and
off, and took the text. Grok Build 1.0.116 did so with the setting on; with it
off it stopped at its sign-in, twice, so that was not seen.

## Not tried

- Grok Build with the setting off, past its sign-in.
- Windows and macOS.
- Cursor CLI (it needs an account), Antigravity CLI, OpenCode, Qwen Code, Amp,
  and Pi (not installed).
- The phone's paste: its code is not changed, and it was not tried on a phone.
- Right-click Paste in the desktop app: its code is not changed. The
  `desktop` CI job tests it.
- The full test suite, which CI runs.
