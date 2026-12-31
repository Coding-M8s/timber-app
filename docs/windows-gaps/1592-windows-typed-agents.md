# Agents typed into a terminal on Windows (issue 1592)

- **Try:** in the built app, type `claude` and `codex` into a Terminal chip's
  PowerShell: the chip shows the agent's mark while it runs and `>_` again
  once it quits. Send a prompt, quit the app, and open it again: the chip comes
  back in the same conversation. Then the same in PowerShell 7 and cmd.exe, and
  with the other agents of the registry. See whether the typed agent's Working
  status then counts in the title bar, which the design still gives as Linux
  only. What was tried without the window is in
  [the record](../verification/1592-windows-typed-agents.md).
- **Start at:** `src/bun/windows-foreground.ts`, `src/bun/windows-processes.ts`
- **Tests that skip Windows:** none. The real Windows suite of
  `tests/windows-processes.test.ts` runs on Windows only.
