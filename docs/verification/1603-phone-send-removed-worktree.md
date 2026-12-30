# Refuse to send a review's decisions into a worktree being removed (issue 1603)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1:

- `bun run test tests/review-send.test.ts tests/removals.test.ts tests/session-wakes.test.ts tests/phone-removal.test.ts tests/phone-bridge.test.ts tests/engine-drift.test.ts tests/engine-core.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/store-phone-removals.test.ts tests/window-removals.test.ts tests/clean-up-merged.test.tsx tests/done-background.test.tsx tests/done-review.test.tsx tests/terminal-sessions.test.ts tests/phone-clean-up.test.tsx tests/mock-terminals.test.ts tests/sleeping-chip-window.test.tsx tests/sleeping-row-marks.test.tsx`: 939 pass, 1 skip, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues. `bunx --no-install fallow audit --base origin/main`: no introduced issues in 16 changed files, 14 inherited findings left as they were.
- After review, with a test per engine that the start gate is passed on: `bun run test tests/review-send.test.ts tests/engine-core.test.ts`: 36 pass, 0 fail. With the gate left out of `src/bun/engine-core.ts` and the mock, both new tests fail. `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- Not tried: a real phone, the built desktop app, Windows, macOS, the full suite.
