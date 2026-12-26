# Start a blocked issue from its blocker's branch (issue 1241)

Run on Linux x64. No desktop build was run, and no real `timber new`, `gh`, or
agent: the dispatch is checked over the runner's parts and the mock engine, and
the `gh-merge-base` write against a real Git repository.

Provider terms (issue 1227): the records in `src/shared/agent-registry.ts` are
dated 2026-12-26, the day of this change. Nothing new is sent to an agent.

```
bun run typecheck
bun run test tests/stacked-start.test.ts tests/stacked-start-window.test.tsx tests/dispatch-stacked.test.ts tests/merge-base.test.ts tests/dispatch-runner.test.ts tests/dispatch-queue.test.ts tests/dispatch-dialog.test.tsx tests/dispatched-workers.test.ts tests/dispatch-offer.test.ts tests/dispatch-plan-hold.test.ts tests/dispatch-plan-wiring.test.ts tests/phone-dispatch.test.tsx tests/phone-dispatch-rules.test.ts tests/orchestration-board.test.tsx tests/file-overlaps.test.tsx tests/card-question.test.tsx tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/engine-drift.test.ts tests/dispatch-dialog-browser.test.ts tests/rebase-dialog.test.tsx tests/set-base.test.tsx
bun run check:fallow:quick
bunx --no-install fallow audit --base origin/main
```

Observed:

- `typecheck`: no errors.
- The 22 test files: 647 pass, 1 skip, 0 fail.
- `check:fallow:quick`: no issues found.
- `fallow audit`: exit 0, with warnings: one function of the Dispatch dialog's
  rows a little more complex, the 12px font size in `StackedStart.css` (as the
  other card add-ons have), and clone groups that were in `mock.ts` already.
