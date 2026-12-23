# A kept session stays seen after a restart (issue 1206)

Run on Pop!_OS 24.04, Linux x64, with Bun 1.4.5 and Git 2.43.0.

Reproduced first: with the new tests and the code as it was, `bun run test
tests/terminals-kept.test.ts tests/session-host.test.ts
tests/host-protocol.test.ts` gave 118 pass and 10 fail. Among the failures, a
session seen before a quit or a kill came back unseen through a real session
host.

After the fix:

- `bun run test tests/terminals-kept.test.ts tests/session-host.test.ts
  tests/host-protocol.test.ts`: 128 pass, 0 fail.
- `bun run test` with the 30 files that cover the changed modules
  (`tests/terminals-kept.test.ts`, `tests/terminals.test.ts`,
  `tests/terminals-windows.test.ts`, `tests/session-host.test.ts`,
  `tests/session-host-alerts.test.ts`, `tests/host-protocol.test.ts`,
  `tests/kept-sessions.test.ts`, `tests/kept-sessions-crash.test.ts`,
  `tests/kept-agents.test.ts`, `tests/seen-status.test.tsx`,
  `tests/handoffs.test.ts`, `tests/status-files.test.ts`,
  `tests/session-layout.test.ts`, `tests/session-layout-lost.test.ts`,
  `tests/session-layout-panes.test.ts`,
  `tests/session-layout-running.test.ts`,
  `tests/session-layout-split.test.ts`, `tests/session-sleep.test.ts`,
  `tests/session-timber.test.ts`, `tests/workflow-agent-session.test.ts`,
  `tests/worktree-setup-session.test.ts`, `tests/chops.test.ts`,
  `tests/ports.test.ts`, `tests/launch-listing.test.ts`,
  `tests/editor-session.test.ts`, `tests/editor-launch.test.ts`,
  `tests/bot-overview.test.ts`, `tests/cli-first-setup.test.ts`,
  `tests/engine-contract/bun.test.ts`,
  `tests/engine-contract/mock.test.ts`): 975 pass, 18 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: pass, no finding
  introduced.

The drop at each report was checked by taking it out: without `forgetSeen` in
`terminals.ts`, three tests of a turn that came and went fail; without the
tracker's `changed` in the session host, two do.

Known gaps, both while Timber is open:

- An app that fell behind the host is given only the latest status, so a turn
  that came and went in that gap leaves the session seen, as before this
  change. The host is told the mark again, so it now also holds after a
  restart.
- A window that already draws a session seen keeps doing so when a whole turn
  reaches the main process in one part, since it never sees the state between.

Not tried: the installed app's window, a real phone, a host left running by
the build before this one (stood in for by a session with no `seen` of the
host's), Windows, macOS, and the full suite.
