# Issue 1402: the app and the session host read a session's status with one module

Machine: Linux 7.3.9-76070309-generic x86_64, Bun 1.4.5, git 2.43.0.

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run test tests/status-tracker.test.ts tests/session-host-alerts.test.ts tests/session-host.test.ts tests/status-files.test.ts tests/session-input.test.ts tests/terminals.test.ts tests/terminals-kept.test.ts tests/mock-terminals.test.ts tests/mock-status-hooks.test.ts tests/program-status.test.ts tests/agent-status.test.tsx tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`:
  741 pass, 1 skip, 0 fail.
- Before the change, `bun run test tests/session-host-alerts.test.ts tests/terminals.test.ts tests/terminals-kept.test.ts tests/session-host.test.ts tests/mock-terminals.test.ts tests/mock-status-hooks.test.ts tests/program-status.test.ts`:
  431 pass, 0 fail.
- The new test "a probe of the program that took a session over is answered
  into that program" (`tests/session-host.test.ts`), run with the old
  `started.child.write` put back: fails with "Terminal is closed".
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: pass, no issue
  introduced in 14 changed files.
