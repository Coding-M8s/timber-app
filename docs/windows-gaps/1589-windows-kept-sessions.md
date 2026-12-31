# Sessions kept running after Timber quits, on Windows (issue 1589)

- **Try:** in the installed app, with "Keep sessions running when Timber
  quits" on, start a command that prints for a while and an agent at work,
  quit, wait, and open Timber again: both are there with what they printed
  meanwhile, under their names, with the agent's status and conversation.
  Do the same after ending Timber in Task Manager. Quit with only kept
  sessions (no question), and with a session the app runs (Cancel, "Stop all
  and quit", "Quit"). Close one kept session, Stop all, and "Stop all and
  quit", and check Task Manager for what the sessions ran. Install an update
  while sessions are kept, and see the new version take them over. Uninstall
  from Settings while sessions are kept: they end, and
  `%LOCALAPPDATA%\timber-app` holds no `timber-app-host-*` folder (the copies
  of the host are in it). While Timber is closed, a kept agent that needs you, is
  done, errs, or crashes shows a toast with its sound; a click opens Timber
  on that session. No console window opens at any point. From a second
  Windows account, the first account's pipe cannot be opened.
- **Start at:** "On Windows" under "Kept sessions" in
  [the architecture](../architecture.md), `src/bun/session-host.ts`,
  `src/bun/windows-host.ts`, `src/bun/windows-security.ts`, and
  `src/bun/process-tree.ts`.
- **Tests that skip Windows:** the Linux host suites `tests/session-host.test.ts`,
  `tests/kept-sessions.test.ts`, `tests/kept-sessions-crash.test.ts`, and
  `tests/terminals-kept.test.ts`, which use `/bin/sh` and Unix sockets.
  `tests/session-host-windows.test.ts` runs the host on Windows, and skips
  everywhere else.
