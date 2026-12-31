# `timber crew` from the app's sessions on Windows (issue 1591)

- **Try:** in the built app, start an orchestrator from its tile, and have it
  run each crew command (`propose`, `delegate`, `wait`, `send`,
  `status --json`) while a worker it delegated runs `ask` and `add`.
  Answer the worker's question on its card and on a paired phone. Stop a
  `crew ask` with Ctrl+C, and see its question leave the card after 30
  seconds. Start one from an elevated terminal too: its question then stays,
  with nothing said about waiting. Try it with Codex started by the app, which
  gets the folder by `-c shell_environment_policy.set.TIMBER_APP_CREW=...`,
  and with Claude Code.
- **Try:** end the app from Task Manager while sessions run, start it again,
  and check that `%LOCALAPPDATA%\timber-app\crew` no longer holds their
  `timber-app-crew-*` folders.
- **Try:** signed in as another Windows account that is not an
  administrator, try to list, read, and write in
  `%LOCALAPPDATA%\timber-app\crew` and the folders in it: each must be refused.
  `icacls` shows only the person, SYSTEM, and Administrators there, but no
  second account was tried.
- **Start at:** `src/bun/windows-crew-folder.ts`,
  `src/bun/windows-crew-processes.ts`, `createWaitingAsks` in
  `src/bun/crew-waiting.ts`, and `add` and `cleanup` in `src/bun/crew.ts`.
- **Tests that skip Windows:** the suites of `tests/crew.test.ts` that need
  file modes or symbolic links: "the sessions' crew folders", "terminal
  sessions and their crew folders", and "a worker's report and its answered
  questions".
