# Copy on select in file tabs has its own setting (issue 997)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against the mock engine
in the test browser.

## Commands

- `bun run test tests/preferences.test.ts tests/copy-on-select.test.ts tests/copy-on-select-browser.test.ts tests/settings-layout-browser.test.ts tests/app-shell.test.tsx tests/editor.test.ts tests/open-in-editor.test.tsx tests/shell.test.ts tests/settings-search-browser.test.ts tests/settings-search-format.test.ts`:
  254 pass, 0 fail, across 10 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no issues in
  the 16 changed files.
- After the review fixes (Source, and turning the setting on in an open
  tab), `bun run test tests/copy-on-select-browser.test.ts`: 21 pass, 0 fail;
  the audit again: no issues in 16 changed files.

## What the tests check

- `tests/preferences.test.ts`: `copyOnSelectInFiles` is off by default and
  for a file saved before it, a saved on or off is read back after a write,
  and an unreadable value falls back to off and is reported.
- `tests/copy-on-select.test.ts`: a press inside `.file-viewer` is in a file
  tab and one elsewhere in the center is not; outside a file tab only
  `copyOnSelect` counts, and in one both settings must be on (all four
  states each).
- `tests/copy-on-select-browser.test.ts`: with both settings on, a drag, a
  double click, and a triple click in Edit copy, and so do Rendered and
  Source, as before. With `copyOnSelectInFiles` off, the same presses in
  Edit and a drag in Rendered or Source copy nothing, and turned on while
  the tab is open, the next drag copies, and a word double clicked in
  Edit, then pasted over (a paste event carrying the mock clipboard),
  is replaced by what was copied before. With `copyOnSelect` off, nothing
  copies in a file tab even with the file setting on. The diff tab, the
  Pull request tab, and the Review tab copy with the file setting off.
  The settings are saved while the page runs, so they take effect with no
  restart.
- `tests/settings-layout-browser.test.ts`: the new switch follows "Copy
  text when it is selected" in Tab order, is off, is disabled as soon as
  that switch is turned off (before Save), saves on, and keeps and shows its
  saved value, disabled, while copy on select is saved off.
- `tests/app-shell.test.tsx` and `tests/settings-search-browser.test.ts`:
  the new label is drawn in order and the Settings search lists it.

## Not tried

- The desktop build, Windows, macOS, a real system clipboard, and the full
  suite.
