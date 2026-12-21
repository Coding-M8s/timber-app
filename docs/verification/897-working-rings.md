# Every working agent's ring turns, selected or not (issue 897)

Run on 2026-12-21 on Linux x64 (Fedora Linux 44, kernel 7.3.3) with Bun 1.4.5,
Claude Code 2.1.353, and Codex CLI 0.179.0.

## Was it reproduced?

No. A ring that turns only while its worktree is selected was not seen, and
its cause is not confirmed. What was tried:

- Real agents in three worktrees each, through the app's own session code
  (`createTerminalSessions` in `src/bun/terminals.ts`, from a script), without
  the window. Every 4 seconds another session was treated as the selected one,
  by the focus reports a terminal sends. No session was shown for the first 16
  seconds: its questions to the terminal (device attributes, cursor position,
  colors) went unanswered, as they do for a session never shown.
  - Codex, each running `sleep`: all three went `idle`, `working`, `done`, and
    stayed `working` whichever was selected, shown or never shown.
  - Claude Code, with a throwaway config folder and a stand-in for its API on
    this machine, so no model was used: the same.
  - Both reported `working` exactly once in the turn.
- The real interface over the mock engine, in headless Chromium (the new tests
  below): agents working in three worktrees, two of them in one.

## What was wrong

When sessions are kept running after the app quits (a setting, off by
default) and the app falls more than 1 MiB behind the session host's output,
the host sends the last 512 KiB in one part. The app then dropped each
record it had and read the status from that part alone. As an agent says
`working` once in a turn, and hook and task lines are never in the output, the
state was lost: the row went from the ring to the plain "Running" dot at the
next report, such as a task's, until the agent's own next report. This came
with kept sessions, commit 798470ad (issue 171). It depends on how much agents
print, not on what is selected, so it may not be what was first seen.

Before the fix, the test of it failed: the status was null where Working was
expected.

## The fix, and what the tests cover

The host's replay now carries the status it read itself, and the app takes it
(host protocol version 4).

- `bun run typecheck`: no errors.
- `bun run test tests/terminals-kept.test.ts tests/host-protocol.test.ts tests/session-host.test.ts tests/kept-sessions.test.ts --parallel=1`:
  124 pass, 0 fail. New: a working agent and its task stay Working after the
  app fell behind; so does what a status hook said; a turn that ended
  meanwhile is told at once; an older host is read as before; a real host with
  a real program that prints 3 MB to a paused app sends the status.
- After the review, which found that the host kept a typed agent's Working
  after that agent had left: the host now ends it too, and a test in
  `tests/session-host.test.ts` holds it.
  `bun run test tests/session-host.test.ts tests/terminals-kept.test.ts tests/session-host-alerts.test.ts --parallel=1`:
  96 pass, 0 fail. `bun run typecheck` and the fallow audit: no issues.
- `bun run test tests/working-agents-browser.test.ts --parallel=1`: 12 pass, 0
  fail, in headless Chromium. New: with agents working in three worktrees,
  each selected in turn, every ring stays the same running animation, never
  started again or drawn afresh; an agent that finishes or starts while
  another worktree is selected changes only its own ring; a Done agent's row
  shows its running task, selected or not; the rings stand still while the
  window is away (`data-away`) and turn once it is back.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  12 changed files.

## Known limits

- A session kept by a host from before version 4 is still read from its text.
- A typed agent whose `working` the host reads before the app says it runs in
  front has that report ended by the host. A catch-up later in the same turn
  then shows it as Running until its next report. Seen by reading only.

## Not tried yet

- Quitting and opening the built app with agents at work. The takeover is
  tested with a stand-in host: two agents in one worktree come back Working
  and stay so at the next report.
- The installed app, by eye, with real agents, on this or any other machine.
- macOS and Windows. There, whether the window counts as focused before the
  first click in it is not known; if it does not, every ring stands still
  until that click.
- The full test suite, which CI runs.
