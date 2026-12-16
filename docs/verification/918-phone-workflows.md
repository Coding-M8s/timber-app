# Phone: see workflows, and start one on a worktree (issue 918)

Run on Linux x64 with Bun 1.4.5, Git 2.56.1, Timber 0.5.2, and Google Chrome
157, on the branch stacked on pull request 987 (issue 916), both rebased onto
3159072f:

- `bun run test tests/phone-workflows.test.tsx tests/phone-action-params.test.ts tests/phone-handlers.test.ts tests/open-request.test.ts tests/phone-chops-view.test.ts --parallel=1`:
  94 pass, 0 fail.
- `bun run test tests/phone-workflows-browser.test.ts tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-socket-engine.test.ts tests/webkit-tests.test.ts --parallel=1`:
  203 pass, 0 fail.
- `bun run test tests/phone-new-worktree-browser.test.ts tests/phone-commit-screens.test.tsx tests/phone-setup-waits.test.ts tests/store.test.ts --parallel=1`:
  110 pass, 0 fail.
- After splitting two functions that Fallow found too complex,
  `bun run test tests/phone-workflows-browser.test.ts tests/phone-commit-screens.test.tsx tests/open-request.test.ts --parallel=1`:
  51 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, after that split.
  Before it, exit 1.

Looked at in screenshots of the demo: the Workflows list and the start sheet,
upright, and the sheet sideways.

Not tried: a real phone, the desktop app itself, Windows, macOS, the other phone
browser tests, and the full suite, which CI runs.

## After the review

A test opens a real session with a `shown` that no longer matches, and the two
edited test files not run before were run:

- `bun run test tests/terminals.test.ts tests/agents.test.tsx tests/phone-chops-browser.test.ts --parallel=1`:
  219 pass, 0 fail.
- `bun run typecheck`: no errors.

## After the rebase onto c3bb7bce

The branch, still stacked on pull request 987, was rebased onto main at
c3bb7bce. It met the start sheet (issue 950), merge conflicts on the phone
(issue 817), and the event map (issue 1033), where `chopsChanged` now has the
audience `both`. CI had failed `tests/phone-sideways-browser.test.ts` because
the More button ran under the notch; the row now keeps clear of it.

- `bun run test tests/phone-action-params.test.ts tests/phone-action-plan.test.ts tests/phone-workflows.test.tsx tests/phone-socket-engine.test.ts tests/phone-sideways-browser.test.ts --parallel=1`:
  152 pass, 0 fail.
- `bun run test tests/phone-bridge.test.ts tests/phone-protocol.test.ts tests/phone-handlers.test.ts tests/engine-contract/bun.test.ts tests/phone-workflows-browser.test.ts --parallel=1`:
  199 pass, 0 fail.
- `bun run typecheck` and `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 1 for `ActionSheet`
  and `WorktreeScreen`, then exit 0 after splitting them.
- After that split,
  `bun run test tests/phone-action-screens.test.tsx tests/phone-commit-screens.test.tsx tests/phone-workflows.test.tsx tests/phone-workflows-browser.test.ts --parallel=1`:
  55 pass, 0 fail.

Left to CI: the other phone browser tests, among them chops and conflicts.

A second review found three gaps, now fixed: a second waiting start on one
worktree ended the first one's wait, the start sheet did not say that a waiting
agent starts only while the page stays open, and New worktree went on without a
workflow that was gone or could not be read.

- `bun run test tests/phone-setup-waits.test.ts tests/phone-workflows.test.tsx tests/open-request.test.ts tests/terminals.test.ts tests/phone-new-worktree-browser.test.ts --parallel=1`:
  243 pass, 1 fail: "one whose subfolder is gone comes back in the worktree,
  and says so (issue 953)" in `tests/terminals.test.ts`. It fails alone too.
  The shell here (bash 5.3) turns bracketed paste off before it prints, so the
  path does not follow a new line as the test expects. This branch changes
  neither that test nor `src/bun/terminals.ts`.
- `bun run typecheck`, `bun run typecheck:desktop`, and
  `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0.

CI at 83c4e621 passed every test and desktop job. Its `fallow` job failed on
four functions with a CRAP score of 30 or more. One was this issue's, `run` in
`src/phone/screens/WorkflowsPanel.tsx`; the other three were issue 916's, in
`ChopsPanel.tsx` and `ChopSheet.tsx`. All four are now split.

- After that split, `bun run test tests/phone-workflows-browser.test.ts --parallel=1`:
  6 pass, 0 fail. `bun run typecheck`: no errors.

Rebased onto 5ea674b7, with a conflict in `tests/terminals.test.ts` only (both
sides' tests are kept), and after the Chops split:

- `bun run typecheck`: no errors.
- `bun run test tests/terminals.test.ts tests/phone-chops-view.test.ts tests/phone-chops-browser.test.ts --parallel=1`:
  202 pass, 1 fail, the issue 953 test above, which passes in CI.
