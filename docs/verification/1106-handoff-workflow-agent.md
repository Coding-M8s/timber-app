# A handoff that names a workflow starts the workflow's agent (issue 1106)

Run on Linux x64 (Fedora 44, kernel 7.3.3) with Bun 1.4.5, Git 2.56.1, and
Timber 0.5.4:

- `bun run typecheck`: no errors.
- `bun run test tests/handoffs.test.ts tests/worktree-handoff-store.test.ts tests/repository-agents.test.tsx tests/engine-contract/mock.test.ts --parallel=1`:
  111 pass, 1 skip (the terminals suite's `listens` case, which only the
  main process's engine runs), 0 fail, 522 expect() calls.
- `bun run test tests/engine-contract/bun.test.ts --parallel=1`: 75 pass,
  0 fail, 267 expect() calls. The new terminals-suite cases (a workflow with
  a fallback agent starts its own agent or the fallback; one that turns the
  agent off starts nothing) ran against the main process's engine with the
  installed Timber, for the window's and a phone's build.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 12 changed files.
- Not tried: a real `timber new -w <workflow>` typed in the desktop app's
  terminal, the desktop build, Windows, macOS, the browser tests, and the
  full suite (left to CI).

After the final review's fixes (an events-suite handoff case for the mock
and desktop engines, `readHandoff` in `src/shared/host-protocol.ts`, the
workflow read only for a listed repository, moved into `handoffWorkflows`):

- `bun run typecheck`: no errors.
- `bun run test tests/host-protocol.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/worktree-handoff-store.test.ts --parallel=1`:
  82 pass, 1 skip (the same `listens` case), 0 fail, 632 expect() calls.
- `bun run test tests/worktree-handoff-store.test.ts --parallel=1`, after
  `takeHandoff`'s read moved into `handoffWorkflows`: 22 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 18 changed files.
