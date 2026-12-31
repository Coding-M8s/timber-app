# Status hooks for Cursor CLI and OpenCode on Windows (issue 1595)

- **Try:** Turn on and Remove in Settings, Agents in the built app, for a
  Cursor CLI row and an OpenCode row, and watch the session's status go
  working, needs you, and done. The main process's part and the agents'
  lines were run on Windows 11 (see
  [the record](../verification/1595-windows-status-hooks.md)); the dialog
  and a live session's status were not.
- **Try:** OpenCode's needs you on Windows: a permission it asks for, a
  question, and a turn stopped with Esc. Only busy and idle were run.
- **Try:** Cursor CLI's turn stopped with Esc or Ctrl+C on Windows.
- **Try:** A home folder with a junction or a OneDrive folder on the way to
  `~\.cursor` or `~\.config\opencode`, which the app may take as a link.
- **Start at:** `src/bun/status-hook-files.ts`, `src/shared/status-hooks.ts`
  (`STATUS_HOOK_POWERSHELL_SCRIPT`)
- **Tests that skip Windows:** the suites of `tests/status-hook-files.test.ts`
  and `tests/opencode-status-hook.test.ts` (modes and links);
  `tests/status-hook-files-windows.test.ts` runs there.
