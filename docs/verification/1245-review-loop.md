# A review loop with a round limit (issue 1245)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0.

- `bun run test tests/review-loop-runner.test.ts tests/review-loop-card.test.tsx
  tests/orchestration-review-browser.test.ts tests/worker-limit-runner.test.ts
  tests/crew-plan-runner.test.ts tests/follow-up-runner.test.ts
  tests/dispatch-runner.test.ts tests/dispatched-workers.test.ts
  tests/engine-core.test.ts tests/engine-drift.test.ts tests/crews.test.tsx
  tests/preferences.test.ts tests/webkit-tests.test.ts
  tests/desktop-stylesheets.test.ts tests/settings-search-format.test.ts
  tests/settings-buttons*browser.test.ts tests/screens-settings-browser.test.ts
  tests/phone-orchestration-plan-browser.test.ts
  tests/orchestration-plan-browser.test.ts
  tests/phone-field-size-browser.test.ts`: 504 pass, 0 fail.
- `bun run test tests/engine-contract/*.test.ts tests/phone-protocol.test.ts
  tests/store.test.ts tests/shell.test.ts tests/orchestration-board.test.tsx
  tests/editor.test.ts tests/open-in-editor.test.tsx`: 470 pass, 1 skip,
  0 fail.
- `bun run typecheck`: no errors.
- `bun run check:audit` (the related test files, with coverage): 10363 pass,
  24 skip, 0 fail; exit 0, with duplication warnings.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, warn. The
  warnings are clone groups and findings inherited from `main`. No
  suppression was added.

The browser test drives the loop over the mock engine: the plan card says who
reviews, the reviewer starts once the pull request is there, and Take over
closes it.

Not tried: a real reviewer agent writing and publishing a Timber review on a
real pull request, a built desktop app, WebKit, a real phone, Windows, macOS,
and the full suite.

After a rebase onto `main`, which had gained failing checks sent back to the
worker (issue 1246): the follow-ups' conflicts were resolved so that a failing
check's message also waits while a review runs.

- `bun run typecheck`: no errors.
- `bun run test tests/review-loop-runner.test.ts
  tests/check-return-runner.test.ts tests/follow-up-runner.test.ts
  tests/worker-limit-runner.test.ts tests/dispatched-workers.test.ts`: 130
  pass, 0 fail.
- `bunx --no-install fallow audit --base origin/main`: exit 0, warn.
  `bun run check:fallow:quick`: no issues.

CI's `typecheck-desktop` found that the type of `createDispatches` did not take
the `reviews` it was passed, which `bun run typecheck` does not cover. After the
fix, `bun run typecheck:desktop` and `bun run typecheck`: no errors.

After a second rebase, onto racing (issue 1244): a race's attempts are not
reviewed until the person picks one, and reviewers count beside a race's
places.

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:audit`: 10504 pass, 24 skip, 0 fail; exit 0.
- `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, warn.

After a third rebase, onto the orchestrator switch (issue 1249): the new
orchestrator's handover also says that the app reviews the pull requests.

- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:audit`: 10543 pass, 24 skip, 0 fail; exit 0. One earlier run
  failed once in `tests/editor-launch.test.ts`, which this change does not
  touch; that file alone then passed (25 pass), as did the whole run.
- `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, warn.
