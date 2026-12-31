# Containers on a phone (issue 1621)

- **Try:** with Docker Desktop and a Windows desktop, open Containers on a
  paired phone, with the desktop's window minimized too. Stop, start, and
  remove a container of a worktree, and check that "Stop all" and "Remove
  stopped" of the containers in no worktree are off, saying why
  (issue 1644).
- **Start at:** `src/bun/containers.ts`, `src/bun/phone-handlers.ts`
- **Tests that skip Windows:** none.
