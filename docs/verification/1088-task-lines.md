# Task lines through TIMBER_APP_STATUS (issue 1088)

Run on Linux x64 (Pop!_OS, kernel 7.2.15) with Bun 1.4.5 and Git 2.43.0, on
2026-12-20:

- `bun run test tests/task-lines.test.ts tests/program-status.test.ts tests/status-files-split.test.ts tests/status-files.test.ts tests/session-host-alerts.test.ts tests/host-protocol.test.ts tests/kept-sessions.test.ts tests/status-hooks.test.ts tests/opencode-status-hook.test.ts tests/session-host.test.ts tests/terminals-kept.test.ts tests/row-activity-format.test.ts`:
  278 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 18 changed files.

What the tests cover:

- Parsing (`tests/task-lines.test.ts`): a task line read by the OSC 7501
  report rules with `id` required; `title` and `msg` dropped, and a line
  whose `title` or `msg` breaks the rules dropped; a missing or bad path, an
  unknown state, an `app` over its limit, and a line over 256 bytes
  dropped; a line with an `agent` key read as a hook's line only.
- Lifecycle and root protection (`tests/task-lines.test.ts`): working,
  error, done, and clear of a task and its descendants leave the root as it
  was; past 128 records a new path is dropped, so a flood never pushes out
  the root; a task named `advisor-review` gives `reviewChildren` while it
  runs and not once it is done.
- Coexistence (`tests/session-host-alerts.test.ts`): in the session host's
  tracker, a task line lands while the program reports natively and
  whatever the program is, never sets `native`, and a hook's line still
  lands after one.
- End to end in a real session (`tests/session-host-alerts.test.ts`, "a
  wrapper with no terminal"): a real shell in a pseudo terminal writes a
  native root report, then runs a wrapper under `setsid` with its input and
  output taken from it (no controlling terminal), which appends task lines
  to `$TIMBER_APP_STATUS`. The app's session and the host's tracker read
  the same children, and the root stays the native one.
- Status file (`tests/status-files.test.ts`): a task line longer than a
  hook's line is read, one over its limit is dropped whole.
- Kept sessions (`tests/kept-sessions.test.ts`, `tests/host-protocol.test.ts`):
  a task line written to a kept session's file reaches the attached app
  through the host's new `task` message; protocol version 3 with
  `tests/fixtures/host-protocol/v3.json`; a `task` message whose text is no
  task line is refused.

The wrapper in docs/architecture.md ("Task lines", "A wrapper") was run with
`sh` (dash) against a stand-in `agy` script that exits 0, exits 3, or sleeps:

- Exit 0: the file got `id=advisor-review:state=working` then
  `id=advisor-review:state=done`; the wrapper exited 0.
- Exit 3: `working` then `error`; the wrapper exited 3.
- Sent SIGTERM while running: `working` then `clear`; the wrapper exited 130.
- `TIMBER_APP_STATUS` unset: nothing written, exit 0, nothing printed.
- `TIMBER_APP_STATUS` naming a file in a folder that does not exist: exit
  0, nothing printed (also with `bash`).

Not tried: the real `agy -p` (Antigravity CLI) and the desktop app's
sidebar by hand; whether an agent's sandbox lets its shell tool write to the
status folder; a version 2 session host left running from before (it drops
task lines, as docs/decision-kept-sessions.md says); Windows and macOS; the
full suite.
