# 1122: history cut inside a sequence prints no leftovers

2026-12-21, Linux x64, Bun 1.4.5, Git 2.43.0.

## Before the change

A cut fell inside a sequence not only in a part longer than the limit, as the
issue says, but also where whole pieces were dropped from the front, since
pieces and the parts a program prints end anywhere.

`bun run test tests/terminal-parse.test.ts` with the new tests and the old
`src/shared/terminal.ts`: 54 pass, 5 fail. The failures were the three sweeps
of a cut at every place in a colored line, the sequence still open at the end
of the kept text, and the mode sequence that is now put back as 1047.

## Commands

- `bun run test tests/terminal-parse.test.ts tests/terminal-recordings.test.ts
  tests/terminal-redraw.test.ts tests/phone-bridge.test.ts
  tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts
  tests/chops.test.ts tests/cli-first-setup.test.ts
  tests/editor-launch.test.ts tests/editor-session.test.ts
  tests/handoffs.test.ts tests/kept-agents.test.ts
  tests/kept-sessions-crash.test.ts tests/kept-sessions.test.ts
  tests/launch-listing.test.ts tests/mock-terminals.test.ts
  tests/phone-attachments-browser.test.ts
  tests/phone-direct-typing-browser.test.ts tests/phone-live-browser.test.ts
  tests/phone-pinch-browser.test.ts tests/phone-terminal-browser.test.ts
  tests/phone-terminal-links-browser.test.ts
  tests/phone-terminal-select-browser.test.ts tests/ports.test.ts
  tests/session-host-alerts.test.ts tests/session-host.test.ts
  tests/session-layout-lost.test.ts tests/session-layout-panes.test.ts
  tests/session-layout-running.test.ts tests/session-layout-split.test.ts
  tests/session-layout.test.ts tests/session-naming.test.ts
  tests/session-sleep.test.ts tests/session-timber.test.ts
  tests/status-files.test.ts tests/store.test.ts tests/terminals-kept.test.ts
  tests/terminals.test.ts tests/terminals-windows.test.ts
  tests/workflow-agent-session.test.ts tests/worktree-setup-session.test.ts
  --parallel=3`: 1393 pass, 16 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: passes, no findings.

## Known limits

- A sequence longer than the whole history (512 KiB) and still unfinished when
  a terminal is drawn from the history can print its later part.
- Of the 8-bit control characters only the string terminator U+009C is read,
  and a control character between ESC and the character after it is not
  followed. Programs rarely print either.
- Text whose color sequence was cut shows in the default color until the next
  one.
- A terminal recording (`createRecorder`) drops whole events and can still
  start inside a sequence. It was not changed.
- A session host already running cuts its own history as before, until it
  ends.

## Not tried

- The desktop app run by hand.
- macOS and Windows.
- The full test suite and `bun run check:fallow` with coverage, which CI runs.
