# Clean up merged deletes the person's own reviews (issue 1183)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and Timber 0.5.5 installed. All
runs are over the mock engine or recorded Timber output, not a real review
remote.

- `bun run test` with `tests/clean-up-reviews.test.tsx`,
  `tests/clean-up-merged.test.tsx`, `tests/clean-up-merged-group.test.tsx`,
  `tests/picked-worktrees.test.tsx`, `tests/done-review.test.tsx`,
  `tests/done-dialog-parts.test.ts`, `tests/done-dialog.test.tsx`,
  `tests/done-background.test.tsx`, `tests/done.test.ts`,
  `tests/timber-done-parse.test.ts`, `tests/reviews-group.test.tsx`,
  `tests/sidebar-picks.test.ts`, `tests/clean-up-merged-browser.test.ts`,
  `tests/clean-up-merged-group-browser.test.ts`, the five
  `tests/settings-buttons*browser.test.ts`, `tests/dialogs-parts.test.tsx`, and
  `tests/dialog-window-browser.test.ts`: 357 pass, 1 fail. The failure was a
  stand-in store in `tests/clean-up-merged-group.test.tsx` without preferences.
  With it given them, that file passes: 18 pass,
  0 fail.
- After the review's fixes, `bun run test` with
  `tests/clean-up-reviews.test.tsx`, `tests/clean-up-merged.test.tsx`,
  `tests/clean-up-merged-group.test.tsx`, `tests/picked-worktrees.test.tsx`,
  `tests/done-review.test.tsx`, `tests/done-background.test.tsx`,
  `tests/timber-done-parse.test.ts`, `tests/done.test.ts`, and
  `tests/clean-up-merged-browser.test.ts`: 179 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, a pass
  with warnings. The one new warning is a five-line clone of the props the
  single and picked dialogs pass their views.

Known limit: when the review remote cannot be listed and the repository holds
no review ref of the branch, Timber's own rule records nothing of the review,
so the toast cannot name it as not deleted.

Not tried: a real review remote, macOS, Windows, the desktop build, and the
full suite, which CI runs.
