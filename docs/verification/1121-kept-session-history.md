# 1121: a kept session keeps its history after Timber restarts

2026-12-21, Linux x64, Bun 1.4.5, Git 2.43.0, headless Chrome for the browser
tests.

## Before the change

The four new tests ran first against the old code and failed: 300 characters
held after a full replay and the next 300 characters.

## Commands

- `bun run test tests/terminal-parse.test.ts tests/terminals-kept.test.ts
  tests/session-host.test.ts tests/phone-bridge.test.ts
  tests/terminal-store.test.tsx --parallel=1`: 324 pass, 0 fail. Thirty kept
  sessions with full buffers were taken over in 50 ms, against 68 ms before the
  change, one run of each.
- `bun run test tests/terminals.test.ts tests/terminal-sessions.test.ts
  tests/session-naming.test.ts tests/session-timber.test.ts
  tests/status-files.test.ts tests/workflow-agent-session.test.ts
  tests/worktree-setup-session.test.ts tests/session-host-alerts.test.ts
  tests/kept-sessions-crash.test.ts --parallel=3`: 315 pass, 0 fail.
- `bun run test tests/mock-terminals.test.ts tests/phone-terminal-browser.test.ts
  tests/phone-live-browser.test.ts tests/engine-contract/bun.test.ts
  tests/engine-contract/mock.test.ts --parallel=2`: 255 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: passes.

## Known limits

The oldest text kept can start inside an escape sequence other than a terminal
mode, such as a color or a title, so a few stray characters can show at the very
top of the history. That was so before for a part longer than the limit.

## Not tried

- The desktop app restarted by hand over a kept session.
- macOS and Windows.
- The full test suite, which CI runs.
