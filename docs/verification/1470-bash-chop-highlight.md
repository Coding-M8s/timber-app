# A command chop leaves no highlighted patches in bash (issue 1470)

Run on Linux x86_64 with Bun 1.5.0 and Git 2.98.0. The bash builds are 5.3.20
of the machine, and the `/bin/bash` of the images ubuntu:22.04 (5.1.16),
ubuntu:24.04 (5.2.21), and debian:13 (5.2.37), run on the same machine.

## What was measured first

The issue's chop and prompt, in a real bash pseudo terminal at 36, 40, 44,
45, 48, 60, and 80 columns, drawn by xterm.js. The table counts the widths
with highlighted cells left, which were always the first five. 5.1 and 5.2
gave the same counts. The chop ran once in every run.

| Sent after the paste | emacs, 5.1 and 5.2 | emacs, 5.3 | vi, all | Ctrl+L unbound, all |
|---|---|---|---|---|
| Enter (before) | 5 of 7 | 5 of 7 | 5 of 7 | 5 of 7 |
| Ctrl+L, Enter (the issue's proposal) | 5 of 7 | 0 of 7 | 5 of 7, and a `^L` typed into the command | 5 of 7 |
| Escape, Ctrl+L, Enter | 5 of 7 | 0 of 7 | 0 of 7 | 5 of 7, and 0 of 7 in 5.3 |
| Escape, b, Ctrl+L, Enter (this change) | 0 of 7 | 0 of 7 | 0 of 7 | 5 of 7 |

A line that the startup file printed and that had scrolled off the screen was
still in the scrollback, except with Escape and Ctrl+L in emacs mode, which is
`clear-display`. With Ctrl+L unbound, the keys ring the bell once.

## Commands

- `bun run test tests/chop-bash-screen.test.ts tests/chop-run.test.tsx tests/foreground.test.ts tests/terminals.test.ts tests/session-input.test.ts tests/mock-terminals.test.ts tests/mock-chops.test.ts`:
  347 pass, 0 fail, across 7 files.
- `bun run test tests/chop-bash-screen.test.ts` with each of the four builds
  first on the PATH: 8 pass, 0 fail each time.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.
- Broken on purpose, then restored, in `tests/chop-bash-screen.test.ts`: with
  Enter alone 6 of 8 fail in 5.2.21 and 5.3.20; with Ctrl+L alone 6 fail in
  5.2.21 and 1, vi mode, in 5.3.20; with Escape and Ctrl+L 5 fail in 5.2.21.

The first push sent Escape and Ctrl+L, tried in 5.3.20 only, and CI's bash
showed that it was not enough in emacs mode.

## Not tried

- The desktop window by hand, macOS, and the full suite. fish and zsh were
  not run: that they get the same bytes as before is checked by the unit tests
  of `chopRunBytes` and `bashInFront`.
