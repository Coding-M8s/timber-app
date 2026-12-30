# One place that says whether an agent's plan has room (issue 1574)

Run on Linux x64 with Bun 1.4.5:

- On the code before the change, with only the new race test added,
  `bun run test tests/dispatch-plan-hold.test.ts`: 20 pass, 0 fail. It pins
  that one racer's failed read holds no part of a race.
- `bun run test tests/plan-room.test.ts tests/plan-hold.test.ts
  tests/dispatch-plan-hold.test.ts tests/worker-limit.test.ts
  tests/worker-limit-runner.test.ts tests/review-loop-runner.test.ts
  tests/orchestrator-switch.test.tsx tests/dispatch-runner.test.ts
  tests/dispatch-race.test.ts tests/dispatch-stacked.test.ts
  tests/orchestration-wiring.test.ts tests/mock-orchestration.test.ts
  tests/mock-dispatch.test.ts tests/dispatch-plan-wiring.test.ts`: 281 pass,
  0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in
  13 changed files (16 inherited findings excluded).
- `git grep -nw judgePlan -- src`: only `src/shared/plan-hold.ts`, which defines
  it, and `src/shared/plan-room.ts`, which calls it.
- Not tried: a desktop build, a real plan read, Windows, macOS, the full suite.
