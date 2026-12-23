# Renamed session chips keep their names after a restart (issue 1151)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0.

Reproduced first: a renamed kept session, taken back with a saved entry that
has no name, showed its name in the chip and answered `name: null` to the
save, which dropped it.

- `bun run test tests/terminals-kept.test.ts tests/session-layout-lost.test.ts -t "issue 1151"`
  with `src/` as before the change: 9 fail, 1 pass (the one that passes pins
  how a carry from an older app is read, which did not change).
- `bun run test tests/terminals-kept.test.ts tests/terminals.test.ts tests/terminals-parts.test.ts tests/terminals-windows.test.ts tests/session-layout.test.ts tests/session-layout-lost.test.ts tests/session-layout-running.test.ts tests/session-layout-panes.test.ts tests/session-layout-split.test.ts tests/session-sleep.test.ts tests/session-wakes.test.ts tests/host-protocol.test.ts tests/session-host.test.ts tests/session-host-alerts.test.ts tests/kept-sessions.test.ts tests/kept-sessions-crash.test.ts tests/kept-agents.test.ts tests/mock-terminals.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/session-restore.test.tsx tests/saved-sessions-parse.test.ts tests/workflow-agent-session.test.ts tests/worktree-setup-session.test.ts tests/editor-session.test.ts tests/arena-sessions.test.ts tests/session-timber.test.ts tests/session-naming.test.ts tests/shutdown.test.ts tests/sessions.test.tsx`:
  1036 pass, 1 fail. The failure was a test that expected a saved name that is
  taken to be numbered. It now expects the name as saved, and
  `bun run test tests/terminals.test.ts`: 203 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with
  complexity warnings (estimated without coverage).

The restarts in these tests are a new client, saved layout, and terminals over
a real session host and `sessions.json`; a computer restart is the same with
the host stopped after the app quit. Stand-in programs play the agents.

Not tried: the desktop app by hand, a real computer restart, a real agent,
macOS, Windows, the full suite.
