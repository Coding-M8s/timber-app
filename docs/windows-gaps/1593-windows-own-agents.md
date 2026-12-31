# Workflow and arena agents asleep on Windows (issue 1593)

- **Try:** in the built app, start a workflow whose own command is `claude`
  or `codex`, and an arena with a Claude Code and a Codex attempt. Put each
  to sleep from its chip, Start it again, and see it come back in the same
  conversation. Quit the app with them running, open it again, and Start
  each sleeping chip. Keep a winner whose agent is still open, with "take
  the arena's name", and see its chip start again in the new folder. Then
  the same with the other agents of the registry, and the `Bun.Terminal`
  fallback where node-pty cannot load. A workflow command that starts its
  agent as its child is not read on Windows; it has its own issue. What was tried without the window is
  in [the record](../verification/1593-windows-own-agents.md).
- **Start at:** `src/bun/session-layout.ts` (`typedAgents`, `movedTo`),
  `src/bun/windows-foreground.ts`
- **Tests that skip Windows:** `tests/workflow-agent-session.test.ts`, the
  arena attempts of `tests/terminals.test.ts`, and the typed agents and
  issue 761 suites of `tests/session-layout.test.ts`, which use POSIX
  shells and paths. `tests/windows-own-agents.test.ts` runs the same rules
  on Windows only.
