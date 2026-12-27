# Scorecard for each model (issue 1248)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.7, and Google
Chrome 151:

- `bun run test` with these files and `tests/settings*.test.ts`:
  scorecard-view, scorecard-runner, pull-request-history, dispatched-workers,
  dispatch-runner, dispatch-race, dispatch-stacked, dispatch-queue,
  engine-contract/bun, engine-contract/mock, engine-contract/desktop,
  engine-drift, engine-core, store, orchestration-board, phone-orchestration,
  mock-dispatch, review-loop-runner, crew-plan-runner, worker-limit-runner,
  follow-up-runner, orchestration-scorecard-browser,
  orchestration-board-browser, orchestration-review-browser,
  orchestration-plan-browser, dispatch-dialog-browser, webkit-tests,
  desktop-stylesheets, and theme: 1100 pass, 1 skip, 0 fail, 57 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes with warnings.

After the implementation review's fixes:

- `bun run test` with scorecard-runner, scorecard-view, dispatched-workers,
  pull-request-history, dispatch-runner, engine-contract/bun,
  engine-contract/mock, engine-contract/desktop, engine-drift, the
  phone-protocol and phone-handlers files, phone-orchestration, mock-dispatch,
  store, and orchestration-scorecard-browser: 578 pass, 0 fail.

After the second review pass: `bun run test` with scorecard-runner,
scorecard-view, dispatched-workers, engine-contract/bun, engine-contract/mock,
and orchestration-scorecard-browser: 271 pass, 0 fail; typecheck, fallow quick,
and the fallow audit pass.

After rebasing onto main with issue 1324: the same targeted files plus
engine-core, the phone-orchestration, phone-protocol, phone-handlers, and
phone-dispatch files, orchestration-board, orchestration-board-browser, store,
and mock-dispatch: 733 pass, 1 skip, 0 fail, 24 files; typecheck, fallow quick,
and the fallow audit pass.

`bun run check:audit` then found one test the targeted runs missed,
quick-fix, which now expects `since`, and an untested mock function, now
tested in scorecard-view. Run again it passes: 9252 pass, 0 fail, 466 related
files.

Real history, with Timber built from its `v0.5.8` tag (not yet released):

- GitHub: `timber __app-pr history --branch <branch> --json` for the merged
  pull requests 1328 and 1326 of this repository exited 0 with their dates and
  first checks (passing, failing). The dates of 1328 match `gh pr view`. The
  record of 1326 reads with `readPullRequestHistoryRecord`.
- Bitbucket: on a public repository it exited 1 with `sign-in-needed`, as no
  Bitbucket login was used. The app's parser reads that record as the reason.

Not tried:

- A successful Bitbucket read through Timber; Bitbucket is covered by tests
  over the record in Timber's `docs/ide-contract.md`.
- The built desktop app, the scorecard in WebKitGTK, Windows, macOS, and the
  full suite.
