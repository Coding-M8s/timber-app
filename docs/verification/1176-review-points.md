# The points each finding took off the score (issue 1176)

Run on Linux x86_64 with Bun 1.5.0 and Chromium 159, against the mock engine
in the test browser.

## Commands

- `bun run test tests/review-points-browser.test.ts tests/review-place-browser.test.ts tests/review-panel-browser.test.ts`:
  25 pass, 0 fail.
- `bun run test tests/review-artifact*.test.ts tests/review-[tsl]*.test.ts* tests/wheel-routing-browser.test.ts tests/focus-return-browser.test.ts tests/copy-on-select-browser.test.ts tests/webkit-tests.test.ts tests/desktop-stylesheets.test.ts`:
  218 pass, 0 fail, across 17 files.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 19 changed files.
- `bun run test tests/screens-desktop-browser.test.ts`: the Rebase screen
  fails here. It fails the same way, by 2139 pixels, on an unchanged copy of
  `origin/main` with this machine's Chromium. The other screens pass.

## What the browser tests found

- A sticky bar in a panel with a top padding stopped 16 pixels below the
  panel's top edge. The padding is now the report's own.
- Tab onto "Back to top" scrolled the report from 400 to 244 pixels, because
  the button is inside the room kept for the bar. It no longer moves.

## What the tests check

- `tests/review-artifact-parse.test.ts`: `finding` on a deduction, read from
  Timber's own fixtures at commit 6e10044; absent is null, and a slug that is
  not a finding of the document is refused.
- `tests/review-artifact-format.test.ts`: totals per finding, and none
  guessed for a review without links or without a score.
- `tests/review-points-browser.test.ts`: the total and its reasons by a click
  and by Enter; a deduction's link, clear of the bar at 100% and 150% text;
  the mark on a deduction for no finding; an older review, and each round's
  own points; when the bar shows, and that it moves and covers nothing; Back
  to top; a review with no score; and the text size.

## Not done

- **The bundled and required Timber.** The newest release, 0.5.5, does not
  read the field: it came to Timber's main branch after it (Timber commit
  6e10044). `timber-pin.json` and `REQUIRED_TIMBER_VERSION` stay as they are
  until a release has it.

## Not tried

- WebKitGTK (WebKitWebDriver is not installed here; the new test file is in
  the list CI's webkit job runs), Windows, macOS, and the full suite.
