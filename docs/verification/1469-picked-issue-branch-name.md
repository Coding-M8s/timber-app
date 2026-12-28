# Picking an issue fills in its branch name (issue 1469)

Run on Linux x64 (7.3.11) with Bun 1.5.0, Git 2.98.0, the installed Timber
0.5.9, and headless Chrome.

## Automated

- `bun run test` with `new-worktree-suggestions`, `new-worktree-dialog`,
  `new-worktree-start-from`, `new-worktree-tracker`, `new-worktree-agent`,
  `new-worktree-workflow`, `open-dialog`, `phone-action-plan`,
  `phone-start-from`, `phone-action-params`, `issue-search-parse`,
  `issue-lists-parse`, `issue-suggestions`, `arena-issue-suggestions`,
  `dispatch-dialog`, `mock-commands`, and `start-work`: 565 pass, 0 fail.
- `bun run test tests/engine-contract tests/engine-drift.test.ts
  tests/phone-handlers.test.ts tests/phone-new-worktree-browser.test.ts
  tests/phone-actions-browser.test.ts tests/start-work-browser.test.ts
  tests/phone-action-screens.test.tsx tests/worktree-commands.test.ts
  tests/mock-issue-lists.test.ts`: 486 pass, 1 skip, 0 fail.
- `bun run test tests/new-worktree-linked-issue-browser.test.ts
  tests/arena-issue-suggestions-browser.test.ts
  tests/arena-issue-suggestions.test.tsx
  tests/new-worktree-suggestions.test.tsx
  tests/phone-new-worktree-sources-browser.test.ts`: 46 pass, 0 fail.
- Browser tests that a changed branch name, issue record, or dialog could
  reach: 21 files of the issues board and the dialogs, 162 pass, 0 fail; 21
  files of the phone and the Orchestration board, 168 pass, 0 fail.
- `bun run test tests/desktop-stylesheets.test.ts
  tests/screens-desktop-browser.test.ts tests/screens-phone-browser.test.ts
  tests/screens-settings-browser.test.ts`: 38 pass, 1 fail. The Rebase screen
  differs by 31 pixels, all in the "✔" beside `main`. It fails the same way on
  `main` (397de27a) on this machine.
- `bun run test:webkit tests/new-worktree-linked-issue-browser.test.ts`: 3
  pass, 0 fail.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit code 0.

A first version named the parsed field `branch`, and `dispatch-dialog` failed:
Dispatch tells a quick fix from an issue by whether it has a `branch`. It is
`generatedBranch` in the app since.

## Against real trackers, by a script

With Timber 0.5.9 (the app's pin is 0.5.7, whose contract has the same
`branch` and `--branch`), in a throwaway clone of this repository, a script read `timber __app-issues`,
took the first issue through the app's own code (`readIssueListRecord`,
`pickOf`, `newWorktreeRequest`), and created it with `createWorktreeCommands`,
the main process's runner. `timber ls --json` then gave each worktree's branch
and link.

| Tracker | Name | Command ended with | Result |
| --- | --- | --- | --- |
| GitHub | as filled in, `GH-1475-a-worktree-made-by-an-agent-no-longer-takes-over-the-view` | `-- github:1475` | exactly that branch, linked to 1475 |
| GitHub | edited, `GH-1475-app-1469-check` | `-- github:1475` | exactly that branch, linked to 1475 |
| Linear | as filled in, `<KEY>-get-familiar-with-linear` | `-- linear:<KEY>` | exactly that branch, linked to the issue |
| Linear | edited, `<KEY>-app-1469-check` | `-- linear:<KEY>` | exactly that branch, linked to the issue |

Timber's rule for the name is the form's: `--branch other` and
`--branch gh-1475-x` were refused with "Branch name must start with GH-1475-.
No worktree was created.", and `GH-1475-` alone was taken. With the link
removed, `timber new ... -- GH-1475-plain` made that branch with no link.

## Not tried

- **Jira against a real issue.** The repository has no Jira site set up
  (`sign-in-needed`). Left for a person before merge.
- Clicking through the packaged desktop app, and a real phone. The dialog and
  the phone page ran in headless Chrome.
- Windows, macOS, and the full suite locally.

## After CI's first run

CI's `build` job failed: the window's main script was 3001.4 kB, over the 3000
kB at which `bun run check:build` warns. `main` had grown to that edge and
raised the limit to 3050 kB in issue 1459. Rebased onto that (13cca8fb),
`bun run check:build` exits with 0, and the script is 3009.0 kB, where `main`
alone gives 3006.8 kB. `bun run typecheck`: no errors.
