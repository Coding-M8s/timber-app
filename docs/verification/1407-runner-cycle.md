# One module runs the runners' cycle (issue 1407)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/runner-cycle.test.ts tests/orchestration-wiring.test.ts tests/worker-limit-runner.test.ts tests/review-loop-runner.test.ts tests/follow-up-runner.test.ts tests/check-return-runner.test.ts tests/orchestrator-switch.test.tsx tests/mock-orchestration.test.ts tests/crew-plan-runner.test.ts tests/crew-race.test.ts`:
  342 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/mock-sidebar-changes.test.ts tests/backups-store.test.tsx tests/done-background.test.tsx`:
  295 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues.
- With the guard taken out, its test failed: the check-return timer set after a
  removal, the second drop after the repository's turn, and the removal check
  while a view is read.
- Not tried: the desktop app by hand, Windows, macOS, the full suite.
