# Phone terminal: typing keeps your place (issue 1491)

Run on Linux x64 with Bun 1.4.5.

## What jumps

Claude Code 2.1.358 and Codex 0.179.0 each ran in a pseudo terminal of 100 by 30, read by
xterm, with a sandbox home folder and a stand-in for the model's API on this machine that
answered with 120 lines. Full screen was scrolled with mouse wheel reports, then `q`, `w`,
a paste, and Return were written.

- Claude Code full screen (`CLAUDE_CODE_NO_FLICKER=1`) and Codex's default: the chat kept
  its place through the letters and the paste, with the input line below it. Return jumped
  to the latest message. A click on "Jump to bottom" or "Back to bottom" jumped too.
- Claude Code classic and `codex --no-alt-screen`, and `bash`: the history was in the
  terminal's scrollback, where the program cannot scroll it.
- All of them left the real cursor on the input line.

## The change

- `bun run test tests/phone-swipe-browser.test.ts tests/phone-cursor-move.test.ts tests/phone-direct-input.test.ts`:
  61 pass, 0 fail. With the old `typed()` put back, the three typing browser tests failed;
  with only the put-back of the top line turned off, the one for a growing prompt failed;
  without the anchor being retaken on a resize, the one for other columns ended 161 lines
  away.
- `bun run test tests/phone-terminal-browser.test.ts tests/phone-terminal-input-browser.test.ts tests/phone-mirror.test.ts tests/phone-wrapped-pane.test.ts tests/phone-terminal-place.test.ts tests/phone-sideways-terminal-browser.test.ts tests/phone-terminal-select-browser.test.ts tests/phone-terminal-size-browser.test.ts tests/phone-pinch*.test.ts tests/phone-terminal-dictation-browser.test.ts tests/phone-direct-typing*.test.ts tests/phone-appearance*.test.ts tests/theme*.test.ts`:
  259 pass, 0 fail.
- `bun run test tests/phone-tap-answer.test.ts tests/phone-tap-browser.test.ts tests/phone-tap-choice-browser.test.ts tests/phone-tap-move.test.ts`:
  62 pass, 0 fail.
- `bun run typecheck` and `bun run check:build`: no errors.
- `bun run check:fallow:quick` and `bunx --no-install fallow audit --base origin/main`:
  no introduced issues.
- The pre-push audit (`bun run check:audit`) refused three page functions that no test ran
  in its coverage, so their decisions moved into `cellInView` and `mayPutBack`
  (`src/phone/terminal-place.ts`) and `src/phone/typed-line.ts`, after the rebase on main.
  Then `bun run test tests/phone-terminal-place.test.ts tests/phone-swipe-browser.test.ts`:
  23 pass, 0 fail. `bun run typecheck` and `bun run check:audit`: no issues.
- The bar was looked at in a screenshot of the headless Chrome page.
- Not tried: a real phone, WebKit, the full suite.
