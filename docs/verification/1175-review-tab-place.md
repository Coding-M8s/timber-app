# The Review tab comes back to where the person left off (issue 1175)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, and Chromium 159, against
the mock engine in the test browser.

## Commands

- `bun run test tests/review-place-browser.test.ts` before the change: 1
  pass, 8 fail. The one that passed is the sync above the view, which
  Chromium's own scroll anchoring held. The change turns that anchoring off.
- The same file after the change, three times in a row: 9 pass, 0 fail each.
- The same file with the panel's own re-put taken out for a moment: 6 pass,
  3 fail (the sync, the width and text size, and the long text).
- `bun run test tests/review-tab*.test.ts* tests/review-place.test.ts tests/review-saves-browser.test.ts tests/review-link*.test.ts* tests/review-typed-text.test.ts tests/review-text-size.test.ts tests/wheel-routing-browser.test.ts tests/copy-on-select-browser.test.ts tests/phone-keep*.test.ts tests/phone-places*.test.ts tests/webkit-tests.test.ts tests/desktop-stylesheets.test.ts`:
  199 pass, 0 fail, across 18 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 16 changed files.

After a review found the older round's score section left on the page when
the latest was picked again (a new check failed for it first: two "How the
score was reached"), and parts in a closed section are no longer held:

- `bun run test tests/review-tab*.test.ts* tests/review-place*.test.ts tests/review-saves-browser.test.ts tests/review-link*.test.ts* tests/review-typed-text.test.ts tests/review-text-size.test.ts tests/review-chip-click-browser.test.ts`:
  124 pass, 0 fail, across 12 files.
- `bun run test tests/wheel-routing-browser.test.ts tests/copy-on-select-browser.test.ts tests/focus-return-browser.test.ts tests/lcov-to-istanbul.test.ts tests/on-screen.test.ts tests/review-artifact-format.test.ts tests/review-mark-store.test.tsx tests/review-open-store.test.tsx tests/phone-keep*.test.ts tests/phone-places*.test.ts tests/webkit-tests.test.ts tests/desktop-stylesheets.test.ts`:
  193 pass, 0 fail, across 14 files.
- `bun run typecheck`, `bun run check:fallow:quick`, and the audit: no errors,
  no issues, and exit 0 with none introduced.

CI's Fallow job, with measured coverage, then refused `put` in
`use-review-place.ts` (CRAP 56), whose lines run only in the browser. Its
lookup is now a function of its own, with the same behavior. With the
coverage files of that CI run, turned into `coverage/` here:

- `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`
  and `bun run check:fallow --coverage coverage/coverage-final.json`: both
  exit 1 before, and exit 0 after.

The user also tried the change by hand and said that it works.

## What the tests check

- `tests/review-place.test.ts`: the place as plain decisions: which part is
  held, how far to scroll to put it back, when another round or branch
  starts at the top, and which moves are the person's.
- `tests/review-place-browser.test.ts`: the same place after the Workspace
  tab, the Pull request tab, a finding's diff, and another worktree, each
  worktree with its own; the score, evidence, and dismissed checks open
  again, with the pictures read again above the place; the place after the
  panel's width and the review text size change, shown and away, and inside
  a long text; a sync that adds a decision above the view, and a decision
  saved; a section closed while the view is inside it; another round picked,
  and a new round, at the top, with nothing of the older round left.

## Not tried

- The desktop build, WebKitGTK (WebKitWebDriver is not installed here; the
  new browser tests are in the list CI's webkit job runs), Windows, macOS,
  and the full suite.
