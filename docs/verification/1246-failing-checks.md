# Failing checks sent back to the worker (issue 1246)

Linux x86_64, Bun 1.4.5.

## Commands

Run after the last edit, before the rebase onto `main`.

- `bun run typecheck`: clean.
- `bun run test` on 324 test files, browser tests left out, that import a changed
  module (the mock engine among them), with `tests/engine-contract/*.test.ts` and
  `tests/engine-drift.test.ts`: 7153 pass, 4 skip, 0 fail.
- `bun run test tests/orchestration-board-browser.test.ts tests/orchestration-crew-browser.test.ts tests/orchestration-plan-browser.test.ts tests/orchestration-question-browser.test.ts tests/phone-protocol.test.ts tests/phone-field-size-browser.test.ts`:
  56 pass, 0 fail.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn. No
  dead code, no duplication introduced. Two introduced CRAP warnings from
  estimated coverage (`withSaved`, `countAdded`).

## After the rebase onto `main` (0e0e12c6)

- `bun run typecheck`: clean.
- `bun run test tests/check-return.test.ts tests/check-return-runner.test.ts tests/follow-up-runner.test.ts tests/engine-drift.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts tests/phone-report-queue.test.ts tests/phone-settings-gear.test.ts tests/phone-protocol.test.ts`:
  408 pass, 1 skip, 0 fail.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run check:fallow:quick`: no issues.

## After the rebase onto `main` (916b3d0d, issue 1247)

Conflicts in 11 files, both sides kept. The automatic send now goes to the agent
that took a worker over at a limit, and the fallow findings of the merged code
were fixed (`useCardPress`, shared with the plan limit part).

- `bun run typecheck`: clean.
- `bun run test` on 327 test files that import a changed module, with the engine
  contract suites and `tests/engine-drift.test.ts`: 7224 pass, 4 skip, 0 fail.
- `bun run test` on the 12 orchestration, dispatch, and phone browser test files:
  96 pass, 0 fail.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- `bun run check:fallow:quick`: no issues.

## After the review of the merged code (plan limits and switches)

- `bun run typecheck`: clean.
- `bun run test` on 327 test files that import a changed module, with the engine
  contract suites and `tests/engine-drift.test.ts`: 7227 pass, 4 skip, 0 fail.
- After `standing` in the follow-up runner was split:
  `bun run test tests/check-return-runner.test.ts tests/follow-up-runner.test.ts tests/worker-limit-runner.test.ts tests/crew-plan-runner.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/desktop.test.ts`:
  362 pass, 1 skip, 0 fail; the 12 orchestration, dispatch, and phone browser
  files: 96 pass, 0 fail.
- After the last edit, to the stuck notice:
  `bun run test tests/check-return.test.ts tests/check-return-runner.test.ts tests/follow-up-runner.test.ts tests/worker-limit-runner.test.ts tests/dispatched-workers.test.ts`:
  121 pass, 0 fail. `bun run typecheck` clean, `bun run check:fallow:quick` no
  issues, `bunx --no-install fallow audit --base origin/main` exit 0.

## Not tried

- A desktop build, and a real agent with a real failing check.
- The log part against a released Timber: `timber __app-pr log` is in Timber's
  `main` (Coding-M8s/timber#357) and in no release yet. Timber 0.5.7 answers
  "unknown option '--url'", and the message then goes with the name and link.
- macOS and Windows.
