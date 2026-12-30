# Finish merged branches (issue 1552)

Run on Linux x64 (Fedora 44) with Bun 1.4.5 and Timber 0.5.10, on the branch
at main `77d6b8a1`, which holds pull request 1548, and later rebased (see the end).

## Commands

- `bun run typecheck`: no errors.
- `bun run test tests/landing-finish-rules.test.ts tests/landing-finish.test.ts tests/landing-finish-format.test.ts tests/landing-finish-dialog.test.tsx tests/landing-finish-store.test.ts tests/landing-run.test.ts tests/mock-landing.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-drift.test.ts tests/landing-state.test.ts tests/clean-up-merged.test.tsx tests/clean-up-merged-group.test.tsx tests/picked-worktrees.test.tsx tests/clean-up-reviews.test.tsx tests/landing-screen.test.tsx tests/landing-screen-format.test.ts tests/dialog-frames.test.ts tests/store.test.ts`:
  655 pass, 1 skip, 0 fail, 19 files, 100 seconds. That was before three later
  edits, each run again with its own files:
  - `bun run test tests/landing-finish-store.test.ts`, with the case of the
    landing's own worktree: 4 pass.
  - `bun run test tests/landing-finish-rules.test.ts tests/landing-finish.test.ts tests/mock-landing.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts`,
    after `landedBranch` was split: 260 pass, 1 skip, 0 fail.
  - `bun run test tests/landing-finish.test.ts`, with the case on Timber's
    Done: 6 pass.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. Two functions
  that were over the threshold before got one branch each (`otherDialog` in
  Dialogs.tsx, `headerWords` in Landing.tsx), and one clone of 6 lines is
  between LandingFinishDialog.tsx and PickedWorktreesDialog.tsx. All three
  are warnings.
- A search for U+2014 in `src`, `tests`, `scripts`, and the changed documents
  found none.
- `bun run test:change --list` named nearly every test file, most for
  `src/shared/preferences.ts`, which this change does not touch. They are left
  to CI.

## What the tests show, on real temporary repositories

`tests/landing-finish.test.ts` makes a repository with a bare remote, gives
each branch a worktree, and lands them with the installed Timber. The host is
a stand-in: the list of pull requests and the answer of `gh` are given by the
test, and no host is asked.

- The plan is refused before approval, while the pull request is open, and
  when the list cannot be read, and the repository is the same afterwards.
- Once the list says merged, each landed branch has its worktree, the commit
  the landing took, and its own pull request; a set-aside branch has its
  reason; the landing's own branch is last.
- A branch with a new commit, one with an untracked file, and one whose pull
  request has another head are left alone. Asked to close them with the right
  command, the runner closes none, and the stand-in was never called.
- Of three closes the middle one fails: the two others are closed, the failed
  one has its reason, and the landing's steps hold each command before its
  result. A command other than the one shown is not run.
- Timber's own Done, asked as the dialog asks it: a landed worktree whose
  branch was never published is previewed, is no loss by the rule of
  finishing, and is removed with its branch. A second one gets a file after
  its preview: Timber refuses the removal, the file and the branch stay, and a
  new preview is left alone by the rule.

The contract suite (`tests/engine-contract/suites/landings.ts`) runs the two
requests against the mock engine and the main process's engine: refused and
read-only before the merge, then the same rows on both once the pull request
is opened and merged without a host, and a close whose command is not the one
shown is not run. The scene's branches have no worktree and no pull request,
so a real close is only in the test above and in `tests/mock-landing.test.ts`.

By hand, in a scratch folder with a home of its own:
`timber __ide-done preview --keep-review -- <worktree>` for a worktree with
one unpublished commit answered a preview with no modified or untracked file.

## Not tried

- `gh pr close` itself. No pull request was closed anywhere: a real one would
  need a repository on GitHub. `tests/landing-close.test.ts` runs
  `closeWithGh` with a stand-in `gh`, and the command shown is tested.
- The dialog in a window or a browser: its layout, focus, and keys were not
  looked at. The view, the rules, the store's part, and the offer on the
  screen have tests; the dialog's own state (asking, the session, the press)
  has none.
- A pull request on Bitbucket, other than the row's note in a unit test.
- A desktop build, the full suite, macOS, and Windows.
- In Cards, the pull request card still says "#7 is open" after the merge.
  Another change works on the cards, so it was left.

## After the rebase onto main `6cde2263`

One conflict, in the list of requests in `src/bun/engine-core.ts`: main added
`reviewSeen` and this change its two, and all three were kept.

- `bun run typecheck`: no errors.
- `bun run test tests/landing-finish-rules.test.ts tests/landing-finish.test.ts tests/landing-finish-format.test.ts tests/landing-finish-dialog.test.tsx tests/landing-finish-store.test.ts tests/mock-landing.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/engine-drift.test.ts tests/clean-up-merged.test.tsx tests/picked-worktrees.test.tsx tests/landing-screen.test.tsx tests/dialog-frames.test.ts tests/store.test.ts`:
  580 pass, 1 skip, 0 fail, 14 files.
- `bun run check:fallow:quick`: no issues.

## After the merge with main `366ea80c`

Main had moved both landing runners into `src/shared/landing-runner.ts` (pull
request for issue 1573). Its structure was kept: the two finish requests are
now written once in that runner, which asks each engine for three more steps
(the pull requests, what became of the branches, and closing one). The
sections above that name the two runners are from before this.

- `bun run typecheck`: no errors.
- `bun run test tests/landing-*.test.ts* tests/mock-landing.test.ts tests/engine-drift.test.ts tests/engine-contract/mock.test.ts tests/engine-contract/bun.test.ts tests/clean-up-merged.test.tsx tests/clean-up-merged-group.test.tsx tests/picked-worktrees.test.tsx tests/clean-up-reviews.test.tsx tests/dialog-frames.test.ts tests/store.test.ts`:
  743 pass, 1 skip, 0 fail, 25 files.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings
  only, among them the two functions named above.

The pre-push audit then reported two functions with no coverage,
`closeWithGh` and `LandingFinishDialog`, so each got a test:
`bun run test tests/landing-close.test.ts tests/landing-screen.test.tsx`:
21 pass, 0 fail.

CI on Windows then failed on the two cases whose stand-in `gh` is a shell script,
so `tests/landing-close.test.ts` is skipped there (#1627).

## After the second merge with main `c6d95d36`

Main had renamed the screen to Mass-merge and redrawn its cards. Conflicts in
`GLOSSARY.md`, `docs/design.md`, `Landing.tsx`, and
`tests/landing-screen.test.tsx`; both sides were kept.

- `bun run typecheck`: no errors.
- The same file list as after the first merge, now with
  `tests/landing-close.test.ts` and main's new `tests/landing-*` files:
  775 pass, 1 skip, 0 fail, 28 files.
- `bun run check:fallow:quick`: no issues.
