# A phone shows an idle agent's whole screen (issue 1123)

Run on 2026-12-21, Linux x64 with Bun 1.4.5, xterm.js 6.0.0, and Claude Code
2.1.353.

## With the real Claude Code

A throwaway script started `claude` through `createTerminalSessions` at
100x30, with a home folder of its own, no account, and a status line that
prints the seconds each second. Nothing was typed. Once Claude Code was idle, only what it printed in the
next 4 seconds, about 300 characters, was drawn by xterm without a window, in
place of kept text of which only the ticks are left. Then `redraw` was called
twice at once.

| Claude Code | Before `redraw` | After |
|---|---|---|
| not in full screen | a lone `9` | the same screen as from the whole output |
| in full screen | a lone `9` and the sign-in note | the same screen as from the whole output |

Both times the pseudo terminal got two sizes, 100x29 and 100x30, and the size
told to phones stayed 100x30.

## Commands

- `bun run test tests/terminal-redraw.test.ts tests/terminals.test.ts tests/phone-bridge.test.ts tests/terminals-kept.test.ts tests/terminal-parse.test.ts tests/phone-handlers.test.ts tests/engine-drift.test.ts tests/engine-contract/bun.test.ts tests/phone-repositories.test.ts tests/palette.test.ts tests/phone-orchestration.test.tsx`:
  782 pass, 0 fail.
- `bun run test tests/phone-terminal-browser.test.ts tests/phone-terminal-links-browser.test.ts tests/phone-terminal-select-browser.test.ts tests/phone-pinch-browser.test.ts tests/phone-direct-typing-browser.test.ts tests/phone-attachments-browser.test.ts tests/phone-dispatch-browser.test.ts tests/phone-orchestration-browser.test.ts tests/terminal-lent-browser.test.ts`:
  125 pass, 0 fail. Before that, 4 failed. The two whose names were kept, in
  the first file, expected that a phone never changes a session's size; they
  now allow for the redraw.
- `bun run test tests/phone-terminal-browser.test.ts -t "1123"`: 1 pass. Added
  after the run above: the phone's page shows the whole screen of an agent
  whose kept text holds only ticks, after one redraw.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues.
- Not tried: a real phone, the desktop app, Codex, macOS, Windows, and the
  full suite, which CI runs.
