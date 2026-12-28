# A command chop leaves no highlighted patches in bash (issue 1470)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, and bash 5.3.20.

## What was measured first

The issue's chop and prompt, in a real bash pseudo terminal at 36, 40, 44,
45, 48, 52, 60, 80, and 100 columns, drawn by xterm.js. The table counts the
widths with highlighted cells left. The chop ran once in every run.

| Sent after the paste | emacs mode | vi mode | Ctrl+L unbound | Ctrl+L unbound, with and without Escape |
|---|---|---|---|---|
| Enter (before) | 5 of 9 | 5 of 9 | 5 of 9 | 5 of 9 |
| Ctrl+L, Enter (the issue's proposal) | 0 of 9 | 5 of 9, and a `^L` typed into the command | 5 of 9 | 5 of 9 |
| Escape, Ctrl+L, Enter (this change) | 0 of 9 | 0 of 9 | 0 of 9 | 5 of 9 |

In emacs mode Escape and Ctrl+L is `clear-display`: a line that the startup
file printed and that had scrolled off the screen was gone afterwards. With
Ctrl+L alone, and in vi mode, it stayed.

## Commands

- `bun run test tests/chop-bash-screen.test.ts tests/chop-run.test.tsx tests/foreground.test.ts tests/terminals.test.ts tests/session-input.test.ts tests/mock-terminals.test.ts tests/mock-chops.test.ts`:
  348 pass, 0 fail, across 7 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- Broken on purpose, then restored: with Enter alone,
  `tests/chop-bash-screen.test.ts` fails at all five widths and in vi mode;
  with Ctrl+L alone it fails in vi mode.

## Not tried

- The desktop window by hand, macOS, other versions of bash, and the full
  suite. fish and zsh were not run: that they get the same bytes as before is
  checked by the unit tests of `chopRunBytes` and `bashInFront`.
