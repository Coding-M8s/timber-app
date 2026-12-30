# A worktree keeps its branch's name while it is rebased (issue 1544)

Run on Linux with Bun 1.4.5 and Git 2.43.0, on temporary repositories.

## Commands and results

- `bun run test tests/rebasing-read.test.ts`: 9 pass. Real linked worktrees
  stopped mid-rebase with the merge backend and the apply backend, with every
  conflict marked resolved, and paused at an `edit` step; a detached HEAD being
  rebased with each backend; a finished and an aborted rebase listed again
  with the installed Timber; files and refs the same before and after.
- `bun run test tests/rebasing-read.test.ts tests/format.test.ts tests/worktree-row.test.tsx tests/app-shell.test.tsx tests/backups-store.test.tsx tests/issues.test.ts tests/bitbucket-login.test.tsx tests/base-format.test.ts tests/issue-link.test.tsx tests/mock.test.ts tests/app.test.tsx tests/pull-request-tab.test.tsx`:
  310 pass.
- `bun run test tests/landing-run.test.ts tests/landing-order.test.ts tests/phone-rows.test.tsx tests/sidebar-filters.test.ts tests/repository-reader.test.ts tests/conflicts-read.test.ts tests/branch-status.test.ts tests/format.test.ts tests/format-split.test.ts tests/mock-listed-worktree.test.ts`:
  246 pass.
- `bun run test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-drift.test.ts`:
  334 pass.
- The browser tests that draw the sample data, and the three kept-screen tests
  (`tests/screens-desktop-browser.test.ts`, `tests/screens-settings-browser.test.ts`,
  `tests/screens-phone-browser.test.ts`) with the pinned Chrome: 100 pass, no
  kept screen changed.
- `bun run test:change --quick`: 5168 pass, 1 fail, 280 files left out. The
  failure is "plain git merge refuses a conflict" in
  `tests/replay-landing-score.test.ts`, which fails the same way on
  `origin/main` here.
- `bun run typecheck`, `bun run typecheck:desktop`, `bun run check:fallow:quick`,
  and `bunx --no-install fallow audit --base origin/main`: pass, with no
  finding introduced.

The desktop app and a phone were not run by hand.
