# Issue 1220: a phone never changes the desktop's terminal size

Run on Linux on 2026-12-26, in this worktree. Headless Chrome for Testing
159.0.8154.112. No real phone and no desktop build were used.

## Commands and results

Run on the branch rebased onto `main` at 2a70aaee:

- `bunx tsc --noEmit`: no errors.
- `bun run check:audit`: exit 0, 10453 pass, 0 fail. Fallow warns on duplication
  and diff risk, neither of which fails the gate.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run test tests/phone-*browser.test.ts tests/screens-phone-browser.test.ts
  tests/terminal-find-browser.test.ts tests/orchestration-question-browser.test.ts
  tests/webkit-tests.test.ts`: 516 pass, 1 fail. The failing test, from issue
  1192, tapped the removed "Fit terminals to this phone" switch. It now changes
  the tap-to-move switch, and `bun run test
  tests/phone-settings-gear-browser.test.ts` then: 12 pass, 0 fail, three times.
- CI then failed once: after a reconnect, a long line was sent without its
  bracketed paste markers. The mirror painted between a snapshot's reset and its
  output. With a 30 ms pause added to the paint, the reconnect test in
  `tests/phone-terminal-input-browser.test.ts` failed 2 of 3 runs; with the fix,
  which draws a reset only with what follows it, 3 of 3 passed. A test in
  `tests/phone-mirror.test.ts` fails without the fix. Then, before the rebase
  onto ff97d553, `bun run test tests/phone-terminal*browser.test.ts
  tests/phone-desktop-size-browser.test.ts
  tests/phone-direct-typing-browser.test.ts tests/phone-pinch-browser.test.ts
  tests/phone-settings-gear-browser.test.ts`: 133 pass, 0 fail.
- Pre-push `bun run check:audit` on ff97d553: 10537 pass, 0 fail.
- `tests/screens/phone-terminal.png` was replaced: the sample's long lines now
  wrap to the phone. The new and old images were compared by eye.

## What was seen

- `tests/phone-desktop-size-browser.test.ts`: on the real bridge and terminal
  sessions, opening, typing on the phone and the desktop in turn, the keyboard,
  turning, a reconnect, and leaving and coming back left the pseudo terminal at
  100 by 30. Its rows were one fewer only for the redraw as a phone opens it
  (issue 1123). No `resizeTerminal` or `widenTerminal` frame was sent.
- Claude Code 2.1.358 against a local stand-in for the API, drawn at a phone's
  width: prose, lists, and the prompt wrapped, and a table and a diff kept their
  rows. Looked at by eye.

## Not checked

- A real phone with a real desktop, with Claude Code and Codex.
- A desktop build.
- WebKit: the phone's browser tests run on Chrome only here.
