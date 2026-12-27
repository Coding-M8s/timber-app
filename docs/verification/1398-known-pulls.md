# One module owns the last known pull requests (issue 1398)

Run on Linux x64 with Bun 1.4.5 and Git 2.43:

- `bun run test tests/known-pulls.test.ts tests/orchestration-wiring.test.ts tests/dispatch-*.test.ts tests/worker-limit-runner.test.ts tests/review-loop-runner.test.ts tests/crew-*.test.ts tests/check-return-runner.test.ts tests/follow-up-runner.test.ts tests/quick-fix.test.ts`: 476 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run test` with the test files outside the browser ones that build an engine or the wiring (`grep -rl -E "createAppOrchestration|readPullRequests|listPullRequests|createOrchestration|createMockEngine" tests --include=*.test.ts --include=*.test.tsx | grep -v browser`), and `tests/engine-contract/*.test.ts`: 5408 pass, 1 skip, 0 fail, before the last two tests were added.
- `bun run test tests/orchestration-limit-browser.test.ts tests/orchestration-review-browser.test.ts tests/orchestration-crew-browser.test.ts tests/orchestration-board-browser.test.ts`: 23 pass, 0 fail.
- Not tried: the desktop app by hand, Windows, macOS, the full suite.
