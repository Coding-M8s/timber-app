# The points each finding took off the score (issue 1176)

Run on Linux x86_64 with Bun 1.5.0 and Chromium 159, against the mock engine
in the test browser.

## Commands

- `bun run test tests/review-points-browser.test.ts tests/review-place-browser.test.ts tests/review-panel-browser.test.ts`:
  26 pass, 0 fail.
- `bun run test tests/review-artifact*.test.ts tests/review-[tsl]*.test.ts* tests/wheel-routing-browser.test.ts tests/focus-return-browser.test.ts tests/copy-on-select-browser.test.ts tests/webkit-tests.test.ts tests/desktop-stylesheets.test.ts`:
  218 pass, 0 fail, across 17 files.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in 20 changed files.
- On WebKitGTK, in that container: `bun run test:webkit tests/review-points-browser.test.ts tests/review-place-browser.test.ts tests/review-tab-browser.test.ts tests/review-saves-browser.test.ts tests/review-panel-browser.test.ts tests/wheel-routing-browser.test.ts`:
  59 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts`: the Rebase screen
  fails here. It fails the same way, by 2139 pixels, on an unchanged copy of
  `origin/main` with this machine's Chromium. The other screens pass.

## What the browser tests found

- The first version drew the bar inside what scrolls. CI's webkit job then
  failed three tests that pass on Chromium, and a container with CI's
  packages (Ubuntu 24.04, WebKitGTK, WebKitWebDriver) failed the same three:
  Tab onto "Back to top" scrolled the report, and the keyboard could leave
  the top edge of a finding's choice under the bar. The bar now lies over the
  panel, outside what scrolls, and a choice's radio button is as tall as the
  choice, so all of it comes into view.
- A review of the change found that reasons left open stayed open when a new
  round with the same finding came in. A new test failed for it first.

`tests/review-place-browser.test.ts` scrolls a title to 90 pixels instead of
60 before it clicks the finding's `path:line`: at 60 the link is in the room
kept for the bar, and the test's own click scrolled it out first. The text
size test in `tests/review-tab-browser.test.ts` counts the bar as the tab's.

## What the tests check

- `tests/review-artifact-parse.test.ts`: `finding` on a deduction, read from
  Timber's own fixtures at commit 6e10044; absent is null, and a slug that is
  not a finding of the document is refused.
- `tests/review-artifact-format.test.ts`: totals per finding, and none
  guessed for a review without links or without a score.
- `tests/review-points-browser.test.ts`: the total and its reasons by a click
  and by Enter; a deduction's link, clear of the bar at 100% and 150% text;
  the mark on a deduction for no finding; an older review, and each round's
  own points; a new round with the reasons closed; when the bar shows, and that it moves and covers nothing; Back
  to top; a review with no score; and the text size.

## Not done

- **The bundled and required Timber.** The newest release, 0.5.5, does not
  read the field: it came to Timber's main branch after it (Timber commit
  6e10044). `timber-pin.json` and `REQUIRED_TIMBER_VERSION` stay as they are
  until a release has it.

## Not tried

- The desktop build, Windows, macOS, and the full suite.
