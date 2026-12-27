# Tell the orchestrator when a worker's pull request is ready (issue 1376)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0:

- `bun run test <files>`, the files listed below: 1556 pass, 0 fail. After type fixes in three of the test
  files (`crew-plan`, `crew-race`, `orchestration-wiring`), those three again:
  53 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:audit` and `bun run check:fallow:quick`: no issues.
- Timber's side, in Coding-M8s/timber: the crew command tests and
  `bun run typecheck` pass there.

Test files:

```
tests/check-return-runner.test.ts
tests/check-return.test.ts
tests/crew-added.test.tsx
tests/crew-answers.test.tsx
tests/crew-plan-runner.test.ts
tests/crew-plan.test.tsx
tests/crew-race.test.ts
tests/crews.test.tsx
tests/crew.test.ts
tests/dispatched-workers.test.ts
tests/engine-contract/bun.test.ts
tests/engine-contract/desktop.test.ts
tests/engine-contract/mock.test.ts
tests/engine-drift.test.ts
tests/follow-up-queue.test.ts
tests/follow-up-runner.test.ts
tests/follow-up-terminals.test.ts
tests/orchestration-board-browser.test.ts
tests/orchestration-board.test.tsx
tests/orchestration-crew-browser.test.ts
tests/orchestration-limit-browser.test.ts
tests/orchestration-plan-browser.test.ts
tests/orchestration-question-browser.test.ts
tests/orchestration-reads.test.ts
tests/orchestration-review-browser.test.ts
tests/orchestration-scorecard-browser.test.ts
tests/orchestration-wiring.test.ts
tests/orchestrator-switch.test.tsx
tests/orchestrator.test.tsx
tests/phone-crew-questions.test.tsx
tests/phone-crew.test.tsx
tests/phone-orchestration-browser.test.ts
tests/phone-orchestration-plan-browser.test.ts
tests/phone-orchestration-question-browser.test.ts
tests/phone-orchestration.test.tsx
tests/phone-workspace-reads.test.ts
tests/review-loop-card.test.tsx
tests/review-loop-runner.test.ts
tests/settings-about-browser.test.ts
tests/settings-buttons-browser.test.ts
tests/settings-buttons-dark-browser.test.ts
tests/settings-buttons-dark-wide-browser.test.ts
tests/settings-buttons-light-browser.test.ts
tests/settings-buttons-light-wide-browser.test.ts
tests/settings-chops-browser.test.ts
tests/settings-editor-browser.test.ts
tests/settings-editor-links-browser.test.ts
tests/settings-executable-browser.test.ts
tests/settings-fetch-browser.test.ts
tests/settings-layout-browser.test.ts
tests/settings-nav.test.ts
tests/settings-notifications-browser.test.ts
tests/settings-on-saved.test.ts
tests/settings-parse.test.ts
tests/settings-phone-browser.test.ts
tests/settings-pull-browser.test.ts
tests/settings-rendering-browser.test.ts
tests/settings-search-browser.test.ts
tests/settings-search-format.test.ts
tests/settings-search-target.test.ts
tests/settings-set-up-timber-browser.test.ts
tests/settings-shortcuts-browser.test.ts
tests/settings-terminal-browser.test.ts
tests/settings.test.ts
tests/settings-timber-browser.test.ts
tests/settings-unlock-keys-browser.test.ts
tests/terminals.test.ts
tests/worker-limit-runner.test.ts
tests/worker-limit.test.ts
```

Not tried: a real orchestrator session with a Timber that sends
`"reads": "pull-states"`, a real pull request and its checks, Windows, macOS,
and the full suite.
