# Switch a worker to another provider at a limit (issue 1247)

## What the real agents do at a limit

Seen on Linux x64 with Claude Code 2.1.358 against a local stub that answered
429, with API key sign-in, with and without rate limit headers: the status
reports were `idle`, `working`, then
`error` with the message "API Error: Request rejected (429)". So a worker at
its limit is read as stopped with an error.

Not seen:

- The limit screen of a subscription sign-in. A switch is offered for an idle
  or done agent with no report too, in case it reports that instead, and the
  app switches by itself only on `error`.
- Codex and the other agents at a limit.
- With an API key, Claude Code's plan limits cannot be read, so the case
  observed above gets no offer. Agents whose limits are not read get none.

## Provider terms

Read again on 2026-12-26: Claude Code's legal and compliance page, OpenAI's
terms of use, and the Antigravity terms. Nothing differs from the rules
recorded for issue 1227, and none of them speaks of moving work to another
provider at a limit.

## Checks

Run on Linux x64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test tests/worker-limit-runner.test.ts tests/worker-limit.test.ts tests/worker-limit-card.test.tsx tests/handover-changes-git.test.ts tests/crews.test.tsx tests/crew-plan-runner.test.ts tests/crew-plan.test.tsx tests/follow-up-runner.test.ts tests/dispatch-runner.test.ts tests/dispatch-stacked.test.ts tests/dispatch-plan-hold.test.ts tests/engine-core.test.ts tests/engine-drift.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/desktop.test.ts tests/store.test.ts tests/settings-parse.test.ts tests/mock-dispatch.test.ts tests/pull-requests-parse.test.ts tests/orchestration-board.test.tsx tests/dispatched-workers.test.ts tests/dispatch-queue.test.ts tests/webkit-tests.test.ts tests/orchestration-limit-browser.test.ts tests/orchestration-board-browser.test.ts tests/orchestration-plan-browser.test.ts tests/orchestration-crew-browser.test.ts tests/orchestration-question-browser.test.ts tests/phone-orchestration-plan-browser.test.ts tests/phone-orchestration-browser.test.ts tests/phone-field-size-browser.test.ts tests/phone-protocol.test.ts tests/settings-search-browser.test.ts tests/screens-settings-browser.test.ts tests/settings-buttons-browser.test.ts`: 931 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, verdict warn: no
  new dead code or duplication; new complexity findings are scored without
  coverage. No suppressions.
- The card was looked at in a screenshot of the mock engine in Chrome.
- Not tried: a real switch between two real agents in the built app, Windows,
  macOS, a real phone, the full suite.

After the last review fix:

- `bun run test tests/worker-limit-runner.test.ts`: 34 pass, 0 fail.
- `bun run typecheck`: no errors.
