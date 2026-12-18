# Opening the Review tab fetches the review by itself (issue 896)

Run on Linux x86_64 with Bun 1.4.5, against the mock engine and the test
browser.

## Commands

- `bun run test tests/review-tabs.test.ts`: before the change, the 5 new
  tests failed (`tabs.opened is not a function`); after it, 20 pass, 0 fail.
- `bun run test tests/review-open-store.test.tsx`: with the store's call to
  `fetchOpenedReview` taken out, 7 fail; with it, 7 pass, 0 fail.
- `bun run test tests/review-tabs.test.ts tests/review-open-store.test.tsx tests/review-mark-store.test.tsx tests/review-link-store.test.tsx tests/store.test.ts tests/review-tab-view.test.tsx tests/on-screen.test.ts`:
  194 pass, 0 fail.
- `bun run test tests/review-saves-browser.test.ts tests/review-tab-browser.test.ts tests/review-chip-click-browser.test.ts tests/review-panel-browser.test.ts tests/review-link-browser.test.ts`:
  35 pass, 0 fail (the new browser test included; 0 skipped).
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 8 changed files.

## What the tests check

- `tests/review-tabs.test.ts`: `opened` syncs quietly with background
  fetching off, a failure goes on the sync bar with no toast and the local
  copy stays; a running sync is used; no sync within 30 seconds of one that
  succeeded, one at 30 seconds; after a failed sync it fetches at once; Fetch
  is not held back; an older round being read is kept.
- `tests/review-open-store.test.tsx`: opening by a click on the tab (with
  background fetching on and off, every time it opens), by the new-round
  chip, and by selecting another worktree while the Review tab shows each
  run one sync and bring another person's decision or round; quick tab moves
  start no second sync; Fetch syncs within the 30 seconds; offline keeps the
  local copy, says why on the sync bar, and shows no toast.
- `tests/review-saves-browser.test.ts`: the sync bar shows the fetch the
  opening starts, and when it ends, the scroll position and text being typed
  (with its focus) are kept.

## Not tried

- The desktop build, Windows, macOS, a real Timber and review remote, and the
  full suite.

## After review fixes

Fixed three review findings in `src/mainview/store/review-tabs.ts` (and
shared `sameTab` between `syncOnce` and `tabFor`), added regression tests in
`tests/review-tabs.test.ts` and `tests/review-open-store.test.tsx`, and
added unit tests for `reviewShown` in `tests/on-screen.test.ts`:

- A `look` following `opened` (as `Workspace`'s `ReviewLook` runs after
  `select` or `showReview` on an already-read worktree) waited for the
  opening sync instead of taking a newer ticket and dropping its answer.
- Switching branch, path, or repository (or detaching HEAD) clears the
  30-second freshness window and ignores a stale sync answer from the
  previous tab.
- A dropped sync (`!latest`) does not start the 30-second freshness window.

Commands run on Linux x86_64 with Bun 1.4.5:

- Before the fix: `bun run test tests/review-tabs.test.ts tests/review-open-store.test.tsx tests/on-screen.test.ts`: 66 pass, 3 fail; and with `holdReviewWrites()` in the two store race tests, `bun run test tests/review-open-store.test.tsx`: 5 pass, 2 fail.
- After the fix: `bun run test tests/review-tabs.test.ts tests/review-open-store.test.tsx tests/on-screen.test.ts tests/review-mark-store.test.tsx tests/review-link-store.test.tsx tests/store.test.ts tests/review-tab-view.test.tsx`: 198 pass, 0 fail.
- `bun run test tests/review-saves-browser.test.ts tests/review-tab-browser.test.ts tests/review-chip-click-browser.test.ts tests/review-panel-browser.test.ts tests/review-link-browser.test.ts`: 35 pass, 0 fail (run before the `sameTab` extraction, which was verified with the unit/store tests and audit below).
- After extracting `sameTab`, `bun run test tests/review-tabs.test.ts tests/review-open-store.test.tsx tests/on-screen.test.ts`: 69 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced issues in 10 changed files.
