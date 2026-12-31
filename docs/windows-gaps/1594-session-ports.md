# Ports of sessions on Windows (issue 1594)

- **Try:** in the built app, start a dev server in a Terminal chip's
  PowerShell, such as `bun run dev` or `npx vite`: the header's ports item
  lists its port under Sessions with the chip's name, and drops it within a
  few seconds of Ctrl+C. Start a server on the same port from another
  worktree's chip (one on `127.0.0.1`, the other on `::1`): both worktrees
  show "also ..." in red and the sidebar rows show "port clash". Then the
  same from cmd.exe and PowerShell 7, and from an agent's session. What was
  tried without the window is in
  [the record](../verification/1594-session-ports.md).
- **Start at:** `src/bun/session-ports.ts` (`windowsSessionListeningPorts`),
  `src/bun/windows-listeners.ts`
- **Tests that skip Windows:** none new. The real Windows suite of
  `tests/windows-listeners.test.ts` runs on Windows only.
