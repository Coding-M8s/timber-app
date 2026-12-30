# Repository upkeep out of index.ts (issue 1578)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, and the installed Timber 0.5.10.

Before the rebase onto `95866196` (issue 1573):

- `bun run test tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/phone.test.ts tests/repository-upkeep.test.ts`: 325 pass, 1 skip, 0 fail.
- `bun run test tests/phone-live-browser.test.ts tests/phone-live-changes-browser.test.ts tests/phone-new-worktree-browser.test.ts tests/phone-new-worktree-sources-browser.test.ts`: 11 pass, 0 fail.
- `bun run test tests/repository-upkeep.test.ts tests/shutdown.test.ts`: 25 pass, 0 fail.

After the rebase, with the review's fixes (a test's timing and comments):

- `bun run test tests/repository-upkeep.test.ts`: 17 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 18 changed files.
- `bun run test:desktop`, which builds the development app and starts it under
  xvfb: the restart file 2 pass and the panes file 3 pass, 0 fail.
- The pre-push hook's related tests, 5 files: 333 pass, 1 skip, 0 fail.

Not tried: Windows, macOS, a real phone, and the full suite. The phone browser
tests were not run again after the rebase.
