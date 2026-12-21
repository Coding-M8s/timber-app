# What breaks a terminal's display, and terminal recordings (issue 900)

Run on 2026-12-21, Linux x64 (Fedora 44) with Bun 1.4.5, xterm.js 6.0.0, and
Claude Code 2.1.353.

## The cause

The fault is on Timber's side, together with how xterm resizes:

1. A pane gets smaller and soon grows back.
2. xterm drops the rows below the cursor as it shrinks and adds blank ones as
   it grows (`Buffer.resize`). An agent's status line is below its prompt, so
   it goes; the conversation and the prompt stay.
3. The program is told both sizes. Held up for all the time between them, it
   finds the size it had, takes its screen for whole, and draws nothing.
4. From then on it sends only the cells that change: the digits.

Shown with the real Claude Code in a pseudo terminal, its output drawn by
xterm without a window, in full screen unless said otherwise, with a throwaway configuration folder
and no account, and a status line that counts. The pane went from 36 rows to
30 and back 50 ms later. "Whole" means that the whole status line was there
some seconds later.

| Claude Code | Before | With the fix |
|---|---|---|
| not held up, 50 ms | whole 9 of 9 | whole 7 of 7 |
| not held up, no wait | whole 9 of 9 | not run |
| held to 3% of a CPU, 50 ms | whole 6 of 9 | whole 7 of 7 |
| held to 2% of a CPU, 50 ms | whole 8 of 9 | whole 7 of 7 |
| not in full screen, not held up, 50 ms | not run | whole 7 of 7 |

A broken round before the fix, as in the report:

```
────────────────────────────────────────
❯ so zsh works


                            55
                              55
```

"Redraw terminal" had the same weakness: its two sizes were a fixed 100 ms
apart. With no wait between them Claude Code (2.1.351 to 2.1.353) never drew
again. With 100 ms it drew again in every round at 5% and 12% of a CPU, and
in 6 of 7 at 3%. With the size held back until it drew, 7 of 7 at 3%.

In full screen, Claude Code starts every small change with `CSI H` and erases
nothing in it, and starts a whole redraw with `CSI 2J`. Outside full screen a
whole redraw starts with `CSI H` and `CSI 2K`. Those erases are the sign that
is waited for.

Not known:

- What made the pane change size in the reported case: it was not captured.
- What the gray block at the right in the second report was.

## The review

Each checked in the code or with a probe, and filed:

- #1121: a kept session's history goes after a restart. 524,200 characters
  held, 300 after the next 300 printed.
- #1122: history cut inside a sequence prints leftovers, 200 of 200 cuts.
- #1123: a phone can open an idle agent's terminal almost blank. From the
  code, not seen on a phone.
- #1124: some emoji take the wrong width.
- #1125: a program's copy through OSC 52 is dropped.
- #1126: no way to find text in the scrollback.

Fonts and symbols in the window, and selection, were read in the code only,
with nothing found. Links were not looked at again: #141, #440, and #535
covered them. No fault found in: speed with large output (11.1 MB of colored lines parsed
in 383 ms, without drawing), device and mode questions, the widths of
Chinese characters and flags. Copy, paste, and keys are in
[terminal keys](../terminal-keys.md).

## Commands

- `bun run test tests/terminal-redraw.test.ts --parallel=1`: 23 pass, 0 fail.
- `bun run test tests/terminal-appearance.test.tsx tests/terminal-recordings.test.ts tests/engine-contract/bun.test.ts tests/engine-drift.test.ts --parallel=1`,
  run together with an earlier form of the file above: every test of these
  four passed.
- `bun run test tests/preferences.test.ts tests/palette.test.ts --parallel=1`,
  together with two files above: 133 pass, 0 fail.
- `bun run test tests/settings-search-view.test.tsx tests/settings-search-format.test.ts --parallel=1`:
  every test passed.
- `bun run test tests/terminals.test.ts --parallel=1`: one failure, "one whose
  subfolder is gone comes back in the worktree". Bash 5.3 here prints
  `ESC[?2004l` before a command's output, which the test does not expect. It
  does not touch what changed.
- `bun run test tests/screens-settings-browser.test.ts --parallel=1`: 19 pass,
  and no picture changed: the new group is below what the picture shows.
- `bun run test tests/terminal-lent-browser.test.ts --parallel=1`: 3 pass.
- `bun scripts/replay-terminal.ts <file>` and with `--screen`, on a small file
  with a brief resize in it: played, and printed the screen with the row lost.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: no errors, nothing
  introduced.

- `bun run test tests/settings-terminal-browser.test.ts --parallel=1`: 2 pass,
  after "Recordings" was added to the groups it lists. CI failed on it first.

## In the desktop app

The reviewer tried a development build on Linux, on a private display with a
home folder of its own.

- Resize, with a small full-screen test program in place of Claude Code: it
  was stopped while the window shrank from 27 to 15 rows and grew back. In 4
  of 4 rounds the status line stayed whole. The same was not run on a build
  of `main`.
- Recording, with the setting on in the settings file: "Save terminal
  recording" wrote a file, readable by its user only, and the message named
  it. The replay script gave the right last screen.
- With the setting off, the palette does not offer it.
- Ctrl+C, Ctrl+V, Ctrl+Shift+C, Ctrl+Shift+V, Shift+Enter, Alt+Enter, and
  Ctrl+Enter do what [terminal keys](../terminal-keys.md) says. Shift+Insert
  pastes and Ctrl+Insert copies.

Not tried yet: a busy Claude Code session in the desktop app, turning the
setting on in the Settings dialog there, playing a recording from it in
another terminal, macOS, and Windows. CI runs the full suite.
