# The phone's Files tab finds a file as easily as the desktop's (issue 915)

Run on Linux x64 (Fedora 44, AMD Ryzen 7 7840U) with Bun 1.4.5, Git 2.56.1, and
Google Chrome 157.0.8103.78, after the rebase onto `main`:

- `bun run test` with the 38 files below: 715 pass, 0 fail, twice in a row.
- `bun run test tests/phone-socket-engine.test.ts tests/phone-bridge.test.ts tests/phone-files-search-browser.test.ts tests/phone-files-handlers.test.ts`:
  218 pass, 0 fail, three times in a row.
- `bun run test tests/phone-page-browser.test.ts`: 8 pass, 0 fail, five times in
  a row. Before its fix, one run of the 38 files failed there: the test read the
  note about agents before the desktop had answered. It now waits for the note.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, with warnings only.
- `bun run build:phone`: built.

Before the rebase, for tests whose result must not depend on the computer's speed:

- `tests/phone-socket-engine.test.ts` and `tests/phone-bridge.test.ts`: 10 runs in
  a row, and 5 more with a busy loop on each of the 16 threads, all passing.
- `tests/phone-files-search-browser.test.ts`: 5 runs in a row, and 3 more under the
  same load, all passing.

The 38 files:

- `tests/file-icons.test.ts`
- `tests/phone-action-params.test.ts`
- `tests/phone-action-plan.test.ts`
- `tests/phone-actions-browser.test.ts`
- `tests/phone-action-screens.test.tsx`
- `tests/phone-appearance.test.ts`
- `tests/phone-badge-browser.test.ts`
- `tests/phone-bridge.test.ts`
- `tests/phone-close-session.test.ts`
- `tests/phone-commit-screens.test.tsx`
- `tests/phone-connection-browser.test.ts`
- `tests/phone-demo-engine.test.ts`
- `tests/phone-diff-browser.test.ts`
- `tests/phone-field-size-browser.test.ts`
- `tests/phone-file-change-offer.test.ts`
- `tests/phone-file-order.test.ts`
- `tests/phone-files-browser.test.ts`
- `tests/phone-files-handlers.test.ts`
- `tests/phone-files-params.test.ts`
- `tests/phone-files-place.test.ts`
- `tests/phone-files-screens.test.tsx`
- `tests/phone-files-search-browser.test.ts`
- `tests/phone-format.test.ts`
- `tests/phone-handlers.test.ts`
- `tests/phone-live-browser.test.ts`
- `tests/phone-live-changes-browser.test.ts`
- `tests/phone-page-browser.test.ts`
- `tests/phone-protocol.test.ts`
- `tests/phone-recent-files.test.ts`
- `tests/phone-rows.test.tsx`
- `tests/phone-screens-browser.test.ts`
- `tests/phone-sideways-browser.test.ts`
- `tests/phone-socket-engine.test.ts`
- `tests/phone-terminal-browser.test.ts`
- `tests/phone-text-results.test.ts`
- `tests/phone-text-search-state.test.ts`
- `tests/phone-tree-blocks.test.ts`
- `tests/search-files.test.ts`

`bun scripts/measure-phone-files.ts` measured a worktree of 20,000 files, three
times. The numbers are in "Measurements" of issue 915's section in
[phone.md](../phone.md). They come from headless Chrome on this desktop computer,
not a phone.

Screenshots of the tree, the text results, and a file opened at a line were looked
at, upright and sideways.

Not tried: a real phone, Safari, Windows, macOS, the desktop build, the full suite.

## After the first CI run

CI failed in three jobs, from two causes: the new browser test was missing from the
WebKit list (`tests/support/webkit-tests.ts`), and a test in
`tests/phone-sideways-browser.test.ts` wrote a long line into a line the page draws
again when its colors arrive. It adds its own line now. `main`'s CI had also failed on
a test in `tests/phone-changes-browser.test.ts` that tapped a row a live update could
remove first. The file is now put back while its diff is read.

- `bun run test tests/webkit-tests.test.ts tests/phone-sideways-browser.test.ts tests/phone-changes-browser.test.ts`:
  24 pass, 0 fail, five times in a row, and three more with a busy loop on each of
  the 16 threads.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
  `bunx --no-install fallow audit --base origin/main`: exit 0, warnings only.

A second run failed on two tests this change does not touch, which passed when their
jobs ran again: the Chops screenshot, and two of `tests/terminals-windows.test.ts`. Its
Fallow job then found the effect that centers a file's line too complex for its
coverage. Its arithmetic is now `centeredPlace`, with a test.

- `bun run test tests/phone-files-format.test.ts tests/phone-files-search-browser.test.ts tests/phone-files-browser.test.ts tests/phone-files-screens.test.tsx`:
  60 pass, 0 fail, three times in a row.
- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues.
