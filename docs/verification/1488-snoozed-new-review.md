# A snoozed worktree shows when its branch has a new review (issue 1488)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, Timber 0.5.10, and Chromium 159.0.8154.112 Omarchy:

- `bun run test tests/worktree-row.test.tsx tests/sidebar-filters.test.ts tests/sidebar-filter-menu.test.tsx tests/sleep-window.test.tsx tests/phone-rows.test.tsx tests/review-chip-click-browser.test.ts tests/review-mark-store.test.tsx tests/reviews-seen.test.ts tests/review-rounds.test.ts tests/palette.test.ts tests/row-activity-marks.test.tsx`: 215 pass, 0 fail.
- The same new tests with the change to `src/` taken out: the five for the desktop fail. The phone's passes, as its row already drew the chip.
- `bun run typecheck`: no errors. `bun run check:fallow:quick` and `bunx --no-install fallow audit --base origin/main`: no issues.

By eye, in a screenshot of the window over the mock engine: the chip sits on
the word's line after "snoozed", as on an awake row.

A round pushed by someone else and one published locally need no code here:
`Worktree.newReview` is set by the main process, which does not look at the
snooze. `tests/reviews-seen.test.ts` covers that a seen round stays seen
after a restart.

Not tried: macOS, Windows, WebKit, a desktop build with a real review, the full suite.
