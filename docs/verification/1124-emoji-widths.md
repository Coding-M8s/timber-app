# 1124: emoji take the cells agents count

2026-12-21, Linux x64, Bun 1.4.5, xterm.js 6.0.0, headless Chrome for the
browser tests.

## Widths

`tests/terminal-widths.test.ts` checks each row of the issue's table against
`Bun.stringWidth`. With the setting on, all agree. With it off, the cells are
the ones the issue measured: 1, 1, 4, 6, 3, and 1.

The graphemes addon 0.4.0 alone gives U+1FAE9 one cell. Over 2986 emoji, each
alone, with the variation selector, and with a skin tone where it takes one,
its table differed from Bun's only for emoji newer than Unicode 13, which
`src/mainview/terminal-graphemes.ts` now lists.

## Real programs

Each ran in a pseudo terminal of 100 by 30 whose output went to an xterm with
the table the app uses, off and then on. For each emoji of the issue and U+2705:
`say <emoji> abcdef` was typed, then Left three times, `XY`, and Backspace. The
line is whole when it then reads `say <emoji> abcXdef`. Nothing was sent to a
model.

In a second run, Ctrl+A and `Z` followed the typing instead, and the line is
right when it then reads `Zsay <emoji> abcdef` after its prompt.

- Claude Code 2.1.353 and Codex 0.179.0: off, whole for U+2705 only; on, whole for
  all seven, and right at the start of the line.
- zsh 5.9: the text after the emoji is whole for all seven, off and on. By
  default zsh shows joiners and U+1FAE9 as codes such as `<200d>`. With
  `combining_chars`, on, the joined family is drawn without its first person and
  the joined flag one cell late while the line is edited. Off, both are right.
- zsh at the start of the line: off, right for all seven. On, wrong for U+1F44D
  with a skin tone, whose line then lost its prompt (`Zsay ... abcdeff`), and
  with `combining_chars` also for the family, U+26A0, and U+2764 with the
  variation selector (`$ sZsay ...`). zsh counts the old way, so this is the
  cost of the setting there.
- zsh, a printed line with six of the emoji: whole, off and on.
- bash 5.2: whole for all seven, and right at the start, off and on.
- tmux 3.4 with two panes, a file with the emoji shown in the left one: the text
  after them and the line between the panes are in place, off and on.

## Commands

- `bun run test tests/terminal-widths.test.ts tests/preferences.test.ts
  tests/terminal-appearance.test.tsx tests/phone-orchestration.test.tsx
  tests/phone-bridge.test.ts tests/editor.test.ts tests/shell.test.ts
  tests/open-in-editor.test.tsx tests/settings-search-format.test.ts
  tests/phone-demo-engine.test.ts tests/terminal-parse.test.ts
  tests/terminal-redraw.test.ts tests/webkit-tests.test.ts --parallel=2`: 499
  pass, 0 fail.
- `bun run test tests/settings-terminal-browser.test.ts
  tests/arena-dashboard-browser.test.ts tests/terminal-widths-browser.test.ts
  --parallel=1`: 15 pass, 0 fail. The last one turns the setting on and off in
  an open terminal: a program on the alternate screen is told one row fewer and
  then its own size, and a shell nothing.
- `bun run test tests/phone-terminal-browser.test.ts --parallel=1 -t "counts
  emoji"`: 1 pass. The phone counts the new way in the history and in later
  output, and as before once the setting is off and it follows again.
- `bun run test tests/screens-settings-browser.test.ts --parallel=1 -t
  "Settings, terminal"`: 1 pass, with the kept image unchanged.
- Before the last fixes, which did not touch what they cover:
  `bun run test tests/terminal-find-browser.test.ts
  tests/terminal-lent-browser.test.ts tests/webgl-contexts-browser.test.ts
  --parallel=1`: 18 pass, 0 fail, and `bun run test
  tests/unfocused-panes-browser.test.ts
  tests/phone-terminal-links-browser.test.ts tests/phone-pinch-browser.test.ts
  --parallel=1`: 20 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with 3
  complexity warnings in `src/bun/phone-bridge.ts`, estimated without coverage.

CI's Fallow, with measured coverage, then found the callback that draws a
phone's snapshot too complex for code only browser tests reach. It became
`drawSubscribed` in `src/phone/terminal-feed.ts`, with unit tests:

- `bun run test tests/phone-terminal-feed.test.ts --parallel=1`: 8 pass, 0 fail.
- `bun run test tests/phone-terminal-browser.test.ts --parallel=1 -t "counts
  emoji|after a reconnect|opens on its scrollback"`: 5 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.

## Not tried

- The desktop app itself and a real phone: the programs ran against xterm.js,
  and the pages in headless Chrome.
- vim and Zellij, which were not installed, and other agents.
- Windows and macOS.
- The full test suite, which CI runs.
