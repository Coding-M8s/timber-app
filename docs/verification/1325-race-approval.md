# A race that cannot start is not approved (issue 1325)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0. No Timber runs: the tests use the fake arenas of
`tests/support/dispatch-scene.ts` and the mock engine.

- `bun run test tests/check-return-runner.test.ts tests/crew-answers.test.tsx tests/crew-plan-runner.test.ts tests/crew-plan.test.tsx tests/crew-race.test.ts tests/dispatch-dialog.test.tsx tests/dispatch-plan-hold.test.ts tests/dispatch-race.test.ts tests/engine-drift.test.ts tests/follow-up-runner.test.ts tests/mock-dispatch.test.ts tests/orchestration-plan-browser.test.ts tests/orchestration-review-browser.test.ts tests/orchestrator-switch.test.tsx tests/phone-bridge.test.ts tests/phone-crew.test.tsx tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration.test.tsx tests/phone-protocol.test.ts tests/review-loop-runner.test.ts tests/store.test.ts tests/worker-limit-runner.test.ts tests/worker-limit.test.ts`: 816 pass, 0 fail.
- After a change to how the cards pass the queue's limit, `bun run test tests/crew-plan.test.tsx tests/crew-plan-runner.test.ts tests/crew-race.test.ts tests/dispatch-race.test.ts tests/phone-orchestration-plan-browser.test.ts tests/orchestration-plan-browser.test.ts tests/phone-crew.test.tsx`: 156 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in 14 changed files.
- Not tried: a real Timber, the desktop build, a real phone, Windows, macOS, the full suite.
