# Dispatch several issues at once (issue 1091)

Run on Linux x64 (kernel 7.2) with Bun 1.4.5, Git 2.43, Timber 0.5.4, and
Google Chrome 151:

- `bun run test` with these files: 687 pass, 1 skip, 0 fail.
  tests/dispatch-runner.test.ts, tests/dispatched-workers.test.ts,
  tests/dispatch-dialog.test.tsx, tests/dispatch-dialog-browser.test.ts,
  tests/orchestration-board.test.tsx,
  tests/orchestration-board-browser.test.ts,
  tests/engine-contract/bun.test.ts, tests/engine-contract/mock.test.ts,
  tests/engine-contract/desktop.test.ts, tests/engine-drift.test.ts,
  tests/start-work.test.tsx, tests/start-work-browser.test.ts,
  tests/setup-wait.test.ts, tests/new-worktree-agent.test.tsx,
  tests/store.test.ts, tests/phone-action-plan.test.ts,
  tests/sidebar-tags.test.ts, tests/settings.test.ts,
  tests/desktop-stylesheets.test.ts, tests/run-setup-dialog.test.tsx,
  tests/dialogs-parts.test.tsx, tests/engine-events.test.ts,
  tests/issue-board.test.tsx, tests/issue-board-views.test.tsx,
  tests/phone-issue-board.test.ts, tests/webkit-tests.test.ts.
- `bun run test:webkit tests/dispatch-dialog-browser.test.ts`: 3 pass, 0 fail,
  on WebKitGTK.
- `bun run test tests/engine-core.test.ts tests/engine-drift.test.ts`: 79 pass,
  0 fail.
- `bun run test tests/terminal-wrapped-path-browser.test.ts`, ten times: 2 pass,
  0 fail each time. Before its repair here it failed in two of three runs, on
  main too, because it typed before the terminal had its last width.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: exit code 0, with
  warnings.

Seen in Chrome over the mock engine, in screenshots: the dialog with seven
Jira issues, three ticked, one with the review workflow, and the blocked,
assigned, and already started ones off with their reasons; then the board
with three new tiles, and a refused issue named above the groups.

With Timber 0.5.4 and a temporary repository, reached by its own path and
through a symbolic link: the worktree path in `timber new --result-file` is the
one `git worktree list --porcelain` gives, which is what keeps a dispatched
worker with its worktree.

Not tried:

- A dispatch with a real tracker. It would make and assign real issues'
  worktrees, so the success path is checked only over recorded parts
  (tests/dispatch-runner.test.ts) and the mock engine. The steps of the issue's
  "How to test" are left for a person.
- The desktop app itself, macOS, Windows, and the full test suite, which CI
  runs.
