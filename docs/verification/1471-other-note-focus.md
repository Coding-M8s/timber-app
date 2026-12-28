# Choosing Other puts the cursor in its note (issue 1471)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Chrome, and WebKitGTK through
WebKitWebDriver:

- `bun run test tests/review-saves-browser.test.ts tests/review-tab-browser.test.ts tests/review-chip-click-browser.test.ts tests/review-tab-view.test.tsx tests/review-typed-text.test.ts tests/webkit-tests.test.ts`:
  45 pass, 0 fail, three runs in a row.
- `bun run test:webkit tests/review-saves-browser.test.ts tests/review-tab-browser.test.ts`:
  28 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 4 changed files.

What the browsers did, found while testing:

- Chrome clicks no radio for Space on the one already checked, so that case is
  handled on `keyup`.
- WebKitGTK focuses a label's radio after the click on it, so the note takes
  the cursor again one task later.
- A click that focuses no radio, as in WebKit on macOS, would close the empty
  note before that, so the note also takes the cursor at once. The test stands
  in for macOS by having the label pick its radio with no focus.
- With Other near the bottom of the view, focusing the note scrolls it into
  view, which moves Other from under the pointer.

Not tried: the built desktop app, Windows, macOS, the full suite.
