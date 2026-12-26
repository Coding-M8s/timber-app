# Dispatch works out its own facts (issue 1284)

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/mock-dispatch.test.ts tests/dispatch-*.test.ts tests/dispatch-dialog.test.tsx tests/dispatched-workers.test.ts tests/stacked-start.test.ts tests/stacked-start-window.test.tsx tests/quick-fix.test.ts tests/quick-fix-window.test.tsx tests/mock-terminals.test.ts tests/mock-sleeping-agents.test.ts tests/sleep-window.test.tsx tests/terminal-sessions.test.ts tests/terminals-kept.test.ts tests/session-restore.test.tsx tests/session-naming.test.ts tests/phone-demo-engine.test.ts tests/engine-drift.test.ts tests/engine-core.test.ts tests/orchestration-board.test.tsx tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/store.test.ts tests/arena-sessions.test.ts tests/arenas-view.test.tsx`: 927 pass, 1 skip, 0 fail.
- `tests/mock-dispatch.test.ts` with the mock answering no sleeping agents, as
  it did before: fails, the second quick fix starts.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- Not tried: Windows, macOS, the full suite, the desktop app by hand.

The sleeping case is not an engine contract case: the suites cannot sleep an
agent on the main process's side (`tests/engine-contract/engines.ts` answers no
sleeping agents there), and their scene has no tracker.
